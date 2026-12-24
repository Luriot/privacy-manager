'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BellDot,
  Building2,
  CheckCircle2,
  Clock3,
  Inbox,
  Send,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatRelative } from '@/lib/utils';
import type { Dashboard } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { ErrorState, EmptyState } from '@/components/empty-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ClassificationBadge, StatusBadge } from '@/components/status-badge';
import { cn } from '@/lib/utils';

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  href,
  tone = 'default',
}: {
  label: string;
  value: number | string;
  hint?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  href?: string;
  tone?: 'default' | 'attention' | 'success';
}) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[9.5px] font-medium uppercase leading-relaxed tracking-[0.13em] text-muted-foreground">{label}</p>
        <Icon
          className={cn(
            'size-4 shrink-0',
            tone === 'attention' ? 'text-destructive' : tone === 'success' ? 'text-success' : 'text-accent',
          )}
        />
      </div>
      <p className="mt-4 font-serif text-[54px] font-medium leading-[0.82] tracking-[-0.04em]">{value}</p>
      {hint ? <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">{hint}</p> : null}
    </>
  );
  return href ? (
    <Link href={href} className="surface group block p-4 transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:bg-secondary/25 sm:p-5">
      {inner}
    </Link>
  ) : (
    <div className="surface p-4 sm:p-5">{inner}</div>
  );
}

