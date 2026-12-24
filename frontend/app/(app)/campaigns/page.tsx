'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight, Plus, Send } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type { CampaignSummary } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { CampaignBadge } from '@/components/status-badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const COUNT_LABELS: Record<string, string> = {
  generated: 'generated',
  form_ready: 'forms ready',
  awaiting_response: 'awaiting reply',
  response_received: 'answered',
  followup_ready: 'follow-up ready',
  accepted: 'removed (broker says)',
  confirmed: 'verified',
  opt_out: 'opted out',
  refused: 'refused',
  failed: 'bounced',
  needs_attention: 'need attention',
  cancelled: 'cancelled',
  closed: 'closed',
};

export default function CampaignsPage() {
  const [rows, setRows] = React.useState<CampaignSummary[] | null>(null);
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    setError('');
    try {
      setRows(await api<CampaignSummary[]>('/api/campaigns'));
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        eyebrow="Campaigns"
        title="Removal campaigns"
        description="A campaign groups requests for one profile and one sending mailbox. Generate the real letters, review every word, then confirm the send."
        actions={
          <Link href="/campaigns/new" className={buttonVariants({})}>
            <Plus />
            New campaign
          </Link>
        }
      />

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {!rows && !error ? (
        <div className="space-y-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : null}

      {rows && rows.length === 0 ? (
        <EmptyState
          icon={Send}
          title="No campaigns yet"
          description="Choose a profile, pick brokers, and preview the letters the engine writes. Nothing goes out until you press send."
          action={
            <Link href="/campaigns/new" className={buttonVariants({})}>
              <Plus />
              Create your first campaign
            </Link>
          }
        />
      ) : null}

      {rows && rows.length > 0 ? (
        <ul className="space-y-3">
          {rows.map((campaign) => {
            const summary = Object.entries(campaign.counts)
              .filter(([, count]) => count > 0)
              .map(([key, count]) => `${count} ${COUNT_LABELS[key] || key.replace(/_/g, ' ')}`)
              .join(' · ');
            return (
              <li key={campaign.id}>
                <Card className="transition-colors hover:border-primary/30">
                  <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/campaigns/${campaign.id}`} className="truncate text-[16px] font-medium leading-5 hover:underline">
                          {campaign.name}
                        </Link>
                        <CampaignBadge status={campaign.status} />
                      </div>
                      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
                        {campaign.profile_name} · {campaign.email_address || 'No mailbox'} · created {formatDate(campaign.created_at)}
                      </p>
                      <p className="mt-2 text-[12px] leading-4 text-muted-foreground">{summary || 'No requests generated'}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Link href={`/campaigns/${campaign.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                        Open campaign
                        <ArrowUpRight />
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
