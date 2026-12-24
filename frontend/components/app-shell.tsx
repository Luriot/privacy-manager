'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Bell,
  Building2,
  Check,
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
  ShieldCheck,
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

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="flex size-9 items-center justify-center rounded-[10px] bg-primary text-primary-foreground shadow-sm">
        <ShieldCheck className="size-[19px]" />
      </span>
      <span className="leading-tight">
        <span className="block font-serif text-[19px] font-medium tracking-[-0.01em]">Privacy Manager</span>
        <span className="eyebrow text-[9.5px] tracking-[0.18em]">Private workspace</span>
      </span>
    </Link>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-5 pt-6">
        <Brand />
      </div>
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV.map((group) => (
          <div key={group.section} className="mb-5">
            <p className="eyebrow mb-1.5 px-3 text-[10px]">{group.section}</p>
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
                        'group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors',
                        active
                          ? 'bg-secondary text-foreground'
                          : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                      )}
                    >
                      <Icon className={cn('size-[17px] shrink-0', active ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground')} />
                      <span className="truncate">{item.label}</span>
                      {active ? <span className="ml-auto size-1.5 rounded-full bg-primary" aria-hidden="true" /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-border px-5 py-4">
        <p className="text-[11px] leading-relaxed text-muted-foreground">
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
      {mounted && resolvedTheme === 'dark' ? <Sun className="size-[17px]" /> : <Moon className="size-[17px]" />}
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
        <span className="flex size-7 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground">
          {initials(name)}
        </span>
        <span className="hidden max-w-[140px] truncate text-[13px] font-medium sm:block">{name}</span>
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-soft animate-fade-in">
          <div className="px-2.5 py-2">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{me.user.email}</p>
          </div>
          <div className="divider my-1" />
          <Link
            href="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-foreground transition-colors hover:bg-secondary"
          >
            <Settings className="size-4 text-muted-foreground" />
            Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => void signOut()}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-foreground transition-colors hover:bg-secondary disabled:opacity-50"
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
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen border-r border-border bg-card/60 lg:block">
        <Sidebar />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-[270px] border-r border-border bg-card shadow-soft">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-5 rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex size-9 items-center justify-center rounded-lg text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Open navigation"
            >
              <Menu className="size-5" />
            </button>
            <Link href="/" className="font-serif text-[17px] font-medium tracking-tight">
              Privacy Manager
            </Link>
          </div>
          <div className="hidden items-center gap-2 text-xs text-muted-foreground lg:flex">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1">
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
              Self-hosted · private
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Link
              href="/notifications"
              aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
              title="Notifications"
              className="relative flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Bell className="size-[17px]" />
              {unread > 0 ? (
                <span className="absolute right-1.5 top-1.5 flex min-w-[15px] items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-semibold leading-[15px] text-destructive-foreground">
                  {unread > 9 ? '9+' : unread}
                </span>
              ) : null}
            </Link>
            <ThemeToggle />
            <UserMenu />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
