'use client';

import * as React from 'react';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, Phone, RefreshCw, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { CarrierChoiceResult, CarrierListing, CarrierRow, Profile } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

export default function CarriersPage() {
  const { toast } = useToast();
  const [profiles, setProfiles] = React.useState<Profile[] | null>(null);
  const [profileId, setProfileId] = React.useState('');
  const [listing, setListing] = React.useState<CarrierListing | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [selected, setSelected] = React.useState<CarrierRow | null>(null);
  const [dropMode, setDropMode] = React.useState(false);
  const [phone, setPhone] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    api<Profile[]>('/api/profiles')
      .then((rows) => {
        setProfiles(rows);
        const fromUrl = new URLSearchParams(window.location.search).get('profile');
        const chosen = rows.find((row) => String(row.id) === fromUrl) || rows[0];
        if (chosen) setProfileId(String(chosen.id));
      })
      .catch((problem) => setError(errorMessage(problem)));
  }, []);

  const load = React.useCallback(async (quiet = false) => {
    if (!profileId) return;
    if (!quiet) setLoading(true);
    setError('');
    try {
      setListing(await api<CarrierListing>(`/api/profiles/${profileId}/carriers`));
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  function openChoice(carrier: CarrierRow, drop: boolean) {
    setSelected(carrier);
    setDropMode(drop);
    setPhone(carrier.phone || '');
  }

  async function saveChoice() {
    if (!selected) return;
    setBusy(true);
    try {
      const result = await api<CarrierChoiceResult>(`/api/profiles/${profileId}/carriers/${encodeURIComponent(selected.key)}`, {
        method: 'POST',
        body: JSON.stringify({ phone: dropMode ? null : phone.trim() || null, drop: dropMode }),
      });
      setListing(result.listing);
      setSelected(null);
      if (dropMode) {
        toast({ title: 'Carrier removed', description: `${result.carrier} is no longer treated as yours.`, variant: 'success' });
      } else if (result.request) {
        const where = result.request.channel === 'form' ? 'A form sheet is ready.' : result.request.sent_at ? 'It was already requested.' : 'A letter draft is ready to review and send from Requests.';
        toast({ title: `${result.carrier} is yours`, description: `${where} Reference ${result.request.ref}.`, variant: 'success' });
      } else {
        toast({ title: `${result.carrier} is yours`, description: 'Nothing new needed to be written.', variant: 'success' });
      }
    } catch (problem) {
      toast({ title: 'Could not update carrier', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Identity"
        title="Phone carriers"
        description="Tell the engine which phone companies are yours. Letters and form sheets are prepared locally; only you can use your own account."
        actions={
          <Button variant="outline" onClick={() => void load()} disabled={loading || !profileId}>
            <RefreshCw />
            Refresh
          </Button>
        }
      />

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {profiles && profiles.length === 0 ? (
        <EmptyState
          icon={Phone}
          title="No profile yet"
          description="Add a profile first, then choose which phone companies are yours."
          action={<Link href="/profiles" className={buttonVariants({})}>Add a profile</Link>}
        />
      ) : null}

      {profiles && profiles.length > 0 ? (
        <>
          <Card className="mb-4 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Select value={profileId} onChange={(event) => setProfileId(event.target.value)} aria-label="Profile" className="sm:w-64">
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>{profile.name}</option>
                ))}
              </Select>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Choosing a carrier only prepares what is written to it. A form is never submitted automatically, and a draft is not sent until you confirm.
              </p>
            </div>
          </Card>

          {loading && !listing ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-32" />)}
            </div>
          ) : null}

          {listing && listing.carriers.length === 0 ? (
            <EmptyState icon={Phone} title="No phone company on the list" description="The bundled catalog has no carrier entry for this profile’s jurisdiction." />
          ) : null}

          {listing && listing.carriers.length > 0 ? (
            <ul className="space-y-2">
              {listing.carriers.map((carrier) => (
                <li key={carrier.key || carrier.name} className="surface p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-serif text-[23px] font-medium leading-none tracking-[-0.01em]">{carrier.name}</p>
                        {carrier.yours ? (
                          <Badge variant="success" className="text-[10px]">
                            <CheckCircle2 className="size-3" />
                            Yours
                          </Badge>
                        ) : null}
                        {carrier.phone ? <span className="text-[11px] text-muted-foreground">{carrier.phone}</span> : null}
                      </div>
                      {carrier.covers.length > 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">Brands: {carrier.covers.join(', ')}</p>
                      ) : null}
                      {carrier.form_needs ? (
                        <p className="mt-1 text-xs text-muted-foreground">Form may need: {carrier.form_needs}</p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        {carrier.letter_to ? <span className="text-muted-foreground">Email: {carrier.letter_to}</span> : null}
                        {carrier.form ? (
                          <a href={carrier.form} target="_blank" rel="noreferrer noopener" className="link">
                            Removal form <ExternalLink className="inline size-3" />
                          </a>
                        ) : null}
                        {carrier.download_your_data ? (
                          <a href={carrier.download_your_data} target="_blank" rel="noreferrer noopener" className="link">
                            Download your data <ExternalLink className="inline size-3" />
                          </a>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {carrier.yours ? (
                        <>
                          <Button variant="outline" size="sm" onClick={() => openChoice(carrier, false)} disabled={busy}>
                            Update number
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => openChoice(carrier, true)} disabled={busy} className="text-muted-foreground hover:text-destructive">
                            <Trash2 />
                            Remove
                          </Button>
                        </>
                      ) : (
                        <Button variant="outline" size="sm" onClick={() => openChoice(carrier, false)} disabled={busy}>
                          This is my carrier
                        </Button>
                      )}
                    </div>
                  </div>
                  {carrier.steps.length > 0 ? (
                    <details className="mt-3">
                      <summary className="cursor-pointer font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground hover:text-foreground">Steps only you can do in your account</summary>
                      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
                        {carrier.steps.map((step, index) => (
                          <li key={index}>
                            {step.do} <span className="text-foreground">{step.where}</span>
                          </li>
                        ))}
                      </ol>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          {listing && listing.not_on_the_list_yet.length > 0 ? (
            <div className="mt-5 rounded-sm border border-border border-l-2 border-l-accent bg-card p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Phone companies not on the list yet</p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {listing.not_on_the_list_yet.map((item) => <li key={item.name}>{item.name} — {item.why}</li>)}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(value) => {
          if (!value) setSelected(null);
        }}
        title={dropMode ? `Remove ${selected?.name || ''}?` : `Is ${selected?.name || 'this carrier'} yours?`}
        description={
          dropMode
            ? 'Nothing new will be written to this carrier. A letter already sent continues.'
            : 'The engine prepares a letter or form sheet for this phone company. You remain in control of sending and submitting.'
        }
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelected(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant={dropMode ? 'destructive' : 'default'} onClick={() => void saveChoice()} disabled={busy}>
              {busy ? 'Saving…' : dropMode ? 'Remove carrier' : 'Save carrier'}
            </Button>
          </>
        }
      >
        {!dropMode ? (
          <Field label="Your phone number with this carrier" htmlFor="carrier-phone" hint="Optional. Used only in the carrier request.">
            <Input id="carrier-phone" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+1 555 010 1234" />
          </Field>
        ) : null}
      </Dialog>
    </div>
  );
}