const STAGES: { key: string; label: string; note: string }[] = [
  { key: 'generated', label: 'Requests generated', note: 'In your history: draft or sent' },
  { key: 'sent', label: 'Requests sent', note: 'Left your mailbox' },
  { key: 'responded', label: 'Response received', note: 'Broker answered' },
  { key: 'accepted', label: 'Removal accepted', note: 'Broker claims removed' },
  { key: 'verified', label: 'Actually confirmed', note: 'You checked the listing' },
];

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
        <PageHeader eyebrow="Overview" title="Your removal work, in one place." />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-[150px]" />
          ))}
        </div>
        <Skeleton className="mt-4 h-40" />
      </div>
    );
  }
  if (error && !data) {
    return (
      <div>
        <PageHeader eyebrow="Overview" title="Your removal work, in one place." />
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

  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title="Your removal work, in one place."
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
        <Card className="mb-6 overflow-hidden border-accent/40 bg-card">
          <CardContent className="grid gap-6 p-6 md:grid-cols-[1.1fr_1fr] md:p-7">
            <div>
              <p className="eyebrow mb-2">Start here</p>
              <h2 className="font-serif text-[28px] font-medium leading-tight tracking-tight">Three steps to your first removal request.</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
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
                { icon: UserRound, title: 'Create a profile', text: 'Your name, jurisdiction and the email addresses brokers may know. Stored only on this server.' },
                { icon: Inbox, title: 'Connect your mailbox', text: 'Gmail, Microsoft Outlook or IMAP/SMTP. Tokens are encrypted at rest.' },
                { icon: Sparkles, title: 'Pick brokers and review', text: 'We generate the engine’s real letter. You edit if needed, then send.' },
              ].map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-sm border border-foreground/25 bg-background font-mono text-[10px] font-semibold">
                    {index + 1}
                  </span>
                  <div>
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <step.icon className="size-3.5 text-muted-foreground" />
                      {step.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Brokers identified"
          value={t.brokers_identified.toLocaleString()}
          hint="Verified registry and reviewed entries available for your profiles."
          icon={Building2}
          href="/brokers"
        />
        <StatCard
          label="Requests sent"
          value={t.requests_sent.toLocaleString()}
          hint={`${t.requests_generated.toLocaleString()} generated but not sent yet.`}
          icon={Send}
          href="/requests"
        />
        <StatCard
          label="Requests pending"
          value={t.requests_pending.toLocaleString()}
          hint="Sent and waiting, answered, or needing follow-up. Not closed."
          icon={Clock3}
          href="/requests"
        />
        <StatCard
          label="Broker-confirmed removals"
          value={t.confirmed_removals.toLocaleString()}
          hint={`The broker said deleted or no record. ${t.independently_verified} independently verified by you.`}
          icon={CheckCircle2}
          tone="success"
          href="/requests"
        />
        <StatCard
          label="Failed deliveries"
          value={t.failed_requests.toLocaleString()}
          hint="Addresses that bounced. Nothing reached them."
          icon={AlertTriangle}
          tone={t.failed_requests ? 'attention' : 'default'}
          href="/requests"
        />
        <StatCard
          label="Responses needing attention"
          value={t.responses_requiring_attention.toLocaleString()}
          hint={`${t.refused_requests} refusal(s) and ${t.queued_followups} queued follow-up(s).`}
          icon={BellDot}
          tone={t.responses_requiring_attention ? 'attention' : 'default'}
          href="/inbox?attention=1"
        />
      </div>

      <Card className="mt-4">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>The removal pipeline</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">These stages are different on purpose. Sending is not deleting.</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-background px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
              <ShieldCheck className="size-3.5 text-accent" />
              Broker claims ≠ verified removals
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-2 md:grid-cols-5">
            {STAGES.map((stage, index) => (
              <li key={stage.key} className="relative rounded-sm border border-border border-t-2 border-t-foreground/70 bg-background/70 p-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="eyebrow text-[10px]">{String(index + 1).padStart(2, '0')}</span>
                  <span className="font-serif text-[38px] font-medium leading-none tracking-[-0.03em]">{stageCounts[index]}</span>
                </div>
                <p className="mt-2 text-[13px] font-medium">{stage.label}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{stage.note}</p>
                {index < STAGES.length - 1 ? (
                  <ArrowRight className="absolute -right-[13px] top-1/2 z-10 hidden size-4 -translate-y-1/2 rounded-sm border border-foreground/25 bg-card p-0.5 text-muted-foreground md:block" aria-hidden="true" />
                ) : null}
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11.5px] text-muted-foreground">
            <span>{pipeline.opt_out ? `${pipeline.opt_out} opted out (deletion unconfirmed)` : 'No unconfirmed opt-outs'}</span>
            <span>{pipeline.form_ready ? `${pipeline.form_ready} form sheet(s) waiting for you` : 'No form sheets waiting'}</span>
            <span>{pipeline.failed ? `${pipeline.failed} bounced` : 'No bounces'}</span>
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.55fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle>Needs your attention</CardTitle>
              <Link href="/inbox?attention=1" className="link text-xs">
                Open inbox
              </Link>
            </CardHeader>
            <CardContent>
              {data.attention_items.length === 0 ? (
                <p className="rounded-sm border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                  Nothing needs review right now. Replies that need a decision will appear here.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.attention_items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium">{item.broker_name || 'Unknown sender'}</p>
                          <ClassificationBadge kind={item.classification} />
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{item.engine_action || item.subject}</p>
                      </div>
                      <Link href={`/inbox?message=${item.id}`} className="link shrink-0 text-xs">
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
              <Link href="/requests" className="link text-xs">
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
                        <p className="truncate text-sm font-medium">{row.broker_name}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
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

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Upcoming follow-ups</CardTitle>
            </CardHeader>
            <CardContent>
              {data.upcoming_followups.length === 0 ? (
                <p className="rounded-sm border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                  No reminders are scheduled. Brokers that stay quiet will get one when their deadline passes.
                </p>
              ) : (
                <ul className="space-y-3">
                  {data.upcoming_followups.map((row) => (
                    <li key={`${row.profile_id}-${row.ref}`} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{row.broker_name}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {row.profile_name} · <span className="mono-ref">{row.ref}</span>
                        </p>
                      </div>
                      <span className={cn('shrink-0 text-right text-[11px] font-medium', row.overdue ? 'text-destructive' : 'text-muted-foreground')}>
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
              <Link href="/activity" className="link text-xs">
                Full history
              </Link>
            </CardHeader>
            <CardContent>
              {data.recent_activity.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">Activity will appear as you create profiles and send requests.</p>
              ) : (
                <ul className="space-y-3">
                  {data.recent_activity.map((entry) => (
                    <li key={entry.id} className="border-l-2 border-accent/50 pl-3">
                      <p className="text-xs leading-relaxed text-foreground">{entry.summary}</p>
                      <p className="mt-0.5 text-[10.5px] text-muted-foreground" title={formatDate(entry.created_at, true)}>
                        {formatRelative(entry.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {data.has_profiles && !data.has_email_accounts ? (
            <div className="rounded-sm border border-warning/30 border-l-2 border-l-warning bg-warning/5 p-4 text-xs leading-relaxed text-foreground">
              <p className="font-medium">No mailbox connected yet.</p>
              <p className="mt-1 text-muted-foreground">Connect Gmail, Outlook or IMAP/SMTP to send requests and read replies.</p>
              <Link href="/email" className="link mt-2 inline-block text-xs">
                Connect an email account
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
