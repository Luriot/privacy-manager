'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { AuthMe, AuthStatus } from '@/lib/types';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

export default function LoginPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [status, setStatus] = React.useState<AuthStatus | null>(null);
  const [needsSetup, setNeedsSetup] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [displayName, setDisplayName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    api<AuthStatus>('/api/auth/status')
      .then((data) => {
        if (!alive) return;
        setStatus(data);
        setNeedsSetup(data.needs_setup);
        if (data.authenticated) router.replace('/');
      })
      .catch(() => {
        if (alive) setStatus({ needs_setup: false, authenticated: false, registration_allowed: false });
      });
    return () => {
      alive = false;
    };
  }, [router]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (needsSetup && password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      await api<AuthMe>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ email, password, display_name: displayName }),
      });
      await refresh();
      router.replace('/');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden overflow-hidden bg-rail px-10 py-12 text-rail-foreground lg:flex lg:flex-col lg:justify-between xl:px-16">
        <div className="paper-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[48%] xl:block" aria-hidden="true">
          <span className="absolute right-[-6%] top-[19%] block h-[10px] w-[68%] bg-rail-foreground/80" />
          <span className="absolute right-[-2%] top-[26%] block h-[10px] w-[42%] bg-rail-foreground/35" />
          <span className="absolute right-[-10%] bottom-[25%] block h-[15px] w-[64%] bg-rail-accent" />
          <span className="absolute right-[5%] bottom-[16%] block h-[4px] w-[38%] bg-rail-foreground/30" />
        </div>
        <div className="relative flex items-center gap-3">
          <span className="flex size-10 shrink-0 flex-col justify-center gap-[4px] bg-rail-accent p-2" aria-hidden="true">
            <span className="block h-[3px] w-full bg-rail" />
            <span className="block h-[3px] w-3/4 bg-rail" />
            <span className="block h-[3px] w-full bg-rail" />
          </span>
          <div className="leading-none">
            <p className="font-serif text-[24px] italic leading-[0.95] tracking-[-0.01em]">Privacy</p>
            <p className="font-serif text-[24px] leading-[0.95] tracking-[-0.01em]">Manager</p>
            <p className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.24em] text-rail-muted">Case file / private</p>
          </div>
        </div>

        <div className="relative max-w-xl">
          <p className="mb-5 flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.2em] text-rail-muted">
            <span className="inline-block h-1.5 w-7 bg-rail-accent" aria-hidden="true" />
            Self-hosted data broker removal
          </p>
          <h1 className="font-serif text-[58px] font-medium leading-[0.9] tracking-[-0.03em] xl:text-[76px]">
            Your name is <em className="italic text-rail-accent">not</em> a public record.
          </h1>
          <p className="mt-7 max-w-lg text-[15px] leading-relaxed text-rail-foreground/75">
            Write real legal removal requests, send them from your own mailbox, read what brokers answer, and chase the ones that go
            quiet. Everything stays on your server.
          </p>
          <ul className="mt-9 space-y-4 text-sm text-rail-foreground/80">
            {[
              'Built on the open-source f*ck_data_brokers engine — the same letters, laws and reply rules.',
              'Your profiles, email tokens and conversations never leave this machine.',
              'A sent email is never shown as a deletion. Only the broker’s answer — and your own check — count.',
            ].map((line) => (
              <li key={line} className="flex items-start gap-3">
                <span className="mt-2 block h-1.5 w-4 shrink-0 bg-rail-accent" aria-hidden="true" />
                <span className="leading-relaxed">{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative font-mono text-[9px] uppercase tracking-[0.16em] text-rail-muted">
          Open source · No telemetry · No mandatory external services
        </p>
      </section>

      <section className="ledger-field flex flex-col border-l-2 border-accent px-5 py-8 sm:px-10 lg:justify-center lg:border-l-0 lg:px-16">
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center lg:flex-none">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <span className="flex size-10 shrink-0 flex-col justify-center gap-[4px] bg-accent p-2" aria-hidden="true">
              <span className="block h-[3px] w-full bg-accent-foreground" />
              <span className="block h-[3px] w-3/4 bg-accent-foreground" />
              <span className="block h-[3px] w-full bg-accent-foreground" />
            </span>
            <div className="leading-none">
              <p className="font-serif text-[23px] italic leading-[0.95]">Privacy</p>
              <p className="font-serif text-[23px] leading-[0.95]">Manager</p>
              <p className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.24em] text-muted-foreground">Case file / private</p>
            </div>
          </div>

          {!status ? (
            <div className="space-y-4" aria-busy="true">
              <div className="h-9 w-48 animate-pulse rounded-sm bg-muted" />
              <div className="h-4 w-72 animate-pulse rounded bg-muted" />
              <div className="mt-8 h-10 w-full animate-pulse rounded-sm bg-muted" />
              <div className="h-10 w-full animate-pulse rounded-sm bg-muted" />
            </div>
          ) : (
            <>
              <p className="eyebrow mb-4 flex items-center gap-2.5">
                <span className="inline-block h-1.5 w-6 bg-accent" aria-hidden="true" />
                {needsSetup ? 'First-run setup' : 'Sign in'}
              </p>
              <h2 className="font-serif text-[42px] font-medium leading-[0.95] tracking-[-0.02em] sm:text-[48px]">
                {needsSetup ? 'Set up your private workspace.' : 'Welcome back.'}
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
                {needsSetup
                  ? 'Create the local administrator account. It exists only in this application’s database.'
                  : 'Sign in to continue managing your removal requests.'}
              </p>

              <form onSubmit={submit} className="mt-8 space-y-4 border-t-2 border-foreground/80 pt-6">
                {needsSetup ? (
                  <Field label="Your name" htmlFor="display-name">
                    <Input
                      id="display-name"
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      autoComplete="name"
                      placeholder="Avery Exampleton"
                      maxLength={120}
                    />
                  </Field>
                ) : null}
                <Field label="Email address" htmlFor="email">
                  <Input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="username"
                    placeholder="you@example.com"
                    maxLength={320}
                  />
                </Field>
                <Field
                  label="Password"
                  htmlFor="password"
                  hint={needsSetup ? 'At least 12 characters. Use a password manager.' : undefined}
                >
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={needsSetup ? 12 : undefined}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete={needsSetup ? 'new-password' : 'current-password'}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </Field>
                {needsSetup ? (
                  <Field label="Confirm password" htmlFor="confirm">
                    <Input
                      id="confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={12}
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      autoComplete="new-password"
                    />
                  </Field>
                ) : null}

                {error ? (
                  <div role="alert" className="rounded-sm border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
                    {error}
                  </div>
                ) : null}

                <Button type="submit" size="lg" className="mt-2 w-full" disabled={busy}>
                  {busy ? 'Please wait…' : needsSetup ? 'Create workspace' : 'Sign in'}
                  {!busy ? <ArrowRight /> : null}
                </Button>
              </form>

              {needsSetup ? (
                <div className="mt-6 flex items-start gap-2.5 rounded-sm border border-border bg-card/70 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
                  <LockKeyhole className="mt-0.5 size-4 shrink-0 text-accent" />
                  <p>
                    Only one administrator can be created from this screen. Additional accounts require{' '}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">ALLOW_REGISTRATION=true</code> on the server.
                  </p>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
