'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  Building2,
  ExternalLink,
  FileText,
  FilterX,
  Globe2,
  Mail,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { api, errorMessage, query } from '@/lib/api';
import type { Broker, BrokerList, Profile } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { Pagination } from '@/components/pagination';
import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const STATUS_OPTIONS = [
  ['not_contacted', 'Not contacted'],
  ['generated', 'Generated · not sent'],
  ['form_ready', 'Form sheet ready'],
  ['awaiting_response', 'Awaiting reply'],
  ['response_received', 'Response received'],
  ['followup_ready', 'Follow-up ready'],
  ['accepted', 'Broker says removed'],
  ['confirmed', 'Independently verified'],
  ['opt_out', 'Opted out · deletion unconfirmed'],
  ['refused', 'Refused'],
  ['failed', 'Bounced'],
  ['needs_attention', 'Needs attention'],
  ['closed', 'Closed'],
];

function Capability({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium',
        active ? 'border-primary/25 bg-primary/10 text-primary' : 'border-control bg-background text-muted-foreground/50 line-through',
      )}
    >
      {children}
    </span>
  );
}

function BrokerDetail({
  broker,
  profile,
  onClose,
}: {
  broker: Broker | null;
  profile: Profile | null;
  onClose: () => void;
}) {
  if (!broker) return null;
  const campaignHref = `/campaigns/new${query({ profile: profile?.id, brokers: broker.key })}`;
  return (
    <Dialog
      open={Boolean(broker)}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
      title={broker.name}
      description={`${broker.category_label}${broker.alias ? ` · also known as ${broker.alias}` : ''}`}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Link href={campaignHref} className={buttonVariants({})}>
            <ShieldCheck />
            Use in a campaign
          </Link>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2">
          <Capability active={broker.email_optout}>Email opt-out</Capability>
          <Capability active={broker.online_form}>Online form</Capability>
          <Capability active={broker.gdpr_request}>GDPR request</Capability>
          <Capability active={broker.ccpa_request}>CCPA request</Capability>
          {broker.platform ? <Badge variant="outline">Account platform</Badge> : null}
          {broker.carrier ? <Badge variant="outline">Phone carrier</Badge> : null}
          {broker.business ? <Badge variant="outline">Work-contact seller</Badge> : null}
        </div>

        {profile ? (
          <div className="rounded-xl border border-border bg-background/60 p-4">
            <p className="eyebrow mb-2 text-[10px]">For {profile.name}</p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {broker.status && broker.status !== 'not_contacted' ? <StatusBadge status={broker.status} /> : <Badge variant="muted">Not contacted yet</Badge>}
              {broker.eligible ? (
                <Badge variant="success">Eligible for a campaign</Badge>
              ) : (
                <Badge variant="muted">Not currently eligible</Badge>
              )}
              {broker.request_ref ? <span className="mono-ref text-muted-foreground">{broker.request_ref}</span> : null}
            </div>
            {!broker.eligible ? (
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                The engine will not write to this company for this profile. Common reasons: it needs an account-platform opt-in, it is a phone carrier requiring
                your number, it sells work-contact details, or its verified routes do not cover the profile’s jurisdiction.
              </p>
            ) : null}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            Pick a profile above to see whether this broker is contacted, eligible, or already in progress.
          </p>
        )}

        <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="eyebrow text-[10px]">Privacy email</dt>
            <dd className="mt-1 break-all">
              {broker.email ? (
                <a className="link" href={`mailto:${broker.email}`} rel="noreferrer">
                  {broker.email}
                </a>
              ) : (
                <span className="text-muted-foreground">No email address on record</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="eyebrow text-[10px]">Website</dt>
            <dd className="mt-1 truncate">
              {broker.website ? (
                <a className="link inline-flex items-center gap-1" href={broker.website} target="_blank" rel="noreferrer noopener">
                  {broker.website.replace(/^https?:\/\//, '')}
                  <ExternalLink className="size-3" />
                </a>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="eyebrow text-[10px]">Removal page / form</dt>
            <dd className="mt-1">
              {broker.rights_url ? (
                <a className="link inline-flex items-center gap-1 break-all" href={broker.rights_url} target="_blank" rel="noreferrer noopener">
                  {broker.rights_url.replace(/^https?:\/\//, '')}
                  <ExternalLink className="size-3 shrink-0" />
                </a>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="eyebrow text-[10px]">Evidence</dt>
            <dd className="mt-1">
              {broker.evidence_url ? (
                <a className="link inline-flex items-center gap-1 break-all" href={broker.evidence_url} target="_blank" rel="noreferrer noopener">
                  {broker.evidence_url.replace(/^https?:\/\//, '')}
                  <ExternalLink className="size-3 shrink-0" />
                </a>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="eyebrow text-[10px]">Country</dt>
            <dd className="mt-1">{broker.countries.join(', ')}</dd>
          </div>
          <div>
            <dt className="eyebrow text-[10px]">Coverage</dt>
            <dd className="mt-1">{broker.jurisdictions.includes('all') ? 'All supported jurisdictions' : broker.jurisdictions.join(', ')}</dd>
          </div>
          <div>
            <dt className="eyebrow text-[10px]">Source</dt>
            <dd className="mt-1">{broker.source}</dd>
          </div>
          <div>
            <dt className="eyebrow text-[10px]">Checked</dt>
            <dd className="mt-1">{broker.checked || 'Listed in the bundled source data'}</dd>
          </div>
        </dl>

        {broker.request_subject ? (
          <div>
            <p className="eyebrow text-[10px]">Required subject wording</p>
            <p className="mt-1 rounded-lg border border-border bg-background/60 px-3 py-2 text-xs leading-relaxed">{broker.request_subject}</p>
          </div>
        ) : null}

        {broker.other_mechanisms.length > 0 ? (
          <div>
            <p className="eyebrow text-[10px]">Other information</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
              {broker.other_mechanisms.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="rounded-lg border border-border bg-background/50 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
          Capabilities are derived from the original engine’s verified data and legal coverage rules. Nothing here is invented from a guess: a broker without an
          email or form route shows that honestly.
        </p>
      </div>
    </Dialog>
  );
}

export default function BrokersPage() {
  const [profiles, setProfiles] = React.useState<Profile[]>([]);
  const [profileId, setProfileId] = React.useState('');
  const [q, setQ] = React.useState('');
  const [country, setCountry] = React.useState('');
  const [jurisdiction, setJurisdiction] = React.useState('');
  const [category, setCategory] = React.useState('');
  const [method, setMethod] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [eligibleOnly, setEligibleOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<BrokerList | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [selected, setSelected] = React.useState<Broker | null>(null);
  const [debouncedQ, setDebouncedQ] = React.useState('');

  const profile = profiles.find((item) => String(item.id) === profileId) || null;

  React.useEffect(() => {
    api<Profile[]>('/api/profiles')
      .then((rows) => {
        setProfiles(rows);
        const fromUrl = new URLSearchParams(window.location.search).get('profile');
        if (fromUrl && rows.some((row) => String(row.id) === fromUrl)) setProfileId(fromUrl);
      })
      .catch(() => setProfiles([]));
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  React.useEffect(() => {
    setPage(1);
  }, [debouncedQ, country, jurisdiction, category, method, status, eligibleOnly, profileId]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api<BrokerList>(
        '/api/brokers' +
          query({
            q: debouncedQ,
            country,
            jurisdiction,
            category,
            method,
            status: profileId ? status : '',
            eligible_only: profileId ? eligibleOnly : false,
            profile_id: profileId || undefined,
            page,
            page_size: 20,
          }),
      );
      setData(result);
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, country, jurisdiction, category, method, status, eligibleOnly, profileId, page]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const facets = data?.facets;
  const hasFilters = Boolean(q || country || jurisdiction || category || method || status || eligibleOnly || profileId);

  function clearFilters() {
    setQ('');
    setCountry('');
    setJurisdiction('');
    setCategory('');
    setMethod('');
    setStatus('');
    setEligibleOnly(false);
    setProfileId('');
  }

  return (
    <div>
      <PageHeader
        eyebrow="Database"
        title="Brokers"
        description="Search the verified registry and reviewed-broker list. Pick a profile to overlay your real request status and campaign eligibility."
        actions={
          hasFilters ? (
            <Button variant="outline" onClick={clearFilters}>
              <FilterX />
              Clear filters
            </Button>
          ) : null
        }
      />

      <Card className="mb-4 p-3.5 sm:p-4">
        <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Search by broker name or email…"
              className="pl-9"
              aria-label="Search brokers"
            />
          </div>
          <Select value={profileId} onChange={(event) => setProfileId(event.target.value)} aria-label="Profile">
            <option value="">All profiles · no status</option>
            {profiles.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </Select>
          <Select value={country} onChange={(event) => setCountry(event.target.value)} aria-label="Country">
            <option value="">Any country</option>
            {facets?.countries.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
          <Select value={jurisdiction} onChange={(event) => setJurisdiction(event.target.value)} aria-label="Jurisdiction">
            <option value="">Any jurisdiction</option>
            {facets?.jurisdictions.map((item) => (
              <option key={item} value={item}>
                {item === 'all' ? 'All supported' : item.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
          <Select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Category">
            <option value="">Any category</option>
            {facets?.categories.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <SlidersHorizontal className="size-3.5" />
            Method
          </span>
          {facets?.methods.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setMethod(method === item.key ? '' : item.key)}
              className={cn(
                'rounded-sm border px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.05em] transition-colors',
                method === item.key ? 'border-primary bg-primary text-primary-foreground' : 'border-control bg-background text-muted-foreground hover:text-foreground',
              )}
              aria-pressed={method === item.key}
            >
              {item.label}
            </button>
          ))}
          {profileId ? (
            <>
              <span className="mx-1 hidden h-4 w-px bg-border sm:block" />
              <Select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Status" className="h-8 w-auto min-w-[170px] text-xs">
                <option value="">Any status</option>
                {STATUS_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-control bg-background px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.05em] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={eligibleOnly}
                  onChange={(event) => setEligibleOnly(event.target.checked)}
                  className="size-3.5 accent-[hsl(var(--primary))]"
                />
                Eligible only
              </label>
            </>
          ) : null}
          <span className="ml-auto text-[11px] text-muted-foreground">
            {data ? `${data.total.toLocaleString()} broker(s)` : 'Loading…'}
          </span>
        </div>
      </Card>

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {loading && !data ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-[86px]" />
          ))}
        </div>
      ) : null}

      {data && data.items.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No brokers match these filters"
          description="Try a shorter search, clear a filter, or choose another profile. Brokers are only listed when the engine has evidence for them."
          action={
            <Button variant="outline" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      ) : null}

      {data && data.items.length > 0 ? (
        <>
          <ul className={cn('space-y-2 transition-opacity', loading && 'opacity-60')}>
            {data.items.map((broker) => (
              <li key={broker.key}>
                <button
                  type="button"
                  onClick={() => setSelected(broker)}
                  className="surface w-full p-4 text-left transition-colors hover:border-primary/35 hover:bg-secondary/20"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-serif text-[22px] font-medium leading-none tracking-[-0.01em]">{broker.name}</p>
                        <Badge variant="outline" className="text-[10px]">
                          {broker.category_label}
                        </Badge>
                        {broker.business ? (
                          <Badge variant="muted" className="text-[10px]">
                            Work contacts
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground">
                        {broker.email ? (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="size-3" />
                            {broker.email}
                          </span>
                        ) : null}
                        {broker.website ? (
                          <span className="inline-flex items-center gap-1">
                            <Globe2 className="size-3" />
                            {broker.website.replace(/^https?:\/\//, '')}
                          </span>
                        ) : null}
                        {broker.rights_url ? (
                          <span className="inline-flex items-center gap-1">
                            <FileText className="size-3" />
                            {broker.rights_url.replace(/^https?:\/\//, '')}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {profile ? broker.status ? <StatusBadge status={broker.status} /> : null : null}
                      {profile && broker.eligible ? (
                        <span title="Eligible for a campaign with this profile" className="inline-flex items-center gap-1 text-[10.5px] font-medium text-primary">
                          <BadgeCheck className="size-3.5" />
                          Eligible
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Capability active={broker.email_optout}>Email</Capability>
                    <Capability active={broker.online_form}>Form</Capability>
                    <Capability active={broker.gdpr_request}>GDPR</Capability>
                    <Capability active={broker.ccpa_request}>CCPA</Capability>
                    <span className="ml-auto inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
                      {broker.countries.join(' · ') || '—'}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} label="brokers" />
        </>
      ) : null}

      <BrokerDetail broker={selected} profile={profile} onClose={() => setSelected(null)} />

      <p className="mt-5 text-[11px] leading-relaxed text-muted-foreground">
        Filtering uses the registry’s recorded jurisdiction and the engine’s verified legal coverage. A broker with no recorded coverage shows “All supported
        jurisdictions” rather than a country guess.
      </p>
    </div>
  );
}
