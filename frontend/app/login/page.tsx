'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { AuthMe, AuthStatus } from '@/lib/types';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

function Mark({ tone = 'rail' }: { tone?: 'rail' | 'paper' }) {
  const box = tone === 'rail' ? 'bg-rail-accent text-rail' : 'bg-accent text-accent-foreground';
  return (
    <span className={`flex size-8 shrink-0 flex-col justify-center gap-1 rounded-md p-1.5 ${box}`} aria-hidden="true">
      <span className="block h-[2px] w-full bg-current" />
      <span className="block h-[2px] w-3/4 bg-current" />
      <span className="block h-[2px] w-full bg-current" />
    </span>
  );
}

function RequestSheet() {
  return (
    <figure className="max-w-[520px]">
      <figcaption className="sr-only">Example removal request prepared by the engine</figcaption>
      <article className="rounded-lg border border-paper-border bg-paper p-5 text-paper-foreground shadow-hard sm:p-6">
        <header className="flex items-start justify-between gap-4 border-b border-paper-border pb-4">
          <div>
            <p className="font-mono text-[11px] leading-4 text-paper-muted">req-fc010103</p>
            <p className="mt-1 text-[16px] font-semibold leading-5">Removal request</p>
          </div>
          <span className="rounded-md border border-paper-border px-2 py-0.5 text-[11px] leading-4 text-paper-muted">Form sheet</span>
        </header>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[12px] leading-4">
          <dt className="text-paper-muted">To</dt>
          <dd className="font-medium">Accurate Append Inc.</dd>
          <dt className="text-paper-muted">Law</dt>
          <dd>California Consumer Privacy Act</dd>
        </dl>
        <div className="mt-4 border-t border-paper-border pt-4">
          <p className="text-[11px] leading-4 text-paper-muted">Extract</p>
          <p className="mt-1.5 text-[13px] leading-5">
            Under the California Consumer Privacy Act, I request that you delete all personal information you hold about me and direct your service providers
            and contractors to do the same.
          </p>
        </div>
        <footer className="mt-4 flex items-center justify-between gap-4 border-t border-paper-border pt-3">
          <span className="flex items-center gap-2 text-[11px] leading-4 text-paper-muted">
            <span className="inline-block h-2 w-5 shrink-0 bg-paper-foreground" aria-hidden="true" />
            Draft prepared locally
          </span>
          <span className="font-mono text-[11px] leading-4 text-paper-muted">1 of 1</span>
        </footer>
      </article>
    </figure>
  );
}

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
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
      <section className="relative hidden overflow-hidden bg-rail px-10 py-10 text-rail-foreground lg:flex lg:flex-col xl:px-16">
        <div className="flex items-center gap-2.5">
          <Mark tone="rail" />
          <span className="text-[16px] font-semibold leading-5">Privacy Manager</span>
        </div>

        <div className="flex flex-1 flex-col justify-center gap-8 py-8">
          <div className="max-w-[520px]">
            <p className="mb-4 font-mono text-[12px] leading-4 text-rail-muted">Self-hosted data broker removal</p>
            <h1 className="font-serif text-[44px] font-medium leading-[1.03] tracking-[-0.015em] xl:text-[60px]">
              Your name is <span className="text-rail-accent">not</span> a public record
            </h1>
            <p className="mt-5 max-w-[480px] text-[14px] leading-6 text-rail-foreground/75">
              Write real legal removal requests, send them from your own mailbox, read what brokers answer, and chase the ones that go quiet. Everything stays on your server.
            </p>
            <ul className="mt-5 max-w-[500px] list-disc space-y-1.5 pl-4 text-[13px] leading-5 text-rail-foreground/75 marker:text-rail-muted">
              <li>Built on the open-source f*ck_data_brokers engine — the same letters, laws and reply rules.</li>
              <li>Your profiles, email tokens and conversations never leave this machine.</li>
              <li>A sent email is never shown as a deletion. Only the broker’s answer — and your own check — count.</li>
            </ul>
          </div>
          <RequestSheet />
        </div>

        <p className="border-t border-rail-foreground/10 pt-4 text-[12px] leading-5 text-rail-muted">
          Open source · No telemetry · No mandatory external services
        </p>
      </section>

      <section className="flex flex-col bg-background px-5 py-8 sm:px-10 lg:justify-center lg:px-16">
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center lg:flex-none">
          <div className="mb-10 flex items-center gap-2.5 lg:hidden">
            <Mark tone="paper" />
            <span className="text-[16px] font-semibold leading-5">Privacy Manager</span>
          </div>

          {!status ? (
            <div className="space-y-4" aria-busy="true">
              <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
              <div className="h-4 w-72 animate-pulse rounded-lg bg-muted" />
              <div className="mt-8 h-9 w-full animate-pulse rounded-lg bg-muted" />
              <div className="h-9 w-full animate-pulse rounded-lg bg-muted" />
            </div>
          ) : (
            <>
              <p className="eyebrow mb-1.5">{needsSetup ? 'First run' : 'Private workspace'}</p>
              <h2 className="font-serif text-[32px] font-medium leading-[1.1] sm:text-[36px]">
                {needsSetup ? 'Set up your workspace' : 'Sign in'}
              </h2>
              <p className="mt-2 text-[14px] leading-5 text-muted-foreground">
                {needsSetup ? 'Create the local administrator account for this server' : 'Continue to your removal workspace'}
              </p>

              <form onSubmit={submit} className="mt-8 space-y-4">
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
                  <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-[13px] leading-5 text-destructive">
                    {error}
                  </div>
                ) : null}

                <Button type="submit" size="lg" className="mt-2 w-full" disabled={busy}>
                  {busy ? 'Please wait…' : needsSetup ? 'Create workspace' : 'Sign in'}
                  {!busy ? <ArrowRight /> : null}
                </Button>
              </form>

              {needsSetup ? (
                <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-[13px] leading-5 text-muted-foreground">
                  <LockKeyhole className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <p>
                    Only one administrator can be created from this screen. Additional accounts require{' '}
                    <code className="rounded-md bg-muted px-1 py-0.5 font-mono text-[11px]">ALLOW_REGISTRATION=true</code> on the server.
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
