'use client';

import * as React from 'react';
import Link from 'next/link';
import { Pencil, Plus, ShieldAlert, Trash2, Upload, UserRound } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type { EmailAccount, Jurisdiction, Meta, Profile } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { useToast } from '@/components/toast';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';

interface OtherPair {
  key: string;
  value: string;
}

interface FormState {
  name: string;
  primary_email: string;
  jurisdiction: string;
  country: string;
  city: string;
  region: string;
  extra_emails: string;
  aliases: string;
  phone_numbers: string;
  address_line1: string;
  address_line2: string;
  postal_code: string;
  other_info: OtherPair[];
  reply_only: boolean;
  email_account_id: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  primary_email: '',
  jurisdiction: '',
  country: '',
  city: '',
  region: '',
  extra_emails: '',
  aliases: '',
  phone_numbers: '',
  address_line1: '',
  address_line2: '',
  postal_code: '',
  other_info: [],
  reply_only: false,
  email_account_id: '',
};

function splitList(value: string): string[] {
  return value
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatList(values: string[]): string {
  return values.join(', ');
}

export default function ProfilesPage() {
  const { toast } = useToast();
  const [profiles, setProfiles] = React.useState<Profile[] | null>(null);
  const [accounts, setAccounts] = React.useState<EmailAccount[]>([]);
  const [jurisdictions, setJurisdictions] = React.useState<Jurisdiction[]>([]);
  const [error, setError] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Profile | null>(null);
  const [form, setForm] = React.useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState('');
  const [deleting, setDeleting] = React.useState<Profile | null>(null);
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [importOpen, setImportOpen] = React.useState(false);
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [importAccount, setImportAccount] = React.useState('');
  const [importBusy, setImportBusy] = React.useState(false);
  const [importError, setImportError] = React.useState('');

  const load = React.useCallback(async () => {
    setError('');
    try {
      const [profileRows, accountRows, meta] = await Promise.all([
        api<Profile[]>('/api/profiles'),
        api<EmailAccount[]>('/api/email-accounts'),
        api<Meta>('/api/meta'),
      ]);
      setProfiles(profileRows);
      setAccounts(accountRows);
      setJurisdictions(meta.jurisdictions);
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setOpen(true);
  }

  function openEdit(profile: Profile) {
    setEditing(profile);
    setForm({
      name: profile.name,
      primary_email: profile.primary_email,
      jurisdiction: profile.jurisdiction,
      country: profile.country,
      city: profile.city,
      region: profile.region,
      extra_emails: formatList(profile.extra_emails),
      aliases: formatList(profile.aliases),
      phone_numbers: formatList(profile.phone_numbers),
      address_line1: profile.address_line1,
      address_line2: profile.address_line2,
      postal_code: profile.postal_code,
      other_info: Object.entries(profile.other_info || {}).map(([key, value]) => ({ key, value })),
      reply_only: profile.reply_only,
      email_account_id: profile.email_account_id ? String(profile.email_account_id) : '',
    });
    setFormError('');
    setOpen(true);
  }

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function pickJurisdiction(key: string) {
    const chosen = jurisdictions.find((item) => item.key === key);
    setForm((current) => ({
      ...current,
      jurisdiction: key,
      country: current.country || (chosen ? chosen.country : ''),
    }));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    const payload = {
      name: form.name,
      primary_email: form.primary_email,
      jurisdiction: form.jurisdiction,
      country: form.country,
      city: form.city,
      region: form.region,
      extra_emails: splitList(form.extra_emails),
      aliases: splitList(form.aliases),
      phone_numbers: splitList(form.phone_numbers),
      address_line1: form.address_line1,
      address_line2: form.address_line2,
      postal_code: form.postal_code,
      other_info: Object.fromEntries(form.other_info.filter((pair) => pair.key.trim()).map((pair) => [pair.key.trim(), pair.value])),
      reply_only: form.reply_only,
      email_account_id: form.email_account_id ? Number(form.email_account_id) : null,
    };
    setSaving(true);
    try {
      if (editing) {
        await api<Profile>(`/api/profiles/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        toast({ title: 'Profile updated', description: 'Unsent drafts were rewritten with the new details.', variant: 'success' });
      } else {
        await api<Profile>('/api/profiles', { method: 'POST', body: JSON.stringify(payload) });
        toast({ title: 'Profile created', variant: 'success' });
      }
      setOpen(false);
      await load();
    } catch (problem) {
      setFormError(errorMessage(problem));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api(`/api/profiles/${deleting.id}`, { method: 'DELETE' });
      toast({ title: 'Profile deleted', description: 'Its stored requests, replies and drafts were removed.', variant: 'success' });
      setDeleting(null);
      await load();
    } catch (problem) {
      toast({ title: 'Could not delete profile', description: errorMessage(problem), variant: 'error' });
    } finally {
      setDeleteBusy(false);
    }
  }

  function openImport() {
    setImportFile(null);
    setImportAccount('');
    setImportError('');
    setImportOpen(true);
  }

  async function importState(event?: React.FormEvent) {
    event?.preventDefault();
    setImportError('');
    if (!importFile) {
      setImportError('Choose a state.json file exported from the Python engine.');
      return;
    }
    let state: unknown;
    try {
      state = JSON.parse(await importFile.text());
    } catch {
      setImportError('That file is not valid JSON.');
      return;
    }
    setImportBusy(true);
    try {
      const result = await api<{ profile: Profile; imported: { requests: number; brokers: number }; rewritten: number }>('/api/profiles/import', {
        method: 'POST',
        body: JSON.stringify({ state, email_account_id: importAccount ? Number(importAccount) : null }),
      });
      toast({
        title: 'Existing state imported',
        description: `${result.imported.requests} request(s) and ${result.imported.brokers} broker(s) brought into ${result.profile.name}.`,
        variant: 'success',
      });
      setImportOpen(false);
      await load();
    } catch (problem) {
      setImportError(errorMessage(problem));
    } finally {
      setImportBusy(false);
    }
  }

  const selected = jurisdictions.find((item) => item.key === form.jurisdiction);
  const connectedAccounts = accounts.filter((account) => account.status === 'connected');

  return (
    <div>
      <PageHeader
        eyebrow="Identity"
        title="Profiles"
        description="Each profile is an isolated identity: its own details, request history and engine folder. Use one profile per person."
        actions={
          <>
            <Button variant="outline" onClick={openImport}>
              <Upload />
              Import state
            </Button>
            <Button onClick={openCreate}>
              <Plus />
              Add profile
            </Button>
          </>
        }
      />

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!profiles && !error ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      ) : null}

      {profiles && profiles.length === 0 ? (
        <EmptyState
          icon={UserRound}
          title="No profiles yet"
          description="A profile tells the engine whose data to remove and which law to quote. Start with yourself — you can add others later."
          action={
            <Button onClick={openCreate}>
              <Plus />
              Add your first profile
            </Button>
          }
        />
      ) : null}

      {profiles && profiles.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {profiles.map((profile) => {
            const place = jurisdictions.find((item) => item.key === profile.jurisdiction);
            return (
              <Card key={profile.id} className="overflow-hidden">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-serif text-xl font-medium tracking-tight">{profile.name}</h2>
                        {profile.reply_only ? <Badge variant="outline">Reply-only address</Badge> : null}
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">{profile.primary_email}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button variant="ghost" size="icon-sm" onClick={() => openEdit(profile)} aria-label={`Edit ${profile.name}`}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDeleting(profile)}
                        aria-label={`Delete ${profile.name}`}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Jurisdiction</dt>
                      <dd className="mt-0.5 font-medium">{place?.label || profile.jurisdiction}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Law</dt>
                      <dd className="mt-0.5 font-medium">{place?.law_name || place?.law || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Sending mailbox</dt>
                      <dd className="mt-0.5 font-medium">
                        {profile.email_account?.email_address || <span className="text-warning">Not assigned</span>}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Location</dt>
                      <dd className="mt-0.5 font-medium">
                        {[profile.city, profile.region, profile.country].filter(Boolean).join(', ') || 'Not provided'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Other emails</dt>
                      <dd className="mt-0.5 font-medium">{profile.extra_emails.length || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Aliases / phones</dt>
                      <dd className="mt-0.5 font-medium">
                        {profile.aliases.length} / {profile.phone_numbers.length}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                    <Link href={`/requests?profile=${profile.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                      View requests
                    </Link>
                    <Link href={`/campaigns/new?profile=${profile.id}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                      New campaign
                    </Link>
                    <span className="ml-auto text-[11px] text-muted-foreground">Updated {formatDate(profile.updated_at)}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      <div className="mt-6 flex items-start gap-2.5 rounded-sm border border-border border-l-2 border-l-accent bg-card/50 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-primary" />
        <p>
          Profiles never share draft letters, broker status or reply history. Only the fields below are ever included in a request — no street address,
          birthday or ID is put in a letter by the original engine.
        </p>
      </div>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit profile' : 'New profile'}
        description="Only the details needed to identify you to a broker. Nothing is sent while you save."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="profile-form" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create profile'}
            </Button>
          </>
        }
      >
        <form id="profile-form" onSubmit={save} className="space-y-5">
          {formError ? (
            <div role="alert" className="rounded-sm border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
              {formError}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full legal name" htmlFor="profile-name" className="sm:col-span-2">
              <Input
                id="profile-name"
                required
                value={form.name}
                onChange={(event) => update('name', event.target.value)}
                placeholder="Avery Exampleton"
                maxLength={200}
              />
            </Field>
            <Field label="Primary email" htmlFor="profile-email" hint="The address brokers should know and reply to.">
              <Input
                id="profile-email"
                type="email"
                required
                value={form.primary_email}
                onChange={(event) => update('primary_email', event.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            <Field label="Sending mailbox" htmlFor="profile-account" hint="Used for letters from this profile unless a campaign overrides it.">
              <Select
                id="profile-account"
                value={form.email_account_id}
                onChange={(event) => update('email_account_id', event.target.value)}
              >
                <option value="">Not assigned</option>
                {connectedAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.email_address}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Jurisdiction" htmlFor="profile-jurisdiction" hint={selected ? `Letter quotes: ${selected.law_name}` : 'Which law should the letter quote?'}>
              <Select id="profile-jurisdiction" required value={form.jurisdiction} onChange={(event) => pickJurisdiction(event.target.value)}>
                <option value="">Choose where you live</option>
                {jurisdictions.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Country or territory" htmlFor="profile-country" hint="Optional. Must match the jurisdiction.">
              <Input id="profile-country" value={form.country} onChange={(event) => update('country', event.target.value)} placeholder="United States" />
            </Field>
            <Field label="City, town or village" htmlFor="profile-city">
              <Input id="profile-city" value={form.city} onChange={(event) => update('city', event.target.value)} maxLength={120} />
            </Field>
            <Field label="State, county or region" htmlFor="profile-region">
              <Input id="profile-region" value={form.region} onChange={(event) => update('region', event.target.value)} placeholder="CA" maxLength={120} />
            </Field>
          </div>

          <div className="divider" />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Other emails brokers may know" htmlFor="profile-extra-emails" hint="Comma or line separated. The engine lists these so brokers can find older records.">
              <Textarea
                id="profile-extra-emails"
                rows={2}
                value={form.extra_emails}
                onChange={(event) => update('extra_emails', event.target.value)}
                placeholder="old@example.com, work@example.com"
              />
            </Field>
            <Field label="Known aliases" htmlFor="profile-aliases" hint="Maiden or former names, comma separated. Stored only; not added to letters automatically.">
              <Textarea
                id="profile-aliases"
                rows={2}
                value={form.aliases}
                onChange={(event) => update('aliases', event.target.value)}
              />
            </Field>
            <Field label="Phone numbers" htmlFor="profile-phones" hint="Stored for reference and carrier opt-ins; never added to ordinary broker letters.">
              <Input id="profile-phones" value={form.phone_numbers} onChange={(event) => update('phone_numbers', event.target.value)} placeholder="+1 555 0100" />
            </Field>
            <div className="flex flex-col justify-end gap-1.5">
              <div className="flex items-center justify-between gap-3 rounded-sm border border-border bg-background/60 px-3 py-2.5">
                <div>
                  <p className="text-[13px] font-medium">Reply-only email</p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">The sending address is new; letters give brokers only the other address(es).</p>
                </div>
                <Switch checked={form.reply_only} onChange={(value) => update('reply_only', value)} label="Reply-only email" />
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Street address line 1" htmlFor="profile-address1" hint="Stored only; not included in letters." className="sm:col-span-2">
              <Input id="profile-address1" value={form.address_line1} onChange={(event) => update('address_line1', event.target.value)} autoComplete="address-line1" />
            </Field>
            <Field label="Postal code" htmlFor="profile-postal" hint="Stored only.">
              <Input id="profile-postal" value={form.postal_code} onChange={(event) => update('postal_code', event.target.value)} autoComplete="postal-code" />
            </Field>
            <Field label="Street address line 2" htmlFor="profile-address2" className="sm:col-span-3">
              <Input id="profile-address2" value={form.address_line2} onChange={(event) => update('address_line2', event.target.value)} autoComplete="address-line2" />
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <p className="text-[13px] font-medium">Other information</p>
                <p className="text-[11px] text-muted-foreground">Optional facts a specific broker may require. Stored locally, never added to letters automatically.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => update('other_info', [...form.other_info, { key: '', value: '' }])}
              >
                <Plus />
                Add field
              </Button>
            </div>
            {form.other_info.length > 0 ? (
              <div className="space-y-2">
                {form.other_info.map((pair, index) => (
                  <div key={index} className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
                    <Input
                      aria-label="Field name"
                      placeholder="Field name"
                      value={pair.key}
                      onChange={(event) => {
                        const next = [...form.other_info];
                        next[index] = { ...next[index], key: event.target.value };
                        update('other_info', next);
                      }}
                    />
                    <Input
                      aria-label="Field value"
                      placeholder="Value"
                      value={pair.value}
                      onChange={(event) => {
                        const next = [...form.other_info];
                        next[index] = { ...next[index], value: event.target.value };
                        update('other_info', next);
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove field"
                      onClick={() => update('other_info', form.other_info.filter((_, item) => item !== index))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(value) => {
          if (!value) setDeleting(null);
        }}
        title="Delete this profile?"
        description="This removes the profile from Privacy Manager and deletes its engine folder, including drafts, request records and reply history."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)} disabled={deleteBusy}>
              Keep profile
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()} disabled={deleteBusy}>
              {deleteBusy ? 'Deleting…' : 'Delete profile and history'}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">{deleting?.name}</span> will disappear from every campaign and request list. This cannot be undone.
          Audited deletions of sent requests are kept only as a history entry with no personal details.
        </p>
      </Dialog>

      <Dialog
        open={importOpen}
        onOpenChange={setImportOpen}
        title="Import an existing engine state"
        description="Bring a state.json from the Python engine into a new isolated profile. Credentials and mail settings are never imported."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setImportOpen(false)} disabled={importBusy}>
              Cancel
            </Button>
            <Button onClick={() => void importState()} disabled={importBusy}>
              <Upload />
              {importBusy ? 'Importing…' : 'Import state'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" onSubmit={importState}>
          {importError ? (
            <div role="alert" className="rounded-sm border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
              {importError}
            </div>
          ) : null}
          <Field label="state.json" htmlFor="import-state-file" hint="Exported from the Python engine (FDB_HOME/state.json). Maximum 5 MB.">
            <input
              id="import-state-file"
              type="file"
              accept=".json,application/json"
              onChange={(event) => setImportFile(event.target.files?.[0] || null)}
              className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
            />
          </Field>
          <Field label="Assign a mailbox" htmlFor="import-account" hint="Optional. The imported profile keeps its request history; choose which connected account sends new mail.">
            <Select id="import-account" value={importAccount} onChange={(event) => setImportAccount(event.target.value)}>
              <option value="">Not assigned</option>
              {connectedAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.email_address}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Existing requests, broker notes, queued mail and history are copied into the profile’s own engine folder. OAuth tokens, mail passwords and the old engine folder path are not imported.
          </p>
        </form>
      </Dialog>
    </div>
  );
}
