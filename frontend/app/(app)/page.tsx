'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, Send } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatRelative } from '@/lib/utils';
import type { Dashboard } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { ErrorState, EmptyState } from '@/components/empty-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ClassificationBadge, StatusBadge } from '@/components/status-badge';
import { cn } from '@/lib/utils';

function Metric({
  label,
  value,
  hint,
  href,
  size = 'secondary',
  tone = 'default',
}: {
  label: string;
  value: number | string;
  hint?: React.ReactNode;
  href?: string;
  size?: 'primary' | 'secondary';
  tone?: 'default' | 'attention' | 'success';
}) {
  const inner = (
    <>
      <p className="text-[12px] leading-4 text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-2 font-medium leading-none tabular-nums',
          size === 'primary' ? 'text-[40px] tracking-[-0.02em]' : 'text-[22px]',
          tone === 'attention' ? 'text-destructive' : tone === 'success' ? 'text-success' : 'text-foreground',
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-2 max-w-[36ch] text-[12px] leading-4 text-muted-foreground">{hint}</p> : null}
    </>
  );
  return href ? (
    <Link href={href} className="group -m-2 block rounded-lg p-2 transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
      {inner}
    </Link>
  ) : (
    <div className="-m-2 p-2">{inner}</div>
  );
}

const STAGES: { key: string; label: string; note: string }[] = [
  { key: 'generated', label: 'Requests generated', note: 'In your history: draft or sent' },
  { key: 'sent', label: 'Requests sent', note: 'Left your mailbox' },
  { key: 'responded', label: 'Response received', note: 'Broker answered' },
  { key: 'accepted', label: 'Removal accepted', note: 'Broker claims removed' },
  { key: 'verified', label: 'Actually confirmed', note: 'You checked the listing' },
];

const PAGE_TITLE = 'Requests, replies and unconfirmed removals';

