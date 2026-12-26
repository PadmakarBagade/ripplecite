import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { meResponseSchema, type MeResponse } from '@ripplecite/shared';
import { PageHeader } from '../components/PageHeader';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { ApiError, apiFetch } from '../lib/api-client';
import { authClient } from '../lib/auth-client';
import { toast } from '../stores/toast-store';

interface SessionRow {
  id: string;
  token: string;
  expiresAt: Date | string;
  ipAddress?: string | null | undefined;
  userAgent?: string | null | undefined;
}

export function ProfilePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draftName, setDraftName] = useState<string | null>(null);
  const [draftImage, setDraftImage] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const meQuery = useQuery<MeResponse>({
    queryKey: ['me'],
    queryFn: async () => meResponseSchema.parse(await apiFetch<unknown>('/api/v1/me')),
    retry: false,
  });

  const sessionsQuery = useQuery<SessionRow[]>({
    queryKey: ['sessions'],
    queryFn: async () => {
      const result = await authClient.listSessions();
      if (result.error) throw new Error(result.error.message ?? 'Could not load sessions.');
      return (result.data ?? []) as SessionRow[];
    },
    enabled: meQuery.isSuccess,
    retry: false,
  });

  const name = draftName ?? meQuery.data?.name ?? '';
  const image = draftImage ?? meQuery.data?.image ?? '';

  const updateMutation = useMutation({
    mutationFn: async () =>
      meResponseSchema.parse(
        await apiFetch<unknown>('/api/v1/me', {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            image: image.trim() ? image.trim() : null,
          }),
        }),
      ),
    onSuccess: (updated) => {
      queryClient.setQueryData(['me'], updated);
      setDraftName(null);
      setDraftImage(null);
      toast({ tone: 'success', title: 'Profile updated' });
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Failed to update profile',
        description: err instanceof Error ? err.message : 'Unexpected error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => apiFetch<void>('/api/v1/me', { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.clear();
      void navigate('/');
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Failed to delete account',
        description: err instanceof Error ? err.message : 'Unexpected error',
      });
    },
  });

  const revokeSession = async (token: string) => {
    const result = await authClient.revokeSession({ token });
    if (result.error) {
      toast({
        tone: 'danger',
        title: 'Could not revoke session',
        description: result.error.message ?? 'Request failed',
      });
      return;
    }
    toast({ tone: 'info', title: 'Session revoked' });
    void queryClient.invalidateQueries({ queryKey: ['sessions'] });
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPwError(null);
    setPwMessage(null);
    const result = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: false,
    });
    if (result.error) {
      setPwError(result.error.message ?? 'Could not change password.');
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setPwMessage('Password updated.');
  };

  if (meQuery.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Profile" description="Manage your account and active sessions." />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (meQuery.isError) {
    const err = meQuery.error;
    const apiErr = err instanceof ApiError ? err : null;
    return (
      <div className="space-y-6">
        <PageHeader title="Profile" description="Manage your account and active sessions." />
        <ErrorState
          title={
            apiErr?.status === 401
              ? 'Sign in required'
              : apiErr?.status === 503
                ? 'Authentication not configured'
                : 'Could not load profile'
          }
          message={err instanceof Error ? err.message : 'Unexpected error'}
          {...(apiErr?.requestId ? { requestId: apiErr.requestId } : {})}
          onRetry={() => void meQuery.refetch()}
        />
      </div>
    );
  }

  const profile = meQuery.data;
  if (!profile) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile"
        description="Manage your name, avatar, password, active sessions, linked accounts, and account deletion."
      />

      <Card>
        <CardHeader>
          <CardTitle>Account details</CardTitle>
          <CardDescription>
            {profile.email}{' '}
            <StatusBadge
              variant={profile.emailVerified ? 'success' : 'warning'}
              label={profile.emailVerified ? 'Verified' : 'Unverified'}
              className="ml-2"
            />
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
            className="max-w-lg space-y-4"
          >
            <div className="space-y-1.5">
              <label htmlFor="profile-name" className="text-xs font-medium text-muted-foreground">
                Display name
              </label>
              <Input
                id="profile-name"
                value={name}
                onChange={(e) => setDraftName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="profile-image" className="text-xs font-medium text-muted-foreground">
                Avatar URL (optional)
              </label>
              <Input
                id="profile-image"
                type="url"
                value={image}
                onChange={(e) => setDraftImage(e.target.value)}
                placeholder="https://avatars.githubusercontent.com/..."
              />
            </div>
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Linked accounts</span>
              <div className="flex flex-wrap gap-2">
                {profile.providers.length > 0 ? (
                  profile.providers.map((provider) => (
                    <StatusBadge key={provider} variant="neutral" label={provider} />
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">None linked</span>
                )}
              </div>
            </div>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {profile.providers.includes('credential') && (
        <Card>
          <CardHeader>
            <CardTitle>Change password</CardTitle>
            <CardDescription>Use a strong password of at least 8 characters.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void changePassword(e)} className="max-w-lg space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="pw-current" className="text-xs font-medium text-muted-foreground">
                  Current password
                </label>
                <Input
                  id="pw-current"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="pw-new" className="text-xs font-medium text-muted-foreground">
                  New password
                </label>
                <Input
                  id="pw-new"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              {pwError && <ErrorState title="Password change failed" message={pwError} />}
              {pwMessage && <p className="text-xs text-success">{pwMessage}</p>}
              <Button type="submit" variant="secondary">
                Update password
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Active sessions</CardTitle>
          <CardDescription>Revoke any session you no longer recognize.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {sessionsQuery.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : sessionsQuery.isError ? (
            <ErrorState message="Could not load active sessions." />
          ) : (sessionsQuery.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No active sessions returned.</p>
          ) : (
            (sessionsQuery.data ?? []).map((sess) => (
              <div
                key={sess.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-border bg-surface-secondary px-3 py-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate font-mono text-foreground">
                    {sess.userAgent ?? 'Browser session'}
                  </p>
                  <p className="text-muted-foreground">
                    {sess.ipAddress ?? 'Unknown IP'} · Expires{' '}
                    {new Date(sess.expiresAt).toLocaleString()}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void revokeSession(sess.token)}
                >
                  Revoke
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card className="border-danger/50">
        <CardHeader>
          <CardTitle>Delete account</CardTitle>
          <CardDescription>
            Permanently deletes your account, connected repositories, indexed graphs, contracts, and
            conversation history.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="destructive" onClick={() => setDeleteOpen(true)}>
            Delete account
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete your account?"
        description="This permanently removes your account and all associated repositories, snapshots, graphs, contracts, and conversations. This cannot be undone."
        confirmLabel="Delete account"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}
