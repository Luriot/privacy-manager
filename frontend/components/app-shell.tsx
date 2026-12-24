'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Bell,
  Building2,
  ChevronDown,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Mail,
  Menu,
  Moon,
  Phone,
  Send,
  Settings,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { cn, initials } from '@/lib/utils';
import type { NotificationsResponse } from '@/lib/types';
import { useAuth } from './auth-provider';

const NAV: { section: string; items: { href: string; label: string; icon: React.ComponentType<{ className?: string }>; exact?: boolean }[] }[] = [
  {
    section: 'Overview',
    items: [{ href: '/', label: 'Dashboard', icon: LayoutDashboard, exact: true }],
  },
  {
    section: 'Removal',
    items: [
      { href: '/profiles', label: 'Profiles', icon: UserRound },
      { href: '/brokers', label: 'Brokers', icon: Building2 },
      { href: '/campaigns', label: 'Campaigns', icon: Send },
      { href: '/requests', label: 'Requests', icon: ListChecks },
      { href: '/carriers', label: 'Phone carriers', icon: Phone },
      { href: '/inbox', label: 'Inbox', icon: Inbox },
    ],
  },
  {
    section: 'Workspace',
    items: [
      { href: '/email', label: 'Email accounts', icon: Mail },
      { href: '/activity', label: 'Activity', icon: History },
      { href: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

function isActive(pathname: string, href: string, exact?: boolean) {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(href + '/');
}

function RedactionMark({ className = '' }: { className?: string }) {
  return (
    <span className={cn('flex size-8 shrink-0 flex-col justify-center gap-1 p-1.5', className)} aria-hidden="true">
      <span className="block h-[2px] w-full bg-current" />
      <span className="block h-[2px] w-3/4 bg-current" />
      <span className="block h-[2px] w-full bg-current" />
    </span>
  );
}

function Brand() {
  return (
    <Link
      href="/"
      className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent focus-visible:ring-offset-2 focus-visible:ring-offset-rail"
    >
      <RedactionMark className="rounded-md bg-rail-accent text-rail" />
      <span className="truncate text-[16px] font-semibold leading-5 text-rail-foreground">Privacy Manager</span>
    </Link>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pb-6 pt-5">
        <Brand />
      </div>
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV.map((group) => (
          <div key={group.section} className="mb-6">
            <p className="mb-2 px-2 text-[12px] leading-4 text-rail-muted">{group.section}</p>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item.href, item.exact);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group flex h-9 items-center gap-2 rounded-lg border-l-2 px-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent focus-visible:ring-offset-2 focus-visible:ring-offset-rail',
                        active
                          ? 'border-rail-accent bg-rail-foreground/10 text-rail-foreground'
                          : 'border-transparent text-rail-muted hover:bg-rail-foreground/5 hover:text-rail-foreground',
                      )}
                    >
                      <Icon className={cn('size-4 shrink-0', active ? 'text-rail-foreground' : 'text-rail-muted group-hover:text-rail-foreground')} />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-rail-foreground/10 px-4 py-4">
        <p className="text-[12px] leading-5 text-rail-muted">
          Your profile details, letters and replies stay on this server. Nothing is sent anywhere else.
        </p>
      </div>
    </div>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return (
    <button
      type="button"
      aria-label="Toggle color theme"
      title="Toggle color theme"
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {mounted && resolvedTheme === 'dark' ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </button>
  );
}

function UserMenu() {
  const { me, clear } = useAuth();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!me) return null;
  const name = me.user.display_name || me.user.email;

  async function signOut() {
    setBusy(true);
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // The cookie may already be expired. Clearing local state still ends the UI session.
    }
    clear();
    setOpen(false);
    router.replace('/login');
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-lg p-1 pr-2 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex size-7 items-center justify-center rounded-md bg-secondary font-mono text-[11px] font-medium text-foreground">
          {initials(name)}
        </span>
        <span className="hidden max-w-[140px] truncate text-[13px] font-medium sm:block">{name}</span>
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-border bg-card p-2 text-card-foreground shadow-hard animate-fade-in">
          <div className="px-2.5 py-1.5">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{me.user.email}</p>
          </div>
          <div className="divider my-1" />
          <Link
            href="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-secondary"
          >
            <Settings className="size-4 text-muted-foreground" />
            Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => void signOut()}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
          >
            <LogOut className="size-4 text-muted-foreground" />
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [unread, setUnread] = React.useState(0);
  const pathname = usePathname();

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const data = await api<NotificationsResponse>('/api/notifications?unread_only=true&limit=1');
        if (alive) setUnread(data.unread);
      } catch {
        // The badge is optional; navigation must never fail because of it.
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [pathname]);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[262px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen border-r border-rail-foreground/10 bg-rail lg:block">
        <Sidebar />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-rail/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-[272px] border-r border-rail-foreground/10 bg-rail shadow-hard">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-5 rounded-lg p-2 text-rail-muted hover:bg-rail-foreground/10 hover:text-rail-foreground"
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/90 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Open navigation"
            >
              <Menu className="size-[18px]" />
            </button>
            <Link
              href="/"
              aria-label="Privacy Manager"
              className="flex min-w-0 items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RedactionMark className="rounded-md bg-accent text-accent-foreground" />
              <span className="hidden truncate text-[16px] font-semibold leading-5 min-[390px]:inline">Privacy Manager</span>
            </Link>
          </div>
          <div className="hidden items-center gap-2 text-xs text-muted-foreground lg:flex">
            <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
            <span>Self-hosted</span>
          </div>
          <div className="flex items-center gap-1">
            <Link
              href="/notifications"
              aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
              title="Notifications"
              className="relative flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Bell className="size-[18px]" />
              {unread > 0 ? (
                <span className="absolute right-1 top-1 flex min-w-[15px] items-center justify-center rounded-md bg-primary px-1 font-mono text-[11px] font-medium leading-[15px] text-primary-foreground tabular-nums">
                  {unread > 9 ? '9+' : unread}
                </span>
              ) : null}
            </Link>
            <ThemeToggle />
            <UserMenu />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
