'use client';

import * as React from 'react';
import Link from 'next/link';
import { Bell, BellOff, CheckCheck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatRelative } from '@/lib/utils';
import type { NotificationsResponse } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { useToast } from '@/components/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function NotificationsPage() {
  const { toast } = useToast();
  const [data, setData] = React.useState<NotificationsResponse | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    setError('');
    try {
      setData(await api<NotificationsResponse>('/api/notifications?limit=100'));
    } catch (problem) {
      setError(errorMessage(problem));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id?: number) {
    setBusy(true);
    try {
      await api(id ? `/api/notifications/${id}/read` : '/api/notifications/read-all', { method: 'POST' });
      await load();
    } catch (problem) {
      toast({ title: 'Could not update notifications', description: errorMessage(problem), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Inbox"
        title="Notifications"
        description="Reminders about replies that need a decision, queued follow-ups and deadlines the engine noticed."
        actions={
          data && data.unread > 0 ? (
            <Button variant="outline" onClick={() => void markRead()} disabled={busy}>
              <CheckCheck />
              Mark all read
            </Button>
          ) : null
        }
      />

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {!data && !error ? (
        <div className="space-y-2">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : null}

      {data && data.items.length === 0 ? (
        <EmptyState
          icon={BellOff}
          title="No notifications"
          description="When a reply needs your review or a follow-up is ready, it will show up here and in the bell menu."
        />
      ) : null}

      {data && data.items.length > 0 ? (
        <ul className="space-y-2">
          {data.items.map((item) => (
            <li key={item.id}>
              <Card className={item.read_at ? 'opacity-75' : 'border-primary/25'}>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {!item.read_at ? <span className="size-2 rounded-full bg-primary" aria-label="Unread" /> : null}
                      <p className="text-sm font-semibold">{item.title}</p>
                      <Badge variant="outline" className="text-[10px]">
                        {item.kind}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground">{formatRelative(item.created_at)}</span>
                    </div>
                    {item.body ? <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{item.body}</p> : null}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {item.link ? (
                        <Link href={item.link} className="link text-xs" onClick={() => { if (!item.read_at) void markRead(item.id); }}>
                          Open
                        </Link>
                      ) : null}
                      {!item.read_at ? (
                        <button type="button" onClick={() => void markRead(item.id)} disabled={busy} className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-50">
                          Mark read
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <Bell className="hidden size-4 shrink-0 text-muted-foreground sm:block" />
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
