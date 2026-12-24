'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCheck,
  Inbox,
  Mail,
  MailOpen,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { api, errorMessage, query } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type { Message, Profile } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { Pagination } from '@/components/pagination';
import { ClassificationBadge } from '@/components/status-badge';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface MessageList {
  total: number;
  page: number;
  pages: number;
  page_size: number;
  items: Message[];
}

const CLASSIFICATIONS = [
  'received', 'done', 'no_record', 'suppressed', 'wants_id', 'wants_details', 'use_form', 'click_link',
  'refused', 'bounced', 'moved', 'unclear', 'unconfirmed', 'stranger', 'unreadable', 'partial', 'sent', 'followup_sent',
];

function MessageDetail({ message, onReview, busy }: { message: Message; onReview: () => void; busy: boolean }) {
  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-serif text-2xl font-medium tracking-tight">{message.broker_name || 'Unknown sender'}</h2>
          <ClassificationBadge kind={message.classification} />
          {message.direction === 'outbound' ? <Badge variant="outline">Sent by you</Badge> : null}
          {message.needs_attention && !message.handled_at ? <Badge variant="warning">Needs attention</Badge> : null}
        </div>
        <p className="mt-1.5 text-[15px] font-medium leading-relaxed">{message.subject || '(no subject)'}</p>
        <dl className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
          <div className="flex gap-2">
            <dt>From</dt>
            <dd className="break-all">{message.sender || '—'}</dd>
          </div>
          {message.recipients.length > 0 ? (
            <div className="flex gap-2">
              <dt>To</dt>
              <dd className="break-all">{message.recipients.join(', ')}</dd>
            </div>
          ) : null}
          <div className="flex gap-2">
            <dt>Date</dt>
            <dd>{formatDate(message.received_at, true)}</dd>
          </div>
          <div className="flex gap-2">
            <dt>Source</dt>
            <dd>{message.source}</dd>
          </div>
          {message.request_ref ? (
            <div className="flex gap-2">
              <dt>Request</dt>
              <dd className="mono-ref">{message.request_ref}</dd>
            </div>
          ) : null}
        </dl>
      </div>

      {message.engine_action ? (
        <div className={cn(
          'rounded-xl border p-3.5 text-xs leading-relaxed',
          message.needs_attention && !message.handled_at
            ? 'border-warning/30 bg-warning/5 text-foreground'
            : 'border-border bg-background/60 text-muted-foreground',
        )}>
          <p className="eyebrow mb-1 text-[10px]">What the engine understood</p>
          <p>{message.engine_action}</p>
        </div>
      ) : null}

      <div>
        <p className="eyebrow mb-1.5 text-[10px]">Message</p>
        <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-background/50 p-4 font-sans text-[12.5px] leading-relaxed text-foreground">
          {message.body_text || '(empty message)'}
        </pre>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {message.profile_id ? (
          <Link href={`/requests?profile=${message.profile_id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            Open requests
          </Link>
        ) : null}
        {message.campaign_id ? (
          <Link href={`/campaigns/${message.campaign_id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            Open campaign
          </Link>
        ) : null}
        {!message.handled_at ? (
          <Button variant="ghost" size="sm" onClick={onReview} disabled={busy}>
            <CheckCheck />
            {busy ? 'Saving…' : 'Mark reviewed'}
          </Button>
        ) : (
          <span className="text-[11px] text-muted-foreground">Reviewed {formatDate(message.handled_at, true)}</span>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Message content is shown as plain text only. The engine never clicks a link or sends an ID document on your behalf.
      </p>
    </div>
  );
}

export default function InboxPage() {
  const { toast } = useToast();
  const [profiles, setProfiles] = React.useState<Profile[]>([]);
  const [profileId, setProfileId] = React.useState('');
  const [q, setQ] = React.useState('');
  const [debouncedQ, setDebouncedQ] = React.useState('');
  const [classification, setClassification] = React.useState('');
  const [direction, setDirection] = React.useState('');
  const [attention, setAttention] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<MessageList | null>(null);
  const [selected, setSelected] = React.useState<Message | null>(null);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    api<Profile[]>('/api/profiles')
      .then((rows) => setProfiles(rows))
      .catch(() => setProfiles([]));
    const params = new URLSearchParams(window.location.search);
    if (params.get('attention') === '1') setAttention(true);
    const messageId = params.get('message');
    if (messageId) {
      api<Message>('/api/inbox/messages/' + encodeURIComponent(messageId))
        .then((row) => {
          setSelected(row);
          if (window.matchMedia('(max-width: 1023px)').matches) setMobileOpen(true);
        })
        .catch(() => undefined);
    }
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  React.useEffect(() => {
    setPage(1);
  }, [debouncedQ, classification, direction, attention, profileId]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api<MessageList>(
        '/api/inbox/messages' +
          query({
            q: debouncedQ,
            classification,
            direction,
            attention: attention ? true : undefined,
            profile_id: profileId || undefined,
            page,
            page_size: 30,
          }),
      );
      setData(result);
      setSelected((current) => {
        if (!current) return current;
        return result.items.find((row) => row.id === current.id) || current;
      });
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, classification, direction, attention, profileId, page]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function review(message: Message) {
    setBusy(true);
    try {
      const updated = await api<Message>(`/api/inbox/messages/${message.id}/review`, { method: 'POST' });
      setSelected(updated);
      toast({ title: 'Reply marked as reviewed', variant: 'success' });
      await load();
    } catch (problem) {
      toast({ title: 'Could not mark reviewed', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function selectMessage(message: Message) {
    setSelected(message);
    if (window.matchMedia('(max-width: 1023px)').matches) setMobileOpen(true);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Responses"
        title="Inbox"
        description="Relevant broker replies, classified by the original engine. Open a conversation to read the meaning and the original text. Mail that needs a judgement call waits here."
        actions={
          <Link href="/email" className={buttonVariants({ variant: 'outline' })}>
            <Mail />
            Sync a mailbox
          </Link>
        }
      />

      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search replies…" className="pl-9" aria-label="Search replies" />
          </div>
          <Select value={profileId} onChange={(event) => setProfileId(event.target.value)} aria-label="Profile">
            <option value="">All profiles</option>
            {profiles.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </Select>
          <Select value={classification} onChange={(event) => setClassification(event.target.value)} aria-label="Classification">
            <option value="">Any classification</option>
            {CLASSIFICATIONS.map((item) => (
              <option key={item} value={item}>
                {item.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
          <Select value={direction} onChange={(event) => setDirection(event.target.value)} aria-label="Direction">
            <option value="">Received & sent</option>
            <option value="inbound">Received only</option>
            <option value="outbound">Sent only</option>
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-control bg-background px-3 py-1 font-mono text-[10px] uppercase tracking-[0.05em] text-muted-foreground">
            <input
              type="checkbox"
              checked={attention}
              onChange={(event) => setAttention(event.target.checked)}
              className="size-3.5 accent-[hsl(var(--primary))]"
            />
            Needs attention only
          </label>
          <span className="ml-auto text-[11px] text-muted-foreground">{data ? `${data.total.toLocaleString()} message(s)` : 'Loading…'}</span>
        </div>
      </Card>

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      <div className="grid gap-4 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          {loading && !data ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-[86px]" />
              ))}
            </div>
          ) : null}

          {data && data.items.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No replies here yet"
              description="Sync a connected mailbox from the Email accounts page. Only mail about your requests is read and classified."
              action={
                <Link href="/email" className={buttonVariants({})}>
                  Go to Email accounts
                </Link>
              }
            />
          ) : null}

          {data && data.items.length > 0 ? (
            <>
              <ul className={cn('space-y-1.5 transition-opacity', loading && 'opacity-60')}>
                {data.items.map((message) => (
                  <li key={message.id}>
                    <button
                      type="button"
                      onClick={() => selectMessage(message)}
                      className={cn(
                        'surface w-full p-3.5 text-left transition-colors hover:border-primary/30',
                        selected?.id === message.id ? 'border-primary/40 bg-primary/5' : '',
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[13.5px] font-semibold">{message.broker_name || message.sender || 'Unknown sender'}</p>
                            <ClassificationBadge kind={message.classification} />
                            {message.direction === 'outbound' ? <Badge variant="outline">Sent</Badge> : null}
                            {message.needs_attention && !message.handled_at ? (
                              <ShieldAlert className="size-3.5 text-warning" aria-label="Needs attention" />
                            ) : null}
                          </div>
                          <p className="mt-0.5 truncate text-xs font-medium text-foreground/80">{message.subject || '(no subject)'}</p>
                          <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">{message.engine_action || message.body_text}</p>
                        </div>
                        <span className="shrink-0 text-[10.5px] text-muted-foreground">{formatDate(message.received_at)}</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
              <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} label="messages" />
            </>
          ) : null}
        </div>

        <div className="hidden lg:block">
          <div className="surface sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto p-5">
            {selected ? (
              <>
                <button type="button" onClick={() => setSelected(null)} className="mb-3 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                  <ArrowLeft className="size-3" />
                  Close
                </button>
                <MessageDetail message={selected} onReview={() => void review(selected)} busy={busy} />
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                <MailOpen className="mb-3 size-6 opacity-50" />
                <p className="text-sm">Select a message to read it</p>
                <p className="mt-1 max-w-xs text-xs leading-relaxed">Replies are linked to the request, profile and campaign they belong to.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <Dialog
        open={Boolean(selected) && mobileOpen}
        onOpenChange={(value) => {
          if (!value) setMobileOpen(false);
        }}
        title={selected?.broker_name || 'Message'}
        size="lg"
      >
        {selected ? <MessageDetail message={selected} onReview={() => void review(selected)} busy={busy} /> : null}
      </Dialog>
    </div>
  );
}
