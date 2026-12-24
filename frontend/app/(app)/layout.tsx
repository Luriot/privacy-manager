'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth-provider';
import { AppShell } from '@/components/app-shell';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { me, loading } = useAuth();
  const router = useRouter();

  React.useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <span className="flex size-10 shrink-0 flex-col justify-center gap-[4px] bg-accent p-2" aria-hidden="true">
            <span className="block h-[3px] w-full bg-accent-foreground" />
            <span className="block h-[3px] w-3/4 bg-accent-foreground" />
            <span className="block h-[3px] w-full bg-accent-foreground" />
          </span>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em]">Opening your private workspace…</p>
        </div>
      </div>
    );
  }
  if (!me) return null;
  return <AppShell>{children}</AppShell>;
}
