'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Search, ShieldAlert } from 'lucide-react';
import { ApiError, api, errorMessage, query } from '@/lib/api';
import type { Broker, BrokerList, Campaign, EmailAccount, Profile } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { Pagination } from '@/components/pagination';
import { StatusBadge } from '@/components/status-badge';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface Skipped {
  broker_key: string;
  broker_name: string;
  reason: string;
  ref: string;
}

export default function NewCampaignPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [profiles, setProfiles] = React.useState<Profile[] | null>(null);
  const [accounts, setAccounts] = React.useState<EmailAccount[]>([]);
  const [profileId, setProfileId] = React.useState('');
  const [accountId, setAccountId] = React.useState('');
  const [name, setName] = React.useState('');
  const [brokerData, setBrokerData] = React.useState<BrokerList | null>(null);
  const [loadingBrokers, setLoadingBrokers] = React.useState(false);
  const [brokerError, setBrokerError] = React.useState('');
  const [brokerQ, setBrokerQ] = React.useState('');
  const [debouncedQ, setDebouncedQ] = React.useState('');
  const [eligibleOnly, setEligibleOnly] = React.useState(true);
  const [page, setPage] = React.useState(1);
  const [selected, setSelected] = React.useState<Map<string, string>>(new Map());
  const [error, setError] = React.useState('');
  const [skipped, setSkipped] = React.useState<Skipped[]>([]);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    Promise.all([api<Profile[]>('/api/profiles'), api<EmailAccount[]>('/api/email-accounts')])
      .then(([profileRows, accountRows]) => {
        setProfiles(profileRows);
        setAccounts(accountRows);
        const params = new URLSearchParams(window.location.search);
        const wantedProfile = params.get('profile');
        const chosen = profileRows.find((row) => String(row.id) === wantedProfile) || profileRows[0];
        if (chosen) {
          setProfileId(String(chosen.id));
          const connected = accountRows.filter((row) => row.status === 'connected');
          const preferred = connected.find((row) => row.id === chosen.email_account_id) || connected[0];
          if (preferred) setAccountId(String(preferred.id));
        }
        const keys = (params.get('brokers') || '').split(',').map((item) => item.trim()).filter(Boolean);
        if (keys.length > 0) {
          Promise.all(
            keys.map(async (key) => {
              try {
                const broker = await api<Broker>('/api/brokers/' + encodeURIComponent(key));
                return [key, broker.name] as const;
              } catch {
                return [key, key] as const;
              }
            }),
          ).then((pairs) => {
            setSelected((current) => {
              const next = new Map(current);
              for (const [key, value] of pairs) next.set(key, value);
              return next;
            });
          });
        }
      })
      .catch((problem) => setError(errorMessage(problem)));
  }, []);

  const profile = profiles?.find((row) => String(row.id) === profileId) || null;
  const connectedAccounts = accounts.filter((row) => row.status === 'connected');
  const activeAccount = accounts.find((row) => String(row.id) === accountId) || null;

  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(brokerQ.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [brokerQ]);

  React.useEffect(() => {
    setPage(1);
  }, [debouncedQ, eligibleOnly, profileId]);

  React.useEffect(() => {
    if (!profileId) {
      setBrokerData(null);
      return;
    }
    let alive = true;
    setLoadingBrokers(true);
    setBrokerError('');
    api<BrokerList>(
      '/api/brokers' +
        query({
          q: debouncedQ,
          eligible_only: eligibleOnly,
          profile_id: profileId,
          page,
          page_size: 15,
        }),
    )
      .then((result) => {
        if (alive) setBrokerData(result);
      })
      .catch((problem) => {
        if (alive) setBrokerError(errorMessage(problem));
      })
      .finally(() => {
        if (alive) setLoadingBrokers(false);
      });
    return () => {
      alive = false;
    };
  }, [debouncedQ, eligibleOnly, profileId, page]);

  function toggle(broker: Broker) {
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(broker.key)) next.delete(broker.key);
      else next.set(broker.key, broker.name);
      return next;
    });
  }

  function changeProfile(value: string) {
    setProfileId(value);
    setSelected(new Map());
    const chosen = profiles?.find((row) => String(row.id) === value);
    const preferred = connectedAccounts.find((row) => row.id === chosen?.email_account_id) || connectedAccounts[0];
    setAccountId(preferred ? String(preferred.id) : '');
  }

  async function generate() {
    setError('');
    setSkipped([]);
    if (!profile || !activeAccount || selected.size === 0) {
      setError('Choose a profile, a connected mailbox, and at least one broker.');
      return;
    }
    setBusy(true);
    try {
      const campaign = await api<Campaign>('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          profile_id: profile.id,
          email_account_id: activeAccount.id,
          name,
          broker_keys: Array.from(selected.keys()),
        }),
      });
      if (campaign.skipped && campaign.skipped.length > 0) {
        try {
          sessionStorage.setItem('pm-skipped-' + campaign.id, JSON.stringify(campaign.skipped));
        } catch {
          // Session storage can be unavailable in private modes; the campaign still opens.
        }
      }
      toast({
        title: 'Preview generated',
        description: `${campaign.item_count} request(s) await your review. Nothing has been sent.`,
        variant: 'success',
      });
      router.push(`/campaigns/${campaign.id}`);
    } catch (problem) {
      if (problem instanceof ApiError && problem.detail && typeof problem.detail === 'object') {
        const detail = problem.detail as { message?: string; skipped?: Skipped[] };
        setError(detail.message || errorMessage(problem));
        if (Array.isArray(detail.skipped)) setSkipped(detail.skipped);
      } else {
        setError(errorMessage(problem));
      }
    } finally {
      setBusy(false);
    }
  }

  if (profiles && profiles.length === 0) {
    return (
      <div>
        <PageHeader eyebrow="Campaigns" title="New campaign" />
        <EmptyState
          icon={ShieldAlert}
          title="Create a profile first"
          description="A campaign needs an identity to send for. Add your name, jurisdiction and email addresses, then come back."
          action={
            <Link href="/profiles" className={buttonVariants({})}>
              Add a profile
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-5">
        <Link href="/campaigns" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" />
          All campaigns
        </Link>
      </div>
      <PageHeader
        eyebrow="Campaigns · Preview"
        title="Build a removal campaign."
        description="The engine writes a real legal request for each broker. You review the text here and send only after confirming on the next screen."
      />

      {!profiles ? (
        <Skeleton className="h-72" />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.65fr_1fr]">
          <div className="min-w-0 space-y-4">
            <Card>
              <CardContent className="space-y-4 p-5">
                <div>
                  <p className="eyebrow mb-1 text-[10px]">Step 1</p>
                  <h2 className="font-serif text-[23px] font-medium leading-none tracking-[-0.01em]">Who is sending?</h2>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-medium" htmlFor="campaign-profile">
                      Profile
                    </label>
                    <Select id="campaign-profile" value={profileId} onChange={(event) => changeProfile(event.target.value)}>
                      {profiles.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name}
                        </option>
                      ))}
                    </Select>
                    {profile ? (
                      <p className="text-[11px] text-muted-foreground">
                        {profile.primary_email} · {profile.jurisdiction.replace(/_/g, ' ')}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-medium" htmlFor="campaign-account">
                      Send from
                    </label>
                    <Select id="campaign-account" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                      <option value="">Choose a connected mailbox</option>
                      {connectedAccounts.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.email_address}
                        </option>
                      ))}
                    </Select>
                    {connectedAccounts.length === 0 ? (
                      <p className="text-[11px] text-warning">
                        No connected mailbox.{' '}
                        <Link href="/email" className="link">
                          Connect one first
                        </Link>
                        .
                      </p>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">Letters are sent from this address. Replies are read from it too.</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[13px] font-medium" htmlFor="campaign-name">
                    Campaign name <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <Input
                    id="campaign-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="People-search cleanup"
                    maxLength={160}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-4 p-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="eyebrow mb-1 text-[10px]">Step 2</p>
                    <h2 className="font-serif text-[23px] font-medium leading-none tracking-[-0.01em]">Choose brokers</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Select individual brokers or several at once. Eligible-only hides companies the engine will not write to for this profile.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-control bg-background px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.05em] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={eligibleOnly}
                      onChange={(event) => setEligibleOnly(event.target.checked)}
                      className="size-3.5 accent-[hsl(var(--primary))]"
                    />
                    Eligible only
                  </label>
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={brokerQ}
                    onChange={(event) => setBrokerQ(event.target.value)}
                    placeholder="Search brokers…"
                    className="pl-9"
                    aria-label="Search brokers"
                  />
                </div>

                {brokerError ? <ErrorState message={brokerError} onRetry={() => setPage((value) => value)} /> : null}

                {loadingBrokers && !brokerData ? (
                  <div className="space-y-2">
                    {Array.from({ length: 5 }).map((_, index) => (
                      <Skeleton key={index} className="h-[62px]" />
                    ))}
                  </div>
                ) : null}

                {brokerData && brokerData.items.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    No eligible broker matches that search. Try turning off “Eligible only” or clearing the search.
                  </p>
                ) : null}

                {brokerData && brokerData.items.length > 0 ? (
                  <ul className={cn('space-y-1.5 transition-opacity', loadingBrokers && 'opacity-60')}>
                    {brokerData.items.map((broker) => {
                      const checked = selected.has(broker.key);
                      return (
                        <li key={broker.key}>
                          <label
                            className={cn(
                              'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                              checked ? 'border-primary bg-primary/5' : 'border-control bg-background/40 hover:bg-secondary/30',
                            )}
                          >
                            <span
                              className={cn(
                                'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border',
                                checked ? 'border-primary bg-primary text-primary-foreground' : 'border-control bg-card',
                              )}
                              aria-hidden="true"
                            >
                              {checked ? <Check className="size-3" /> : null}
                            </span>
                            <input type="checkbox" className="sr-only" checked={checked} onChange={() => toggle(broker)} />
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-[13.5px] font-medium">{broker.name}</span>
                                <Badge variant="outline" className="text-[10px]">
                                  {broker.category_label}
                                </Badge>
                                {broker.status && broker.status !== 'not_contacted' ? <StatusBadge status={broker.status} /> : null}
                              </span>
                              <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                                {broker.email ? <span>{broker.email}</span> : <span>Form sheet only</span>}
                                {broker.countries.length > 0 ? <span>{broker.countries.join(' · ')}</span> : null}
                              </span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}

                {brokerData ? (
                  <Pagination page={brokerData.page} pages={brokerData.pages} total={brokerData.total} onPage={setPage} label="brokers" />
                ) : null}
              </CardContent>
            </Card>
          </div>

          <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
            <Card>
              <CardContent className="space-y-4 p-5">
                <div>
                  <p className="eyebrow mb-1 text-[10px]">Summary</p>
                  <p className="font-serif text-[28px] font-medium leading-none">{selected.size}</p>
                  <p className="mt-1 text-xs text-muted-foreground">broker(s) selected</p>
                </div>
                <dl className="space-y-2 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Profile</dt>
                    <dd className="text-right font-medium">{profile?.name || '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Mailbox</dt>
                    <dd className="text-right font-medium">{activeAccount?.email_address || '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Campaign name</dt>
                    <dd className="text-right font-medium">{name || 'Removal campaign'}</dd>
                  </div>
                </dl>
                {selected.size > 0 ? (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-background/50 p-2">
                    <ul className="space-y-1 text-[11px] text-muted-foreground">
                      {Array.from(selected.entries()).map(([key, label]) => (
                        <li key={key} className="flex items-center justify-between gap-2">
                          <span className="truncate">{label}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelected((current) => {
                                const next = new Map(current);
                                next.delete(key);
                                return next;
                              })
                            }
                            className="shrink-0 text-muted-foreground hover:text-destructive"
                            aria-label={`Remove ${label}`}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {error ? (
                  <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs leading-relaxed text-destructive">
                    {error}
                  </div>
                ) : null}

                {skipped.length > 0 ? (
                  <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs leading-relaxed">
                    <p className="font-medium">Some brokers were skipped</p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                      {skipped.slice(0, 6).map((item) => (
                        <li key={item.broker_key}>
                          <span className="font-medium text-foreground">{item.broker_name}</span>: {item.reason}
                        </li>
                      ))}
                    </ul>
                    {skipped.length > 6 ? <p className="mt-1 text-muted-foreground">…and {skipped.length - 6} more.</p> : null}
                  </div>
                ) : null}

                <Button size="lg" className="w-full" onClick={() => void generate()} disabled={busy || selected.size === 0 || !activeAccount || !profile}>
                  {busy ? 'Generating…' : 'Generate preview'}
                  {!busy ? <ArrowRight /> : null}
                </Button>
                <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
                  Generating creates drafts only. No email is sent until you confirm on the campaign page.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
