'use client';

import * as React from 'react';
import { Download, FileJson, History, Search } from 'lucide-react';
import { api, downloadUrl, errorMessage, query } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type { ActivityResponse, Profile } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { Pagination } from '@/components/pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

const ACTIONS = [
  ['', 'All actions'],
  ['profile.created', 'Profile created'],
  ['profile.updated', 'Profile updated'],
  ['profile.deleted', 'Profile deleted'],
  ['campaign.created', 'Campaign created'],
  ['campaign.sent', 'Campaign sent'],
  ['campaign.cancelled', 'Campaign cancelled'],
  ['campaign.deleted', 'Campaign deleted'],
  ['request.generated', 'Request generated'],
  ['request.modified', 'Request modified'],
  ['request.removed', 'Request removed'],
  ['request.redrafted', 'Request redrafted'],
  ['email.sent', 'Email sent'],
  ['email.received', 'Email received'],
  ['reply.pasted', 'Reply pasted'],
  ['reply.reviewed', 'Reply reviewed'],
  ['followup.ready', 'Follow-up ready'],
  ['followup.sent', 'Follow-up sent'],
  ['complaint.ready', 'Complaint route ready'],
  ['removal.verified', 'Removal verified'],
  ['removal.unverified', 'Verification removed'],
  ['form.submitted', 'Form submitted'],
  ['email_account.connected', 'Email account connected'],
  ['email_account.disconnected', 'Email account disconnected'],
  ['settings.automation_updated', 'Automation settings updated'],
];

export default function ActivityPage() {
  const [profiles, setProfiles] = React.useState<Profile[]>([]);
  const [profileId, setProfileId] = React.useState('');
  const [q, setQ] = React.useState('');
  const [debouncedQ, setDebouncedQ] = React.useState('');
  const [action, setAction] = React.useState('');
  const [start, setStart] = React.useState('');
  const [end, setEnd] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<ActivityResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    api<Profile[]>('/api/profiles')
      .then((rows) => setProfiles(rows))
      .catch(() => setProfiles([]));
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  React.useEffect(() => {
    setPage(1);
  }, [debouncedQ, action, profileId, start, end]);

  const params = React.useMemo(
    () => ({ q: debouncedQ, action, profile_id: profileId || undefined, start, end }),
    [debouncedQ, action, profileId, start, end],
  );

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<ActivityResponse>('/api/activity' + query({ ...params, page, page_size: 50 })));
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoading(false);
    }
  }, [params, page]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const exportBase = '/api/activity/export' + query(params);

  return (
    <div>
      <PageHeader
        eyebrow="Audit"
        title="Activity"
        description="A searchable record of what this application did: requests generated, edited or sent, replies received, follow-ups and manual interventions. Secrets and letter bodies are not stored here."
        actions={
          <>
            <Button variant="outline" onClick={() => downloadUrl(exportBase + (exportBase.includes('?') ? '&' : '?') + 'format=csv')}>
              <Download />
              Export CSV
            </Button>
            <Button variant="outline" onClick={() => downloadUrl(exportBase + (exportBase.includes('?') ? '&' : '?') + 'format=json')}>
              <FileJson />
              Export JSON
            </Button>
          </>
        }
      />

      <Card className="mb-4 p-4">
        <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr_1fr_auto_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search activity" className="pl-9" aria-label="Search activity" />
          </div>
          <Select value={action} onChange={(event) => setAction(event.target.value)} aria-label="Action">
            {ACTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select value={profileId} onChange={(event) => setProfileId(event.target.value)} aria-label="Profile">
            <option value="">All profiles</option>
            {profiles.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </Select>
          <Input type="date" value={start} onChange={(event) => setStart(event.target.value)} aria-label="From date" />
          <Input type="date" value={end} onChange={(event) => setEnd(event.target.value)} aria-label="To date" />
        </div>
      </Card>

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      {loading && !data ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-14" />
          ))}
        </div>
      ) : null}

      {data && data.items.length === 0 ? (
        <EmptyState
          icon={History}
          title="No activity matches these filters"
          description="Activity is recorded as soon as you create profiles, generate requests, send email or receive replies."
        />
      ) : null}

      {data && data.items.length > 0 ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-[12px] leading-4 text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">When</th>
                  <th className="px-4 py-2.5 font-medium">Action</th>
                  <th className="px-4 py-2.5 font-medium">What happened</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.items.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 text-[12px] tabular-nums text-muted-foreground">{formatDate(row.created_at, true)}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{row.action}</span>
                    </td>
                    <td className="px-4 py-3 text-[13px] leading-5">
                      {row.summary}
                      {row.entity_id ? <span className="ml-2 font-mono text-[11px] tabular-nums text-muted-foreground">{row.entity_id}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {data ? <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} label="events" /> : null}
    </div>
  );
}
