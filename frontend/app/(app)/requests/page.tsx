'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Inbox,
  ListChecks,
  MailPlus,
  MessageSquareReply,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
} from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type { FormCheck, Profile, QueuedMail, RequestRow, RequestsResponse } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { ClassificationBadge, StatusBadge } from '@/components/status-badge';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const FILTERS: { key: string; label: string; states: string[] | null }[] = [
  { key: 'all', label: 'All', states: null },
  { key: 'draft', label: 'Not sent', states: ['generated', 'form_ready'] },
  { key: 'waiting', label: 'Waiting', states: ['awaiting_response', 'response_received', 'followup_ready'] },
  { key: 'attention', label: 'Needs attention', states: ['needs_attention', 'refused'] },
  { key: 'removed', label: 'Removed / opted out', states: ['accepted', 'confirmed', 'opt_out'] },
  { key: 'failed', label: 'Failed', states: ['failed'] },
];

interface FormActionResponse {
  broker?: string;
  meaning?: string;
  answer?: { subject?: string; body?: string };
}

function RequestCard({
  row,
  onReply,
  onVerify,
  onUnverify,
  onCheckForm,
  onFormProblem,
  onIdWall,
  onSendDraft,
  busy,
}: {
  row: RequestRow;
  onReply: (ref: string) => void;
  onVerify: (row: RequestRow) => void;
  onUnverify: (row: RequestRow) => void;
  onCheckForm: (row: RequestRow) => void;
  onFormProblem: (row: RequestRow) => void;
  onIdWall: (row: RequestRow) => void;
  onSendDraft: (row: RequestRow) => void;
  busy: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const verifiable = (row.status === 'accepted' || row.status === 'opt_out') && !row.verified;
  const canSendDraft = row.channel === 'email' && row.raw_state === 'draft' && !row.sent_at;
  return (
    <li className="surface overflow-hidden">
      <div className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-serif text-[23px] font-medium leading-none tracking-[-0.01em]">{row.broker_name}</p>
              <StatusBadge status={row.status} />
              {row.verified ? (
                <Badge variant="success" className="text-[10px]">
                  <ShieldCheck className="size-3" />
                  You verified
                </Badge>
              ) : null}
              {row.channel === 'form' ? (
                <Badge variant="outline" className="text-[10px]">
                  Form
                </Badge>
              ) : null}
            </div>
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span className="mono-ref">{row.ref}</span>
              {row.profile_name ? <span>{row.profile_name}</span> : null}
              {row.sent_at ? <span>sent {formatDate(row.sent_at)}</span> : null}
              {row.due_at ? <span>follow-up due {formatDate(row.due_at)}</span> : null}
              {row.their_ref ? <span>their ref: {row.their_ref}</span> : null}
              {row.pending_followups.length > 0 ? <span className="text-warning">{row.pending_followups.join(', ')} queued</span> : null}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">{row.display_state}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {verifiable ? (
              <Button variant="outline" size="sm" onClick={() => onVerify(row)} disabled={busy}>
                <ShieldCheck />
                Mark verified
              </Button>
            ) : null}
            {row.verified ? (
              <Button variant="ghost" size="sm" onClick={() => onUnverify(row)} disabled={busy}>
                Unverify
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => onReply(row.ref)}>
              <MessageSquareReply />
              Paste reply
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setOpen((value) => !value)}
              aria-label={open ? 'Hide details' : 'Show details'}
              aria-expanded={open}
            >
              {open ? <ChevronUp /> : <ChevronDown />}
            </Button>
          </div>
        </div>
      </div>
      {open ? (
        <div className="border-t border-border bg-background/40 px-4 py-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {row.campaign ? (
              <Link href={`/campaigns/${row.campaign.campaign_id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                Open campaign: {row.campaign.campaign_name}
              </Link>
            ) : null}
            {row.broker_website ? (
              <a href={row.broker_website} target="_blank" rel="noreferrer noopener" className="link text-xs">
                Broker website
              </a>
            ) : null}
            {row.broker_rights_url ? (
              <a href={row.broker_rights_url} target="_blank" rel="noreferrer noopener" className="link text-xs">
                Removal page
              </a>
            ) : null}
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {canSendDraft ? (
              <Button variant="outline" size="sm" onClick={() => onSendDraft(row)} disabled={busy}>
                <Send />
                Send request
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => onCheckForm(row)} disabled={busy}>
              <Search />
              Check form
            </Button>
            <Button variant="outline" size="sm" onClick={() => onFormProblem(row)} disabled={busy}>
              <AlertTriangle />
              Form problem
            </Button>
            <Button variant="outline" size="sm" onClick={() => onIdWall(row)} disabled={busy}>
              <ShieldAlert />
              Form demands ID
            </Button>
          </div>
          {row.form_check?.meaning ? (
            <div className="mb-3 rounded-lg border border-border bg-card p-3 text-xs leading-relaxed">
              <p className="eyebrow text-[10px]">Last form check</p>
              <p className="mt-1 text-muted-foreground">{row.form_check.meaning}</p>
              {(row.form_check.needs || []).length > 0 ? (
                <p className="mt-1 text-muted-foreground">
                  Required: {row.form_check.needs.join(', ')}
                </p>
              ) : null}
            </div>
          ) : null}
          {row.channel === 'form' && row.status === 'form_ready' ? (
            <p className="mb-3 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs leading-relaxed text-muted-foreground">
              This request is a form sheet. Open the broker’s own page, paste the text, submit it yourself, then mark it submitted from the campaign page.
            </p>
          ) : null}
          <p className="eyebrow text-[10px]">Subject</p>
          <p className="mt-1 text-[13px] font-medium leading-relaxed">{row.subject || '—'}</p>
          <p className="eyebrow mt-4 text-[10px]">Request text</p>
          <pre className="mt-1.5 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-card p-3.5 font-sans text-[12.5px] leading-relaxed">
            {row.body}
          </pre>
          {row.answers.length > 0 ? (
            <div className="mt-4">
              <p className="eyebrow text-[10px]">Broker reply kinds</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {row.answers.map((answer) => (
                  <ClassificationBadge key={answer} kind={answer} />
                ))}
              </div>
            </div>
          ) : null}
          {row.log.length > 0 ? (
            <div className="mt-4">
              <p className="eyebrow text-[10px]">History</p>
              <ul className="mt-1.5 space-y-1 font-mono text-[11px] leading-relaxed text-muted-foreground">
                {row.log.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export default function RequestsPage() {
  const { toast } = useToast();
  const [profiles, setProfiles] = React.useState<Profile[] | null>(null);
  const [profileId, setProfileId] = React.useState('');
  const [data, setData] = React.useState<RequestsResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [filter, setFilter] = React.useState('all');
  const [busy, setBusy] = React.useState(false);
  const [chaseBusy, setChaseBusy] = React.useState(false);
  const [sendOpen, setSendOpen] = React.useState(false);
  const [replyOpen, setReplyOpen] = React.useState(false);
  const [replyRef, setReplyRef] = React.useState('');
  const [replyText, setReplyText] = React.useState('');
  const [replyAuto, setReplyAuto] = React.useState(false);
  const [replyError, setReplyError] = React.useState('');
  const [verifyRow, setVerifyRow] = React.useState<RequestRow | null>(null);
  const [verifyNote, setVerifyNote] = React.useState('');
  const [verifyError, setVerifyError] = React.useState('');
  const [checkRow, setCheckRow] = React.useState<RequestRow | null>(null);
  const [checkUrl, setCheckUrl] = React.useState('');
  const [checkResult, setCheckResult] = React.useState<FormCheck | null>(null);
  const [checkError, setCheckError] = React.useState('');
  const [problemRow, setProblemRow] = React.useState<RequestRow | null>(null);
  const [problemReason, setProblemReason] = React.useState('broken');
  const [idRow, setIdRow] = React.useState<RequestRow | null>(null);
  const [sendRow, setSendRow] = React.useState<RequestRow | null>(null);
  const defaultedProfile = React.useRef(false);

  const loadProfiles = React.useCallback(async () => {
    try {
      const rows = await api<Profile[]>('/api/profiles');
      setProfiles(rows);
      if (defaultedProfile.current) return;
      defaultedProfile.current = true;
      const fromUrl = new URLSearchParams(window.location.search).get('profile');
      const chosen = rows.find((row) => String(row.id) === fromUrl) || rows[0];
      if (chosen) setProfileId(String(chosen.id));
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }, []);

  React.useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  const load = React.useCallback(
    async (quiet = false) => {
      if (!profileId) return;
      if (!quiet) setLoading(true);
      setError('');
      try {
        setData(await api<RequestsResponse>(`/api/profiles/${profileId}/requests`));
      } catch (problem) {
        setError(errorMessage(problem));
      } finally {
        setLoading(false);
      }
    },
    [profileId],
  );

  React.useEffect(() => {
    void load();
  }, [load]);

  const rows = React.useMemo(() => {
    if (!data) return [];
    const wanted = FILTERS.find((item) => item.key === filter)?.states;
    const text = search.trim().toLowerCase();
    return data.requests.filter((row) => {
      if (wanted && !wanted.includes(row.status)) return false;
      if (text && !`${row.broker_name} ${row.ref} ${row.subject}`.toLowerCase().includes(text)) return false;
      return true;
    });
  }, [data, filter, search]);

  async function runChase() {
    setChaseBusy(true);
    try {
      const result = await api<{ reminders: unknown[]; complaints: unknown[] }>(`/api/profiles/${profileId}/follow-ups/run`, { method: 'POST' });
      toast({
        title: 'Follow-up check complete',
        description: `${result.reminders.length} reminder(s) written, ${result.complaints.length} complaint route(s) identified.`,
        variant: 'success',
      });
      await load(true);
    } catch (problem) {
      toast({ title: 'Could not run follow-ups', description: errorMessage(problem), variant: 'error' });
    } finally {
      setChaseBusy(false);
    }
  }

  async function sendFollowups() {
    setBusy(true);
    try {
      const result = await api<{ sent: { ref: string; label: string }[] }>(`/api/profiles/${profileId}/follow-ups/send`, { method: 'POST' });
      setSendOpen(false);
      toast({ title: 'Follow-ups sent', description: `${result.sent.length} queued email(s) left your mailbox.`, variant: 'success' });
      await load(true);
    } catch (problem) {
      setSendOpen(false);
      toast({ title: 'Could not send follow-ups', description: errorMessage(problem), variant: 'error' });
      await load(true);
    } finally {
      setBusy(false);
    }
  }

  async function pasteReply() {
    setReplyError('');
    if (!replyRef || !replyText.trim()) {
      setReplyError('Choose the request and paste the broker’s reply.');
      return;
    }
    setBusy(true);
    try {
      const response = await api<{ result: { kind: string; meaning: string }; message: { classification: string } }>(
        `/api/profiles/${profileId}/requests/${replyRef}/reply`,
        { method: 'POST', body: JSON.stringify({ text: replyText, automatic: replyAuto }) },
      );
      setReplyOpen(false);
      setReplyText('');
      setReplyAuto(false);
      toast({
        title: 'Reply recorded',
        description: response.result.meaning || `Read as ${response.result.kind}.`,
        variant: 'success',
      });
      await load(true);
    } catch (problem) {
      setReplyError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  async function verifyRemoval() {
    if (!verifyRow) return;
    setVerifyError('');
    setBusy(true);
    try {
      await api(`/api/profiles/${profileId}/requests/${verifyRow.ref}/verify`, { method: 'POST', body: JSON.stringify({ note: verifyNote }) });
      setVerifyRow(null);
      setVerifyNote('');
      toast({ title: 'Removal marked verified', description: 'This is your own confirmation after checking the listing — not just the broker’s claim.', variant: 'success' });
      await load(true);
    } catch (problem) {
      setVerifyError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  async function unverify(row: RequestRow) {
    setBusy(true);
    try {
      await api(`/api/profiles/${profileId}/requests/${row.ref}/verify`, { method: 'DELETE' });
      toast({ title: 'Verification removed' });
      await load(true);
    } catch (problem) {
      toast({ title: 'Could not remove verification', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function openReply(ref: string) {
    setReplyRef(ref || '');
    setReplyText('');
    setReplyAuto(false);
    setReplyError('');
    setReplyOpen(true);
  }

  function openCheckForm(row: RequestRow) {
    setCheckRow(row);
    setCheckUrl(row.form_check?.url || '');
    setCheckResult(row.form_check || null);
    setCheckError('');
  }

  async function runCheckForm() {
    if (!checkRow) return;
    setBusy(true);
    setCheckError('');
    try {
      const result = await api<FormCheck>(`/api/profiles/${profileId}/requests/${checkRow.ref}/check-form`, {
        method: 'POST',
        body: JSON.stringify({ url: checkUrl.trim() }),
      });
      setCheckResult(result);
      toast({ title: 'Form checked', description: result.meaning || 'The broker form page was read.', variant: 'success' });
      await load(true);
    } catch (problem) {
      setCheckError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  async function runFormProblem() {
    if (!problemRow) return;
    setBusy(true);
    try {
      const result = await api<FormActionResponse>(`/api/profiles/${profileId}/requests/${problemRow.ref}/form-problem`, {
        method: 'POST',
        body: JSON.stringify({ reason: problemReason }),
      });
      toast({
        title: 'Form problem recorded',
        description: result.meaning || result.answer?.subject || 'The engine updated this request.',
        variant: 'success',
      });
      setProblemRow(null);
      await load(true);
    } catch (problem) {
      toast({ title: 'Could not record the form problem', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function runIdWall() {
    if (!idRow) return;
    setBusy(true);
    try {
      const result = await api<FormActionResponse>(`/api/profiles/${profileId}/requests/${idRow.ref}/id-wall`, { method: 'POST' });
      toast({
        title: 'ID demand declined',
        description: result.meaning || 'The request continues without sending an identity document.',
        variant: 'success',
      });
      setIdRow(null);
      await load(true);
    } catch (problem) {
      toast({ title: 'Could not update this request', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function sendDraft() {
    if (!sendRow) return;
    setBusy(true);
    try {
      const result = await api<{ sent: boolean }>(`/api/profiles/${profileId}/requests/${sendRow.ref}/send`, { method: 'POST' });
      toast({
        title: result.sent ? 'Request sent' : 'Request checked',
        description: result.sent ? 'The message left your mailbox. A sent email is not a removal.' : 'The engine did not report a send.',
        variant: result.sent ? 'success' : 'error',
      });
      setSendRow(null);
      await load(true);
    } catch (problem) {
      toast({ title: 'Could not send this request', description: errorMessage(problem), variant: 'error' });
      await load(true);
    } finally {
      setBusy(false);
    }
  }

  const queued = data?.queued_mail || [];
  const counts = data?.counts || {};
  const statusCount = (keys: string[]) => keys.reduce((sum, key) => sum + (counts[key] || 0), 0);

  return (
    <div>
      <PageHeader
        eyebrow="Tracking"
        title="Requests"
        description="Every request the engine knows about, with its real state. Follow-ups are written when a broker’s deadline passes — review the queue before sending."
        actions={
          <>
            <Button variant="outline" onClick={() => void runChase()} disabled={!profileId || chaseBusy}>
              <Play />
              {chaseBusy ? 'Checking…' : 'Run follow-up check'}
            </Button>
            {queued.length > 0 ? (
              <Button onClick={() => setSendOpen(true)} disabled={busy || !profileId}>
                <Send />
                Send {queued.length} queued
              </Button>
            ) : null}
          </>
        }
      />

      {profiles && profiles.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title="No profile to track yet"
          description="Add a profile and start a campaign. Requests appear here with their real status."
          action={
            <Link href="/profiles" className={buttonVariants({})}>
              Add a profile
            </Link>
          }
        />
      ) : null}

      {profiles && profiles.length > 0 ? (
        <>
          <Card className="mb-4 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Select value={profileId} onChange={(event) => setProfileId(event.target.value)} aria-label="Profile" className="sm:w-64">
                {profiles.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </Select>
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search broker, reference or subject…"
                  className="pl-9"
                  aria-label="Search requests"
                />
              </div>
              <Button variant="ghost" size="sm" onClick={() => void load(true)} disabled={loading}>
                <RefreshCw />
                Refresh
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {FILTERS.map((item) => {
                const count = item.states ? statusCount(item.states) : data?.requests.length || 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFilter(item.key)}
                    className={cn(
                      'rounded-sm border px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.05em] transition-colors',
                      filter === item.key ? 'border-primary bg-primary text-primary-foreground' : 'border-control bg-background text-muted-foreground hover:text-foreground',
                    )}
                    aria-pressed={filter === item.key}
                  >
                    {item.label} <span className="opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

          {data?.to_read && data.to_read.length > 0 ? (
            <div className="mb-4 rounded-xl border border-warning/30 bg-warning/5 p-4 text-xs leading-relaxed">
              <p className="flex items-center gap-2 text-sm font-medium">
                <ShieldQuestion className="size-4 text-warning" />
                Replies set aside for you to read
              </p>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {data.to_read.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {queued.length > 0 ? (
            <Card className="mb-4 border-warning/30">
              <CardContent className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-semibold">
                      <MailPlus className="size-4 text-warning" />
                      Follow-ups waiting to send ({queued.length})
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Written by the engine for brokers that passed their deadline. Review before sending.
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setSendOpen(true)}>
                    Review & send
                  </Button>
                </div>
                <ul className="mt-3 space-y-2">
                  {queued.map((mail) => (
                    <li key={`${mail.ref}-${mail.label}`} className="rounded-lg border border-border bg-background/60 p-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium">{mail.broker_name}</span>
                        <Badge variant="warning">{mail.label.replace(/_/g, ' ')}</Badge>
                        <span className="mono-ref text-muted-foreground">{mail.ref}</span>
                      </div>
                      <p className="mt-1.5 text-[12px] font-medium">{mail.subject}</p>
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">Show message</summary>
                        <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-[12px] leading-relaxed text-muted-foreground">{mail.body}</pre>
                      </details>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {loading && !data ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-28" />
              ))}
            </div>
          ) : null}

          {data && rows.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={data.requests.length === 0 ? 'No requests for this profile yet' : 'No requests match this filter'}
              description={
                data.requests.length === 0
                  ? 'Create a campaign to generate your first removal requests. Nothing is sent until you confirm.'
                  : 'Try another filter or clear the search.'
              }
              action={
                data.requests.length === 0 ? (
                  <Link href={`/campaigns/new?profile=${profileId}`} className={buttonVariants({})}>
                    New campaign
                  </Link>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setFilter('all');
                      setSearch('');
                    }}
                  >
                    Clear filters
                  </Button>
                )
              }
            />
          ) : null}

          {rows.length > 0 ? (
            <ul className="space-y-2">
              {rows.map((row) => (
                <RequestCard
                  key={row.ref}
                  row={row}
                  onReply={openReply}
                  onVerify={(item) => {
                    setVerifyRow(item);
                    setVerifyNote('');
                    setVerifyError('');
                  }}
                  onUnverify={(item) => void unverify(item)}
                  onCheckForm={openCheckForm}
                  onFormProblem={(item) => {
                    setProblemReason('broken');
                    setProblemRow(item);
                  }}
                  onIdWall={(item) => setIdRow(item)}
                  onSendDraft={(item) => setSendRow(item)}
                  busy={busy}
                />
              ))}
            </ul>
          ) : null}
        </>
      ) : null}

      <Dialog
        open={sendOpen}
        onOpenChange={setSendOpen}
        title="Send queued follow-ups?"
        description={`${queued.length} email(s) will be sent from ${profiles?.find((row) => String(row.id) === profileId)?.email_account?.email_address || 'the profile’s assigned mailbox'}.`}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSendOpen(false)} disabled={busy}>
              Not yet
            </Button>
            <Button onClick={() => void sendFollowups()} disabled={busy}>
              <Send />
              {busy ? 'Sending…' : 'Send follow-ups now'}
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
          <p>The engine sends each message shown above and starts the broker’s next clock. Nothing is sent twice.</p>
          <ul className="rounded-lg border border-border bg-background/60 p-3 text-xs">
            {queued.map((mail) => (
              <li key={`${mail.ref}-${mail.label}`} className="flex items-center justify-between gap-2 py-0.5">
                <span className="truncate">{mail.broker_name}</span>
                <span className="shrink-0 text-muted-foreground">{mail.label.replace(/_/g, ' ')}</span>
              </li>
            ))}
          </ul>
        </div>
      </Dialog>

      <Dialog
        open={replyOpen}
        onOpenChange={setReplyOpen}
        title="Paste a broker reply"
        description="Use this when the mailbox sync missed a message. The engine’s classifier reads it and records the answer."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReplyOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void pasteReply()} disabled={busy}>
              {busy ? 'Reading…' : 'Read & record reply'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {replyError ? (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
              {replyError}
            </div>
          ) : null}
          <Field label="Request" htmlFor="reply-ref">
            <Select id="reply-ref" value={replyRef} onChange={(event) => setReplyRef(event.target.value)}>
              <option value="">Choose a request</option>
              {(data?.requests || []).map((row) => (
                <option key={row.ref} value={row.ref}>
                  {row.broker_name} · {row.ref} · {row.display_state}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reply text" htmlFor="reply-text" hint="Paste the whole email, including headers if you have them. Keep your own quoted letter if it is there — the engine removes its own words.">
            <Textarea id="reply-text" rows={12} value={replyText} onChange={(event) => setReplyText(event.target.value)} />
          </Field>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2.5">
            <div>
              <p className="text-[13px] font-medium">Autoresponder / automatic reply</p>
              <p className="text-[11px] text-muted-foreground">Tick if you know it was sent by an automatic responder.</p>
            </div>
            <Switch checked={replyAuto} onChange={setReplyAuto} label="Automatic reply" />
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(verifyRow)}
        onOpenChange={(value) => {
          if (!value) setVerifyRow(null);
        }}
        title={`Verify removal for ${verifyRow?.broker_name || ''}`}
        description="Only mark this verified if you checked the broker’s live listing yourself and your data is gone."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setVerifyRow(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void verifyRemoval()} disabled={busy}>
              <CheckCircle2 />
              {busy ? 'Saving…' : 'Mark independently verified'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {verifyError ? (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
              {verifyError}
            </div>
          ) : null}
          {verifyRow?.status === 'opt_out' ? (
            <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs leading-relaxed text-muted-foreground">
              The broker reported an opt-out. That does not confirm deletion. Only verify if you checked that your record is actually gone.
            </div>
          ) : null}
          <Field label="What you checked" htmlFor="verify-note" hint="Optional. Example: “Searched the live site on 12 Jan; no listing under this name.”">
            <Textarea id="verify-note" rows={3} value={verifyNote} onChange={(event) => setVerifyNote(event.target.value)} maxLength={1000} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(checkRow)}
        onOpenChange={(value) => {
          if (!value) setCheckRow(null);
        }}
        title={`Check form for ${checkRow?.broker_name || ''}`}
        description="The engine reads the broker’s form page and records the fields it requires before you share details."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCheckRow(null)} disabled={busy}>
              Close
            </Button>
            <Button onClick={() => void runCheckForm()} disabled={busy}>
              <Search />
              {busy ? 'Reading…' : 'Check form'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {checkError ? (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
              {checkError}
            </div>
          ) : null}
          <Field label="Form URL" htmlFor="check-url" hint="Optional. Leave empty to use the broker’s privacy/removal page known to the engine.">
            <Input id="check-url" value={checkUrl} onChange={(event) => setCheckUrl(event.target.value)} placeholder="https://broker.example.com/privacy" />
          </Field>
          {checkResult ? (
            <div className="rounded-lg border border-border bg-background/60 p-3 text-xs leading-relaxed">
              <p className="font-medium text-foreground">{checkResult.meaning}</p>
              {(checkResult.needs || []).length > 0 ? (
                <p className="mt-2 text-muted-foreground">Required: {checkResult.needs.join(', ')}</p>
              ) : null}
              {(checkResult.may_need || []).length > 0 ? (
                <p className="mt-1 text-muted-foreground">May ask for: {checkResult.may_need.join(', ')}</p>
              ) : null}
              {checkResult.requirements_verified ? <p className="mt-1 text-muted-foreground">Submission requirements were verified on the page.</p> : null}
            </div>
          ) : null}
        </div>
      </Dialog>

      <Dialog
        open={Boolean(problemRow)}
        onOpenChange={(value) => {
          if (!value) setProblemRow(null);
        }}
        title={`Form problem for ${problemRow?.broker_name || ''}`}
        description="Use the engine’s form-problem flow when the broker’s form is broken, asks for extra details, or you want to resume a held request."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setProblemRow(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void runFormProblem()} disabled={busy}>
              <AlertTriangle />
              {busy ? 'Recording…' : 'Record form problem'}
            </Button>
          </>
        }
      >
        <Field label="What happened?" htmlFor="form-problem-reason">
          <Select id="form-problem-reason" value={problemReason} onChange={(event) => setProblemReason(event.target.value)}>
            <option value="broken">The form or verification link is broken</option>
            <option value="details">They demand extra personal details</option>
            <option value="retry">Resume a form that was on hold</option>
          </Select>
        </Field>
      </Dialog>

      <Dialog
        open={Boolean(idRow)}
        onOpenChange={(value) => {
          if (!value) setIdRow(null);
        }}
        title={`Form demands an ID for ${idRow?.broker_name || ''}`}
        description="Declining to send an identity document does not end the request: the engine continues in writing."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIdRow(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void runIdWall()} disabled={busy}>
              <ShieldAlert />
              {busy ? 'Continuing…' : 'Decline ID and continue'}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          The engine will record that you do not send an identity document and will prepare the next step without one.
        </p>
      </Dialog>

      <Dialog
        open={Boolean(sendRow)}
        onOpenChange={(value) => {
          if (!value) setSendRow(null);
        }}
        title={`Send request to ${sendRow?.broker_name || ''}?`}
        description="This sends the prepared email from the profile’s assigned mailbox."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSendRow(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void sendDraft()} disabled={busy}>
              <Send />
              {busy ? 'Sending…' : 'Send request'}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          A sent email is not a removal. The broker’s response will appear in the inbox and request history.
        </p>
      </Dialog>
    </div>
  );
}
