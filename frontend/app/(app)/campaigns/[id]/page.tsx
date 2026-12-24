'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FilePenLine,
  FileText,
  Mail,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError, api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type { Campaign, CampaignItem } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { CampaignBadge, StatusBadge } from '@/components/status-badge';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface SkippedRow {
  broker_key: string;
  broker_name: string;
  reason: string;
}

function ItemCard({
  item,
  onEdit,
  onRemove,
  onMarkSubmitted,
  busy,
}: {
  item: CampaignItem;
  onEdit: (item: CampaignItem) => void;
  onRemove: (item: CampaignItem) => void;
  onMarkSubmitted: (item: CampaignItem) => void;
  busy: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <li className="surface overflow-hidden">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
        <button type="button" onClick={() => setOpen((value) => !value)} className="min-w-0 flex-1 text-left" aria-expanded={open}>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-serif text-[23px] font-medium leading-none tracking-[-0.01em]">{item.broker_name}</p>
            <StatusBadge status={item.state} />
            <Badge variant="outline" className="text-[10px]">
              {item.channel === 'form' ? 'Form sheet' : 'Email'}
            </Badge>
            {item.verified ? (
              <Badge variant="success" className="text-[10px]">
                <CheckCircle2 className="size-3" />
                Verified
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span className="mono-ref">{item.request_ref || 'No reference'}</span>
            {item.broker_email ? <span>{item.broker_email}</span> : null}
            {item.sent_at ? <span>sent {formatDate(item.sent_at, true)}</span> : null}
            {item.due_at ? <span>follow-up due {formatDate(item.due_at)}</span> : null}
            {item.pending_followups.length > 0 ? <span className="text-warning">{item.pending_followups.join(', ')} waiting to send</span> : null}
          </p>
          <p className="mt-1.5 line-clamp-1 text-xs text-muted-foreground">{item.display_state || item.subject}</p>
        </button>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {item.can_edit ? (
            <Button variant="outline" size="sm" onClick={() => onEdit(item)}>
              <Pencil />
              Edit
            </Button>
          ) : null}
          {item.can_mark_submitted ? (
            <Button variant="outline" size="sm" onClick={() => onMarkSubmitted(item)} disabled={busy}>
              <CheckCircle2 />
              Mark submitted
            </Button>
          ) : null}
          {item.can_edit || item.state === 'cancelled' ? (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onRemove(item)}
              disabled={busy}
              aria-label={`Remove ${item.broker_name} from campaign`}
              className="text-muted-foreground hover:text-destructive"
            >
              <X />
            </Button>
          ) : null}
        </div>
      </div>
      {open ? (
        <div className="border-t border-border bg-background/40 px-4 py-4">
          {item.channel === 'form' ? (
            <div className="mb-4 flex flex-wrap items-start gap-3 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs leading-relaxed">
              <FileText className="mt-0.5 size-4 shrink-0 text-warning" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">This broker only accepts its own form.</p>
                <p className="mt-0.5 text-muted-foreground">
                  Open the broker’s page, paste the text below, complete any CAPTCHA yourself, and submit it. Then mark the form submitted so the follow-up clock starts.
                </p>
                {item.broker_rights_url ? (
                  <a href={item.broker_rights_url} target="_blank" rel="noreferrer noopener" className="link mt-1 inline-flex items-center gap-1 break-all">
                    {item.broker_rights_url}
                    <ExternalLink className="size-3 shrink-0" />
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}
          <div className="mb-3">
            <p className="eyebrow text-[10px]">Subject</p>
            <p className="mt-1 text-[13px] font-medium leading-relaxed">{item.subject || '—'}</p>
          </div>
          <div>
            <p className="eyebrow text-[10px]">Request text</p>
            <pre className="mt-1.5 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-card p-3.5 font-sans text-[12.5px] leading-relaxed text-foreground">
              {item.body}
            </pre>
          </div>
          {item.log.length > 0 ? (
            <div className="mt-4">
              <p className="eyebrow text-[10px]">History</p>
              <ul className="mt-1.5 space-y-1 text-[11.5px] leading-relaxed text-muted-foreground">
                {item.log.map((line, index) => (
                  <li key={index} className="font-mono text-[11px]">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const [campaign, setCampaign] = React.useState<Campaign | null>(null);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [skipped, setSkipped] = React.useState<SkippedRow[]>([]);
  const [sendOpen, setSendOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CampaignItem | null>(null);
  const [editSubject, setEditSubject] = React.useState('');
  const [editBody, setEditBody] = React.useState('');
  const [editError, setEditError] = React.useState('');
  const loadedId = React.useRef<number | null>(null);

  const load = React.useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      setError('');
      try {
        const data = await api<Campaign>(`/api/campaigns/${params.id}`);
        setCampaign(data);
        loadedId.current = data.id;
      } catch (problem) {
        setError(errorMessage(problem));
      } finally {
        setLoading(false);
      }
    },
    [params.id],
  );

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    if (!campaign || !loadedId.current) return;
    try {
      const raw = sessionStorage.getItem('pm-skipped-' + loadedId.current);
      if (raw) {
        const parsed = JSON.parse(raw) as SkippedRow[];
        if (Array.isArray(parsed)) setSkipped(parsed);
        sessionStorage.removeItem('pm-skipped-' + loadedId.current);
      }
    } catch {
      // Ignore storage failures.
    }
  }, [campaign]);

  React.useEffect(() => {
    if (!campaign || campaign.status !== 'active') return;
    const timer = window.setInterval(() => void load(true), 30000);
    return () => window.clearInterval(timer);
  }, [campaign, load]);

  if (loading && !campaign) {
    return (
      <div>
        <Skeleton className="mb-4 h-4 w-24" />
        <Skeleton className="mb-6 h-20 w-full max-w-xl" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (error && !campaign) {
    return (
      <div>
        <Link href="/campaigns" className="mb-6 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" />
          All campaigns
        </Link>
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }
  if (!campaign) return null;

  const sendable = campaign.items.filter((item) => item.can_send);
  const unsent = campaign.items.filter((item) => item.can_edit || item.state === 'cancelled' || item.state === 'form_ready');
  const sentCount = campaign.items.filter((item) => item.sent_at).length;
  const acceptedCount = campaign.items.filter((item) => item.state === 'accepted' || item.state === 'confirmed').length;
  const verifiedCount = campaign.items.filter((item) => item.verified).length;

  async function sendCampaign() {
    setBusy(true);
    setError('');
    try {
      const updated = await api<Campaign>(`/api/campaigns/${campaign!.id}/send`, {
        method: 'POST',
        body: JSON.stringify({ item_ids: sendable.map((item) => item.id) }),
      });
      setCampaign(updated);
      setSendOpen(false);
      toast({ title: 'Send attempted', description: 'Check each request status below. A sent email is not a removal.', variant: 'success' });
    } catch (problem) {
      setSendOpen(false);
      setError(errorMessage(problem));
      await load(true);
      toast({ title: 'Sending stopped', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function cancelCampaign() {
    setBusy(true);
    try {
      const updated = await api<Campaign>(`/api/campaigns/${campaign!.id}/cancel`, { method: 'POST' });
      setCampaign(updated);
      setCancelOpen(false);
      toast({ title: 'Campaign cancelled', description: 'Unsent drafts were removed from the engine queue.' });
    } catch (problem) {
      toast({ title: 'Could not cancel', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function deleteCampaign() {
    setBusy(true);
    try {
      await api(`/api/campaigns/${campaign!.id}`, { method: 'DELETE' });
      toast({ title: 'Campaign deleted', variant: 'success' });
      router.push('/campaigns');
    } catch (problem) {
      toast({ title: 'Could not delete', description: errorMessage(problem), variant: 'error' });
      setDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(item: CampaignItem) {
    setBusy(true);
    try {
      const updated = await api<Campaign>(`/api/campaigns/${campaign!.id}/items/${item.id}`, { method: 'DELETE' });
      setCampaign(updated);
      toast({ title: 'Draft removed', description: `${item.broker_name} was removed from this campaign.` });
    } catch (problem) {
      toast({ title: 'Could not remove request', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function markSubmitted(item: CampaignItem) {
    setBusy(true);
    try {
      const updated = await api<Campaign>(`/api/campaigns/${campaign!.id}/forms-submitted`, {
        method: 'POST',
        body: JSON.stringify({ item_ids: [item.id] }),
      });
      setCampaign(updated);
      toast({ title: 'Form submission recorded', description: 'The engine starts the response clock for this request.', variant: 'success' });
    } catch (problem) {
      toast({ title: 'Could not record form', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function openEdit(item: CampaignItem) {
    setEditing(item);
    setEditSubject(item.subject);
    setEditBody(item.body);
    setEditError('');
  }

  async function saveEdit() {
    if (!editing) return;
    setEditError('');
    setBusy(true);
    try {
      const updated = await api<Campaign>(`/api/campaigns/${campaign!.id}/items/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ subject: editSubject, body: editBody }),
      });
      setCampaign(updated);
      setEditing(null);
      toast({ title: 'Request updated', description: 'The edited text will be sent exactly as shown.', variant: 'success' });
    } catch (problem) {
      if (problem instanceof ApiError) setEditError(problem.message);
      else setEditError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <Link href="/campaigns" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" />
          All campaigns
        </Link>
        <Button variant="ghost" size="sm" onClick={() => void load(true)}>
          <RefreshCw />
          Refresh
        </Button>
      </div>

      <PageHeader
        eyebrow="Campaign"
        title={campaign.name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{campaign.profile_name}</span>
            <span>·</span>
            <span>{campaign.email_address || 'No mailbox'}</span>
            <span>·</span>
            <span>created {formatDate(campaign.created_at)}</span>
            <CampaignBadge status={campaign.status} />
          </span>
        }
        actions={
          <>
            {campaign.status === 'draft' && sendable.length > 0 ? (
              <Button variant="outline" onClick={() => setCancelOpen(true)}>
                Cancel draft
              </Button>
            ) : null}
            {campaign.status === 'draft' || campaign.status === 'active' ? (
              <Button onClick={() => setSendOpen(true)} disabled={busy || sendable.length === 0}>
                <Send />
                Send {sendable.length > 0 ? `${sendable.length} request${sendable.length === 1 ? '' : 's'}` : ''}
              </Button>
            ) : null}
          </>
        }
      />

      {error ? (
        <div className="mb-4">
          <ErrorState message={error} onRetry={() => void load(true)} />
        </div>
      ) : null}

      {skipped.length > 0 ? (
        <div className="mb-4 rounded-xl border border-warning/30 bg-warning/5 p-4 text-xs leading-relaxed">
          <p className="flex items-center gap-2 text-sm font-medium">
            <AlertTriangle className="size-4 text-warning" />
            {skipped.length} selected broker(s) were skipped
          </p>
          <ul className="mt-2 space-y-1 pl-6 text-muted-foreground">
            {skipped.map((row) => (
              <li key={row.broker_key} className="list-disc">
                <span className="font-medium text-foreground">{row.broker_name}</span> — {row.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Requests in campaign', value: campaign.items.length },
          { label: 'Sent', value: sentCount },
          { label: 'Broker says removed', value: acceptedCount },
          { label: 'Independently verified', value: verifiedCount },
        ].map((stat) => (
          <div key={stat.label} className="surface p-4">
            <p className="text-[11px] text-muted-foreground">{stat.label}</p>
            <p className="mt-1.5 font-serif text-[28px] font-medium leading-none">{stat.value}</p>
          </div>
        ))}
      </div>

      {campaign.status === 'active' ? (
        <div className="mb-4 rounded-xl border border-border bg-card/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          Requests that were accepted would appear here only after the broker says so. If a listing is still live, open the broker’s page and check before marking
          anything verified. You can paste a reply from the{' '}
          <Link href="/requests" className="link">
            Requests
          </Link>{' '}
          page if the mailbox sync misses one.
        </div>
      ) : null}

      {campaign.items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="This campaign has no requests"
          description="The draft may have been cleared. Create a new campaign to generate fresh requests."
          action={
            <Link href="/campaigns/new" className={buttonVariants({})}>
              New campaign
            </Link>
          }
        />
      ) : (
        <ul className="space-y-2">
          {campaign.items.map((item) => (
            <ItemCard
              key={item.id}
              item={item}
              onEdit={openEdit}
              onRemove={(row) => void removeItem(row)}
              onMarkSubmitted={(row) => void markSubmitted(row)}
              busy={busy}
            />
          ))}
        </ul>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Drafts can be edited or removed before sending. Sent requests remain in your history.
        </p>
        {!sentCount && campaign.items.length === 0 ? (
          <Button variant="destructive-outline" size="sm" onClick={() => setDeleteOpen(true)}>
            <Trash2 />
            Delete empty campaign
          </Button>
        ) : null}
      </div>

      <Dialog
        open={sendOpen}
        onOpenChange={setSendOpen}
        title="Send these requests?"
        description={`${sendable.length} email request(s) will go out from ${campaign.email_address}. This cannot be undone.`}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSendOpen(false)} disabled={busy}>
              Not yet
            </Button>
            <Button onClick={() => void sendCampaign()} disabled={busy}>
              <Send />
              {busy ? 'Sending…' : 'Send requests now'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>
            The engine sends the exact text shown in each request, from <span className="font-medium text-foreground">{campaign.email_address}</span>, and records
            each one the moment the mail server accepts it.
          </p>
          <div className="rounded-lg border border-border bg-background/60 p-3 text-xs">
            <ul className="space-y-1.5">
              {sendable.slice(0, 8).map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">{item.broker_name}</span>
                  <span className="mono-ref shrink-0 text-muted-foreground">{item.request_ref}</span>
                </li>
              ))}
            </ul>
            {sendable.length > 8 ? <p className="mt-2 text-muted-foreground">…and {sendable.length - 8} more.</p> : null}
          </div>
          <p className="text-xs">
            A successful send only means the email left your mailbox. The dashboard will keep these requests as “awaiting reply” until the broker answers.
          </p>
        </div>
      </Dialog>

      <Dialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this draft campaign?"
        description="All unsent drafts in this campaign will be removed from the engine queue. Nothing has been sent."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelOpen(false)} disabled={busy}>
              Keep campaign
            </Button>
            <Button variant="destructive" onClick={() => void cancelCampaign()} disabled={busy}>
              {busy ? 'Cancelling…' : 'Cancel campaign'}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          The campaign and its request previews stay in your history as cancelled. You can create a new campaign for the same brokers later.
        </p>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this empty campaign?"
        description="This removes the campaign record. No sent requests are involved."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)} disabled={busy}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={() => void deleteCampaign()} disabled={busy}>
              {busy ? 'Deleting…' : 'Delete campaign'}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">This cannot be undone.</p>
      </Dialog>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(value) => {
          if (!value) setEditing(null);
        }}
        title={`Edit request for ${editing?.broker_name || ''}`}
        description="Edit the subject and letter before sending. The engine will send this exact text."
        size="xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void saveEdit()} disabled={busy || !editBody.trim()}>
              <FilePenLine />
              {busy ? 'Saving…' : 'Save changes'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {editError ? (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
              {editError}
            </div>
          ) : null}
          <Field label="Subject" htmlFor="edit-subject">
            <Input id="edit-subject" value={editSubject} onChange={(event) => setEditSubject(event.target.value)} maxLength={500} />
          </Field>
          <Field label="Request text" htmlFor="edit-body" hint="Keep the reference and the details the broker needs to find you. Do not add an ID document.">
            <Textarea id="edit-body" rows={16} value={editBody} onChange={(event) => setEditBody(event.target.value)} className="font-sans text-[13px] leading-relaxed" />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
