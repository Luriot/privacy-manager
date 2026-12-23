'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Mail,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type { EmailAccount, Meta } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

const PROVIDER_LABEL: Record<string, string> = {
  gmail: 'Gmail',
  graph: 'Microsoft Outlook',
  imap_smtp: 'IMAP / SMTP',
};

const PROVIDER_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  gmail: Mail,
  graph: Cloud,
  imap_smtp: Server,
};

interface ImapForm {
  email_address: string;
  display_name: string;
  username: string;
  password: string;
  smtp_host: string;
  smtp_port: string;
  smtp_security: string;
  imap_host: string;
  imap_port: string;
  imap_security: string;
}

const EMPTY_IMAP: ImapForm = {
  email_address: '',
  display_name: '',
  username: '',
  password: '',
  smtp_host: '',
  smtp_port: '587',
  smtp_security: 'starttls',
  imap_host: '',
  imap_port: '993',
  imap_security: 'ssl',
};

export default function EmailAccountsPage() {
  const { toast } = useToast();
  const [accounts, setAccounts] = React.useState<EmailAccount[] | null>(null);
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [error, setError] = React.useState('');
  const [busyId, setBusyId] = React.useState<number | null>(null);
  const [oauthBusy, setOauthBusy] = React.useState('');
  const [disconnect, setDisconnect] = React.useState<EmailAccount | null>(null);
  const [disconnectBusy, setDisconnectBusy] = React.useState(false);
  const [imapOpen, setImapOpen] = React.useState(false);
  const [imapForm, setImapForm] = React.useState<ImapForm>(EMPTY_IMAP);
  const [imapError, setImapError] = React.useState('');
  const [imapBusy, setImapBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const load = React.useCallback(async () => {
    setError('');
    try {
      const [rows, metaData] = await Promise.all([api<EmailAccount[]>('/api/email-accounts'), api<Meta>('/api/meta')]);
      setAccounts(rows);
      setMeta(metaData);
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }, []);

  React.useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const connected = params.get('connected');
    const oauthError = params.get('oauth_error');
    if (connected) {
      setNotice({ kind: 'ok', text: `${PROVIDER_LABEL[connected] || connected} connected. Select a mailbox when you start a campaign.` });
    } else if (oauthError) {
      setNotice({ kind: 'error', text: oauthError });
    }
    if (connected || oauthError) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [load]);

  async function connectOAuth(provider: 'gmail' | 'graph') {
    setOauthBusy(provider);
    setNotice(null);
    try {
      const response = await api<{ authorization_url: string }>(`/api/email-accounts/oauth/${provider}/start`, { method: 'POST' });
      window.location.href = response.authorization_url;
    } catch (problem) {
      setOauthBusy('');
      toast({ title: 'Could not start sign-in', description: errorMessage(problem), variant: 'error' });
    }
  }

  async function sync(account: EmailAccount) {
    setBusyId(account.id);
    setNotice(null);
    try {
      const result = await api<{ new_messages: number; errors: { profile_id: number; error: string }[] }>(
        `/api/email-accounts/${account.id}/sync`,
        { method: 'POST' },
      );
      toast({
        title: result.new_messages > 0 ? `${result.new_messages} new message(s) read` : 'Mailbox checked',
        description: result.errors.length > 0 ? result.errors[0].error : 'Only mail about your requests was read and classified.',
        variant: result.errors.length > 0 ? 'error' : 'success',
      });
      await load();
    } catch (problem) {
      toast({ title: 'Sync failed', description: errorMessage(problem), variant: 'error' });
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDisconnect() {
    if (!disconnect) return;
    setDisconnectBusy(true);
    try {
      await api(`/api/email-accounts/${disconnect.id}`, { method: 'DELETE' });
      toast({
        title: 'Mailbox disconnected',
        description: 'Stored credentials were deleted. Profiles and campaigns that used it must choose another mailbox.',
        variant: 'success',
      });
      setDisconnect(null);
      await load();
    } catch (problem) {
      toast({ title: 'Could not disconnect', description: errorMessage(problem), variant: 'error' });
    } finally {
      setDisconnectBusy(false);
    }
  }

  function updateImap<K extends keyof ImapForm>(key: K, value: ImapForm[K]) {
    setImapForm((current) => ({ ...current, [key]: value }));
  }

  async function connectImap(event: React.FormEvent) {
    event.preventDefault();
    setImapError('');
    setImapBusy(true);
    try {
      await api<EmailAccount>('/api/email-accounts', {
        method: 'POST',
        body: JSON.stringify({
          ...imapForm,
          smtp_port: Number(imapForm.smtp_port),
          imap_port: Number(imapForm.imap_port),
        }),
      });
      setImapOpen(false);
      setImapForm(EMPTY_IMAP);
      toast({ title: 'Mailbox connected', description: 'Use “Sync now” to test reading its mail.', variant: 'success' });
      await load();
    } catch (problem) {
      setImapError(errorMessage(problem));
    } finally {
      setImapBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Mailboxes"
        title="Email accounts"
        description="Send removal requests from your own mailbox and read replies from it. Tokens are encrypted at rest and never sent to the browser."
        actions={
          <Button variant="outline" onClick={() => setImapOpen(true)}>
            <Plus />
            Connect IMAP / SMTP
          </Button>
        }
      />

      {notice ? (
        <div
          role="status"
          className={`mb-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            notice.kind === 'ok' ? 'border-success/30 bg-success/5 text-foreground' : 'border-destructive/30 bg-destructive/5 text-destructive'
          }`}
        >
          {notice.kind === 'ok' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <AlertCircle className="mt-0.5 size-4 shrink-0" />}
          <span className="leading-relaxed">{notice.text}</span>
        </div>
      ) : null}

      <div className="mb-4 grid gap-3 md:grid-cols-2">
        <Card>
          <CardContent className="flex h-full flex-col p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-secondary">
                    <Mail className="size-4" />
                  </span>
                  <h2 className="font-serif text-xl font-medium tracking-tight">Gmail</h2>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Google OAuth with Gmail send and read-only scopes. The engine only reads mail mentioning your requests.
                </p>
              </div>
              {meta?.oauth.gmail_configured ? <Badge variant="success">Available</Badge> : <Badge variant="muted">Not configured</Badge>}
            </div>
            <div className="mt-4 flex items-center gap-2">
              <Button onClick={() => void connectOAuth('gmail')} disabled={!meta?.oauth.gmail_configured || oauthBusy === 'gmail'}>
                <Mail />
                {oauthBusy === 'gmail' ? 'Opening Google…' : 'Connect Gmail'}
              </Button>
              {!meta?.oauth.gmail_configured ? (
                <span className="text-[11px] text-muted-foreground">Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.</span>
              ) : null}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex h-full flex-col p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-secondary">
                    <Cloud className="size-4" />
                  </span>
                  <h2 className="font-serif text-xl font-medium tracking-tight">Microsoft Outlook</h2>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Microsoft Graph with Mail.Send, Mail.Read, User.Read and offline_access.
                </p>
              </div>
              {meta?.oauth.microsoft_configured ? <Badge variant="success">Available</Badge> : <Badge variant="muted">Not configured</Badge>}
            </div>
            <div className="mt-4 flex items-center gap-2">
              <Button onClick={() => void connectOAuth('graph')} disabled={!meta?.oauth.microsoft_configured || oauthBusy === 'graph'}>
                <Cloud />
                {oauthBusy === 'graph' ? 'Opening Microsoft…' : 'Connect Outlook'}
              </Button>
              {!meta?.oauth.microsoft_configured ? (
                <span className="text-[11px] text-muted-foreground">Set MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET.</span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!accounts && !error ? (
        <div className="space-y-3">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      ) : null}

      {accounts && accounts.length === 0 ? (
        <EmptyState
          icon={Unplug}
          title="No mailbox connected"
          description="Connect Gmail, Outlook, or any IMAP/SMTP mailbox. You can connect several and choose which one sends each campaign."
          action={
            <Button variant="outline" onClick={() => setImapOpen(true)}>
              <Plus />
              Connect IMAP / SMTP
            </Button>
          }
        />
      ) : null}

      {accounts && accounts.length > 0 ? (
        <ul className="space-y-3">
          {accounts.map((account) => {
            const Icon = PROVIDER_ICON[account.provider] || Mail;
            return (
              <li key={account.id}>
                <Card>
                  <CardContent className="p-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="flex size-8 items-center justify-center rounded-lg bg-secondary">
                            <Icon className="size-4" />
                          </span>
                          <p className="truncate text-[15px] font-semibold tracking-tight">{account.email_address}</p>
                          <Badge variant="outline">{PROVIDER_LABEL[account.provider] || account.provider}</Badge>
                          {account.status === 'connected' ? (
                            <Badge variant="success">Connected</Badge>
                          ) : account.status === 'error' ? (
                            <Badge variant="danger">Needs attention</Badge>
                          ) : (
                            <Badge variant="muted">{account.status}</Badge>
                          )}
                        </div>
                        <dl className="mt-3 grid gap-x-6 gap-y-2 text-[11.5px] sm:grid-cols-2">
                          <div>
                            <dt className="text-muted-foreground">Last sync</dt>
                            <dd className="mt-0.5 font-medium">{account.last_sync_at ? formatDate(account.last_sync_at, true) : 'Never'}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Connected</dt>
                            <dd className="mt-0.5 font-medium">{formatDate(account.created_at)}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Credentials</dt>
                            <dd className="mt-0.5 font-medium">{account.has_credentials ? 'Encrypted on server' : 'None stored'}</dd>
                          </div>
                          {account.provider === 'imap_smtp' ? (
                            <div>
                              <dt className="text-muted-foreground">Servers</dt>
                              <dd className="mt-0.5 font-medium">
                                {account.smtp_host}:{account.smtp_port} / {account.imap_host}:{account.imap_port}
                              </dd>
                            </div>
                          ) : (
                            <div>
                              <dt className="text-muted-foreground">Scopes</dt>
                              <dd className="mt-0.5 break-words font-medium">{account.scopes || '—'}</dd>
                            </div>
                          )}
                        </dl>
                        {account.last_error ? (
                          <p className="mt-3 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2 text-[11.5px] leading-relaxed text-destructive">
                            {account.last_error}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => void sync(account)} disabled={busyId === account.id}>
                          <RefreshCw className={busyId === account.id ? 'animate-spin' : ''} />
                          {busyId === account.id ? 'Syncing…' : 'Sync now'}
                        </Button>
                        <Button
                          variant="destructive-outline"
                          size="sm"
                          onClick={() => setDisconnect(account)}
                          disabled={busyId === account.id}
                        >
                          <Trash2 />
                          Disconnect
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-border bg-card/50 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        <div>
          <p className="font-medium text-foreground">Minimum access, local by default.</p>
          <p className="mt-1">
            Gmail requests only <span className="font-mono text-[11px]">gmail.send</span> and{' '}
            <span className="font-mono text-[11px]">gmail.readonly</span>; Outlook requests Mail.Send, Mail.Read and User.Read. No credentials are hardcoded:
            self-hosters create their own OAuth app and set the environment variables. For public distribution, Google requires OAuth app verification for these
            scopes — see <span className="font-mono text-[11px]">docs/OAUTH_SETUP.md</span>.
          </p>
        </div>
      </div>

      <Dialog
        open={disconnect !== null}
        onOpenChange={(value) => {
          if (!value) setDisconnect(null);
        }}
        title="Disconnect this mailbox?"
        description="Its encrypted tokens and password are deleted from this server. Profiles and campaigns that used it must choose another mailbox."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDisconnect(null)} disabled={disconnectBusy}>
              Keep connected
            </Button>
            <Button variant="destructive" onClick={() => void confirmDisconnect()} disabled={disconnectBusy}>
              {disconnectBusy ? 'Disconnecting…' : 'Disconnect mailbox'}
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">{disconnect?.email_address}</span> will stop syncing. Mail already classified stays in your inbox history.
          </p>
          <p>For Gmail, the app attempts to revoke the token at Google. For Microsoft, remove the app’s consent from your Microsoft account if you want to revoke it there too.</p>
        </div>
      </Dialog>

      <Dialog
        open={imapOpen}
        onOpenChange={setImapOpen}
        title="Connect an IMAP / SMTP mailbox"
        description="Use an app password from your provider. Plain passwords are rejected; connections require TLS."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setImapOpen(false)} disabled={imapBusy}>
              Cancel
            </Button>
            <Button type="submit" form="imap-form" disabled={imapBusy}>
              {imapBusy ? 'Saving…' : 'Save mailbox'}
            </Button>
          </>
        }
      >
        <form id="imap-form" onSubmit={connectImap} className="space-y-4">
          {imapError ? (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
              {imapError}
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email address" htmlFor="imap-email">
              <Input id="imap-email" type="email" required value={imapForm.email_address} onChange={(event) => updateImap('email_address', event.target.value)} />
            </Field>
            <Field label="Display name" htmlFor="imap-name">
              <Input id="imap-name" value={imapForm.display_name} onChange={(event) => updateImap('display_name', event.target.value)} />
            </Field>
            <Field label="Username" htmlFor="imap-user" hint="Often the full email address.">
              <Input id="imap-user" value={imapForm.username} onChange={(event) => updateImap('username', event.target.value)} placeholder="Same as email" />
            </Field>
            <Field label="App password" htmlFor="imap-password" hint="Stored encrypted; never shown again.">
              <Input id="imap-password" type="password" required value={imapForm.password} onChange={(event) => updateImap('password', event.target.value)} autoComplete="new-password" />
            </Field>
            <Field label="SMTP host" htmlFor="imap-smtp-host">
              <Input id="imap-smtp-host" required value={imapForm.smtp_host} onChange={(event) => updateImap('smtp_host', event.target.value)} placeholder="smtp.example.com" />
            </Field>
            <div className="grid grid-cols-[1fr_1.2fr] gap-2">
              <Field label="Port" htmlFor="imap-smtp-port">
                <Input id="imap-smtp-port" type="number" required min={1} max={65535} value={imapForm.smtp_port} onChange={(event) => updateImap('smtp_port', event.target.value)} />
              </Field>
              <Field label="Encryption" htmlFor="imap-smtp-security">
                <Select id="imap-smtp-security" value={imapForm.smtp_security} onChange={(event) => updateImap('smtp_security', event.target.value)}>
                  <option value="starttls">STARTTLS</option>
                  <option value="ssl">SSL / TLS</option>
                </Select>
              </Field>
            </div>
            <Field label="IMAP host" htmlFor="imap-imap-host">
              <Input id="imap-imap-host" required value={imapForm.imap_host} onChange={(event) => updateImap('imap_host', event.target.value)} placeholder="imap.example.com" />
            </Field>
            <div className="grid grid-cols-[1fr_1.2fr] gap-2">
              <Field label="Port" htmlFor="imap-imap-port">
                <Input id="imap-imap-port" type="number" required min={1} max={65535} value={imapForm.imap_port} onChange={(event) => updateImap('imap_port', event.target.value)} />
              </Field>
              <Field label="Encryption" htmlFor="imap-imap-security">
                <Select id="imap-imap-security" value={imapForm.imap_security} onChange={(event) => updateImap('imap_security', event.target.value)}>
                  <option value="ssl">SSL / TLS</option>
                  <option value="starttls">STARTTLS</option>
                </Select>
              </Field>
            </div>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