export default function DashboardPage() {
  const [data, setData] = React.useState<Dashboard | null>(null);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<Dashboard>('/api/dashboard'));
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div>
        <PageHeader eyebrow="Overview" title={PAGE_TITLE} />
        <div className="grid gap-6 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <Skeleton className="mt-8 h-72" />
      </div>
    );
  }
  if (error && !data) {
    return (
      <div>
        <PageHeader eyebrow="Overview" title={PAGE_TITLE} />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }
  if (!data) return null;

  const t = data.totals;
  const pipeline = data.pipeline;
  const stageCounts = [
    pipeline.total || 0,
    t.requests_sent,
    pipeline.responded || 0,
    t.confirmed_removals,
    t.independently_verified,
  ];
  const maxStage = Math.max(...stageCounts, 1);

  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title={PAGE_TITLE}
        description="Counts come from real request states. A sent letter stays “waiting” until the broker answers — and an answer is still just the broker’s claim until you check."
        actions={
          <>
            <Link href="/settings" className={buttonVariants({ variant: 'outline' })}>
              Automation
            </Link>
            <Link href="/campaigns/new" className={buttonVariants({})}>
              New campaign
              <ArrowRight />
            </Link>
          </>
        }
      />

      {!data.has_profiles ? (
        <Card className="mb-8">
          <CardContent className="grid gap-8 p-5 md:grid-cols-[1.1fr_1fr] md:p-6">
            <div>
              <p className="eyebrow mb-2">Start here</p>
              <h2 className="text-[18px] font-medium leading-6">Your first removal request, in three steps</h2>
              <p className="mt-2 text-[13px] leading-5 text-muted-foreground">
                The original engine needs a name, a location and a mailbox. Set those up once, then generate and review requests for any broker on the list.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <Link href="/profiles" className={buttonVariants({ size: 'sm' })}>
                  Add a profile
                </Link>
                <Link href="/email" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  Connect email
                </Link>
              </div>
            </div>
            <ol className="space-y-4">
              {[
                { title: 'Create a profile', text: 'Your name, jurisdiction and the email addresses brokers may know. Stored only on this server.' },
                { title: 'Connect your mailbox', text: 'Gmail, Microsoft Outlook or IMAP/SMTP. Tokens are encrypted at rest.' },
                { title: 'Pick brokers and review', text: 'We generate the engine’s real letter. You edit if needed, then send.' },
              ].map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-background font-mono text-[11px] tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium leading-5">{step.title}</p>
                    <p className="mt-0.5 text-[12px] leading-4 text-muted-foreground">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      ) : null}

      <section aria-label="Key figures">
        <div className="grid gap-x-8 gap-y-6 border-y border-border py-6 sm:grid-cols-3">
          <Metric
            label="Requests sent"
            value={t.requests_sent.toLocaleString()}
            hint={`${t.requests_generated.toLocaleString()} generated but not sent yet.`}
            href="/requests"
            size="primary"
          />
          <Metric
            label="Requests pending"
            value={t.requests_pending.toLocaleString()}
            hint="Sent and waiting, answered, or needing follow-up. Not closed."
            href="/requests"
            size="primary"
          />
          <Metric
            label="Broker-confirmed removals"
            value={t.confirmed_removals.toLocaleString()}
            hint={`The broker said deleted or no record. ${t.independently_verified} independently verified by you.`}
            href="/requests"
            size="primary"
            tone="success"
          />
        </div>
        <div className="grid gap-x-8 gap-y-5 border-b border-border py-5 sm:grid-cols-3">
          <Metric
            label="Brokers identified"
            value={t.brokers_identified.toLocaleString()}
            hint="Verified registry and reviewed entries available for your profiles."
            href="/brokers"
          />
          <Metric
            label="Failed deliveries"
            value={t.failed_requests.toLocaleString()}
            hint="Addresses that bounced. Nothing reached them."
            href="/requests"
            tone={t.failed_requests ? 'attention' : 'default'}
          />
          <Metric
            label="Responses needing attention"
            value={t.responses_requiring_attention.toLocaleString()}
            hint={`${t.refused_requests} refusal(s) and ${t.queued_followups} queued follow-up(s).`}
            href="/inbox?attention=1"
            tone={t.responses_requiring_attention ? 'attention' : 'default'}
          />
        </div>
      </section>

      <Card className="mt-8">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <div>
              <CardTitle>The removal pipeline</CardTitle>
              <p className="mt-1 text-[13px] leading-5 text-muted-foreground">These stages are different on purpose. Sending is not deleting.</p>
            </div>
            <span className="text-[12px] leading-4 text-muted-foreground">Broker claims are not verification</span>
          </div>
        </CardHeader>
        <CardContent>
          <ol className="space-y-4">
            {STAGES.map((stage, index) => {
              const count = stageCounts[index];
              const width = count > 0 ? Math.max(3, Math.round((count / maxStage) * 100)) : 0;
              return (
                <li key={stage.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[190px_minmax(0,1fr)_56px]">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium leading-5">{stage.label}</p>
                    <p className="text-[12px] leading-4 text-muted-foreground">{stage.note}</p>
                  </div>
                  <div className="order-3 col-span-2 h-2 overflow-hidden rounded-sm bg-muted sm:order-none sm:col-span-1" aria-hidden="true">
                    <div
                      className={cn('h-full rounded-sm', index === STAGES.length - 1 ? 'bg-accent' : 'bg-foreground/25')}
                      style={{ width: `${width}%` }}
                    />
                  </div>
                  <span className="justify-self-end font-mono text-[14px] leading-5 tabular-nums text-foreground">{count}</span>
                </li>
              );
            })}
          </ol>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1 border-t border-border pt-4 text-[12px] leading-4 text-muted-foreground">
            <span>{pipeline.opt_out ? `${pipeline.opt_out} opted out (deletion unconfirmed)` : 'No unconfirmed opt-outs'}</span>
            <span>{pipeline.form_ready ? `${pipeline.form_ready} form sheet(s) waiting for you` : 'No form sheets waiting'}</span>
            <span>{pipeline.failed ? `${pipeline.failed} bounced` : 'No bounces'}</span>
          </div>
        </CardContent>
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.55fr_1fr]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle>Needs your attention</CardTitle>
              <Link href="/inbox?attention=1" className="link text-[12px]">
                Open inbox
              </Link>
            </CardHeader>
            <CardContent>
              {data.attention_items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-[13px] leading-5 text-muted-foreground">
                  Nothing needs review right now. Replies that need a decision will appear here.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.attention_items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-[14px] font-medium">{item.broker_name || 'Unknown sender'}</p>
                          <ClassificationBadge kind={item.classification} />
                        </div>
                        <p className="mt-1 line-clamp-2 text-[12px] leading-4 text-muted-foreground">{item.engine_action || item.subject}</p>
                      </div>
                      <Link href={`/inbox?message=${item.id}`} className="link shrink-0 text-[12px]">
                        Read
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle>Recent requests</CardTitle>
              <Link href="/requests" className="link text-[12px]">
                All requests
              </Link>
            </CardHeader>
            <CardContent>
              {data.recent_requests.length === 0 ? (
                <EmptyState
                  icon={Send}
                  title="No requests yet"
                  description="Create a campaign to generate your first removal letters. Nothing is sent until you confirm."
                  className="border-0 bg-transparent py-8"
                  action={
                    <Link href="/campaigns/new" className={buttonVariants({ size: 'sm' })}>
                      Start a campaign
                    </Link>
                  }
                />
              ) : (
                <ul className="divide-y divide-border">
                  {data.recent_requests.map((row) => (
                    <li key={`${row.profile_id}-${row.ref}`} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-medium">{row.broker_name}</p>
                        <p className="mt-0.5 text-[12px] leading-4 text-muted-foreground">
                          {row.profile_name} · <span className="mono-ref">{row.ref}</span>
                          {row.sent_at ? ` · sent ${formatDate(row.sent_at)}` : ''}
                        </p>
                      </div>
                      <StatusBadge status={row.status} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Upcoming follow-ups</CardTitle>
            </CardHeader>
            <CardContent>
              {data.upcoming_followups.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-[13px] leading-5 text-muted-foreground">
                  No reminders are scheduled. Brokers that stay quiet will get one when their deadline passes.
                </p>
              ) : (
                <ul className="space-y-3">
                  {data.upcoming_followups.map((row) => (
                    <li key={`${row.profile_id}-${row.ref}`} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-medium">{row.broker_name}</p>
                        <p className="mt-0.5 text-[12px] leading-4 text-muted-foreground">
                          {row.profile_name} · <span className="mono-ref">{row.ref}</span>
                        </p>
                      </div>
                      <span className={cn('shrink-0 text-right text-[12px] font-medium tabular-nums', row.overdue ? 'text-destructive' : 'text-muted-foreground')}>
                        {row.overdue ? 'Overdue · ' : 'Due '}
                        {formatDate(row.due_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle>Recent activity</CardTitle>
              <Link href="/activity" className="link text-[12px]">
                Full history
              </Link>
            </CardHeader>
            <CardContent>
              {data.recent_activity.length === 0 ? (
                <p className="py-4 text-[13px] leading-5 text-muted-foreground">Activity will appear as you create profiles and send requests.</p>
              ) : (
                <ul className="space-y-3">
                  {data.recent_activity.map((entry) => (
                    <li key={entry.id} className="border-l border-border pl-3">
                      <p className="text-[12px] leading-5 text-foreground">{entry.summary}</p>
                      <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground" title={formatDate(entry.created_at, true)}>
                        {formatRelative(entry.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {data.has_profiles && !data.has_email_accounts ? (
            <div className="rounded-xl border border-warning/25 bg-warning/5 p-4 text-[12px] leading-5 text-foreground">
              <p className="font-medium">No mailbox connected yet</p>
              <p className="mt-1 text-muted-foreground">Connect Gmail, Outlook or IMAP/SMTP to send requests and read replies.</p>
              <Link href="/email" className="link mt-2 inline-block text-[12px]">
                Connect an email account
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
