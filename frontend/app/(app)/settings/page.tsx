'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Download, KeyRound, LockKeyhole, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { api, downloadUrl, errorMessage } from '@/lib/api';
import type { Automation } from '@/lib/types';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/empty-state';
import { useAuth } from '@/components/auth-provider';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';

export default function SettingsPage() {
  const router = useRouter();
  const { me, clear } = useAuth();
  const { toast } = useToast();
  const [automation, setAutomation] = React.useState<Automation | null>(null);
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [passwordBusy, setPasswordBusy] = React.useState(false);
  const [passwordError, setPasswordError] = React.useState('');
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deletePassword, setDeletePassword] = React.useState('');
  const [deleteConfirm, setDeleteConfirm] = React.useState('');
  const [deleteBusy, setDeleteBusy] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState('');

  React.useEffect(() => {
    api<Automation>('/api/settings/automation')
      .then((row) => setAutomation(row))
      .catch((problem) => setError(errorMessage(problem)));
  }, []);

  function update<K extends keyof Automation>(key: K, value: Automation[K]) {
    setAutomation((current) => (current ? { ...current, [key]: value } : current));
  }

  async function saveAutomation() {
    if (!automation) return;
    setSaving(true);
    try {
      const updated = await api<Automation>('/api/settings/automation', {
        method: 'PUT',
        body: JSON.stringify({
          inbox_sync_enabled: automation.inbox_sync_enabled,
          sync_interval_minutes: automation.sync_interval_minutes,
          followups_enabled: automation.followups_enabled,
          auto_send_followups: automation.auto_send_followups,
          notifications_enabled: automation.notifications_enabled,
        }),
      });
      setAutomation(updated);
      toast({ title: 'Automation settings saved', variant: 'success' });
    } catch (problem) {
      toast({ title: 'Could not save settings', description: errorMessage(problem), variant: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError('');
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({ title: 'Password changed', description: 'Other sessions were signed out.', variant: 'success' });
    } catch (problem) {
      setPasswordError(errorMessage(problem));
    } finally {
      setPasswordBusy(false);
    }
  }

  async function deleteAccount() {
    setDeleteError('');
    setDeleteBusy(true);
    try {
      await api('/api/account/delete', {
        method: 'POST',
        body: JSON.stringify({ password: deletePassword, confirm_text: deleteConfirm }),
      });
      clear();
      router.replace('/login');
    } catch (problem) {
      setDeleteError(errorMessage(problem));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        description="Automation, security and the data this server holds. Everything here belongs to your local workspace."
      />

      <div className="grid gap-4 lg:grid-cols-[1.3fr_0.9fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Automation</CardTitle>
              <CardDescription>
                Background jobs run from the worker service. Inbox sync only reads. Follow-up generation drafts reminders; automatic sending is off by default.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1">
              {error ? <ErrorState message={error} onRetry={() => window.location.reload()} /> : null}
              {!automation && !error ? <Skeleton className="h-48" /> : null}
              {automation ? (
                <>
                  <div className="flex items-start justify-between gap-4 rounded-lg px-1 py-3">
                    <div>
                      <p className="text-sm font-medium">Sync connected mailboxes</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Read relevant replies from connected accounts on a schedule.</p>
                    </div>
                    <Switch checked={automation.inbox_sync_enabled} onChange={(value) => update('inbox_sync_enabled', value)} label="Sync connected mailboxes" />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-1 py-3">
                    <div>
                      <p className="text-sm font-medium">Sync interval</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">How often the worker checks each mailbox.</p>
                    </div>
                    <Select
                      value={String(automation.sync_interval_minutes)}
                      onChange={(event) => update('sync_interval_minutes', Number(event.target.value))}
                      className="w-[150px]"
                      aria-label="Sync interval"
                    >
                      {[15, 30, 60, 120, 240, 720, 1440].map((minutes) => (
                        <option key={minutes} value={minutes}>
                          Every {minutes >= 60 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="flex items-start justify-between gap-4 rounded-lg px-1 py-3">
                    <div>
                      <p className="text-sm font-medium">Prepare follow-ups</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        Write reminders and complaint routes when brokers pass their deadline. Review them on the Requests page.
                      </p>
                    </div>
                    <Switch checked={automation.followups_enabled} onChange={(value) => update('followups_enabled', value)} label="Prepare follow-ups" />
                  </div>
                  <div className="flex items-start justify-between gap-4 rounded-lg border border-warning/25 bg-warning/5 px-3 py-3">
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        <AlertTriangle className="size-3.5 text-warning" />
                        Send follow-ups automatically
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        Sensitive: the worker sends queued reminders without a review step. Leave this off unless you have read the engine’s reminder text and want it
                        automatic. First letters are never auto-sent here.
                      </p>
                    </div>
                    <Switch checked={automation.auto_send_followups} onChange={(value) => update('auto_send_followups', value)} label="Send follow-ups automatically" />
                  </div>
                  <div className="flex items-start justify-between gap-4 rounded-lg px-1 py-3">
                    <div>
                      <p className="text-sm font-medium">In-app notifications</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Show replies needing attention, follow-ups and deadlines in the bell menu.</p>
                    </div>
                    <Switch checked={automation.notifications_enabled} onChange={(value) => update('notifications_enabled', value)} label="In-app notifications" />
                  </div>
                  <div className="flex justify-end pt-2">
                    <Button onClick={() => void saveAutomation()} disabled={saving}>
                      <Save />
                      {saving ? 'Saving…' : 'Save automation'}
                    </Button>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Change password</CardTitle>
              <CardDescription>Your local account. A minimum of 12 characters; a password manager is strongly recommended.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={changePassword} className="space-y-4">
                {passwordError ? (
                  <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
                    {passwordError}
                  </div>
                ) : null}
                <Field label="Current password" htmlFor="current-password">
                  <Input
                    id="current-password"
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    autoComplete="current-password"
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="New password" htmlFor="new-password">
                    <Input
                      id="new-password"
                      type="password"
                      required
                      minLength={12}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      autoComplete="new-password"
                    />
                  </Field>
                  <Field label="Confirm new password" htmlFor="new-password-confirm">
                    <Input
                      id="new-password-confirm"
                      type="password"
                      required
                      minLength={12}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      autoComplete="new-password"
                    />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" variant="outline" disabled={passwordBusy}>
                    <KeyRound />
                    {passwordBusy ? 'Changing…' : 'Change password'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Your data</CardTitle>
              <CardDescription>What is stored, where, and how to take it with you.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs leading-relaxed text-muted-foreground">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                <p>
                  Profiles, campaigns, messages and audit history live in this application’s database. Each profile’s engine records live in a private folder under{' '}
                  <span className="font-mono text-[11px]">DATA_DIR/profiles</span>. OAuth tokens and mail passwords are encrypted with a key kept on this server.
                </p>
              </div>
              <div className="flex items-start gap-2.5">
                <LockKeyhole className="mt-0.5 size-4 shrink-0 text-primary" />
                <p>
                  No telemetry, no external AI calls, no external services beyond the mail provider you connect. Logs contain no letter bodies or credentials.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={() => downloadUrl('/api/account/export')}>
                  <Download />
                  Export all my data
                </Button>
              </div>
              <p>
                Back up the database and the <span className="font-mono text-[11px]">DATA_DIR</span> volume together, and keep the encryption key with the backup — without
                it, stored mail credentials cannot be read. Treat backups as sensitive personal data.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Account</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Signed in as</p>
                <p className="mt-0.5 font-medium">{me?.user.email}</p>
              </div>
              <div className="rounded-lg border border-destructive/25 bg-destructive/5 p-3">
                <p className="flex items-center gap-2 text-sm font-medium text-destructive">
                  <Trash2 className="size-4" />
                  Delete everything
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Permanently deletes your account, every profile, campaign, request folder, message, notification and audit entry, and disconnects mailboxes. This
                  cannot be undone.
                </p>
                <Button variant="destructive-outline" size="sm" className="mt-3" onClick={() => setDeleteOpen(true)}>
                  Delete account and all data
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete your account and all data?"
        description="This permanently removes every profile, request, message, token and history entry owned by this account."
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)} disabled={deleteBusy}>
              Keep my data
            </Button>
            <Button variant="destructive" onClick={() => void deleteAccount()} disabled={deleteBusy || deleteConfirm.trim().toUpperCase() !== 'DELETE'}>
              {deleteBusy ? 'Deleting…' : 'Permanently delete everything'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {deleteError ? (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive">
              {deleteError}
            </div>
          ) : null}
          <Field label="Your password" htmlFor="delete-password">
            <Input
              id="delete-password"
              type="password"
              value={deletePassword}
              onChange={(event) => setDeletePassword(event.target.value)}
              autoComplete="current-password"
            />
          </Field>
          <Field label="Type DELETE to confirm" htmlFor="delete-confirm">
            <Input id="delete-confirm" value={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.value)} placeholder="DELETE" />
          </Field>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Engine folders are removed from the data volume. Connected Gmail grants are revoked where Google allows it; Microsoft grants may need to be removed in your
            Microsoft account.
          </p>
        </div>
      </Dialog>
    </div>
  );
}
