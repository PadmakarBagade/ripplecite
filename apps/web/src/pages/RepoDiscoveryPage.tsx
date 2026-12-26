import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  githubDiscoveredReposListSchema,
  githubInstallationsListSchema,
  githubInstallUrlSchema,
  githubStatusSchema,
  parsePublicGitHubRepoUrl,
  repositorySummarySchema,
  type GitHubDiscoveredRepo,
  type GitHubInstallationResponse,
  type GitHubStatusResponse,
} from '@ripplecite/shared';
import { ExternalLink, FolderGit2, GitBranch, Search } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { ApiError, apiFetch } from '../lib/api-client';
import { toast } from '../stores/toast-store';

export function RepoDiscoveryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [publicUrl, setPublicUrl] = useState('');
  const [trackedBranch, setTrackedBranch] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const statusQuery = useQuery<GitHubStatusResponse>({
    queryKey: ['github-status'],
    queryFn: async () => githubStatusSchema.parse(await apiFetch<unknown>('/api/v1/github/status')),
    retry: false,
  });

  const installationsQuery = useQuery<{ items: GitHubInstallationResponse[] }>({
    queryKey: ['github-installations'],
    queryFn: async () =>
      githubInstallationsListSchema.parse(await apiFetch<unknown>('/api/v1/github/installations')),
    retry: false,
  });

  const discoveredQuery = useQuery({
    queryKey: ['github-repos', search, page],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), perPage: '20' });
      if (search.trim()) params.set('search', search.trim());
      return githubDiscoveredReposListSchema.parse(
        await apiFetch<unknown>(`/api/v1/github/repositories?${params.toString()}`),
      );
    },
    enabled: (installationsQuery.data?.items.length ?? 0) > 0,
    retry: false,
  });

  // Handle GitHub App setup callback safely — backend verifies user access before linking.
  const callbackInstallationId = searchParams.get('installation_id');
  useEffect(() => {
    if (!callbackInstallationId) return;
    let cancelled = false;
    void apiFetch<unknown>(
      `/api/v1/github/setup?installation_id=${encodeURIComponent(callbackInstallationId)}`,
    )
      .then(() => {
        if (cancelled) return;
        toast({ tone: 'success', title: 'GitHub installation linked' });
        void queryClient.invalidateQueries({ queryKey: ['github-installations'] });
        void queryClient.invalidateQueries({ queryKey: ['github-repos'] });
        const next = new URLSearchParams(searchParams);
        next.delete('installation_id');
        next.delete('setup_action');
        setSearchParams(next, { replace: true });
      })
      .catch((err) => {
        if (cancelled) return;
        toast({
          tone: 'danger',
          title: 'Could not verify GitHub installation',
          description: err instanceof Error ? err.message : 'Access denied',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [callbackInstallationId, queryClient, searchParams, setSearchParams]);

  const importPublicMutation = useMutation({
    mutationFn: async () =>
      repositorySummarySchema.parse(
        await apiFetch<unknown>('/api/v1/repositories', {
          method: 'POST',
          body: JSON.stringify({
            source: 'public_url',
            url: publicUrl.trim(),
            ...(trackedBranch.trim() ? { trackedBranch: trackedBranch.trim() } : {}),
          }),
        }),
      ),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast({ tone: 'success', title: `Connected ${created.fullName}` });
      void navigate(`/app/repos/${created.id}`);
    },
    onError: (err) => {
      setUrlError(err instanceof Error ? err.message : 'Import failed.');
    },
  });

  const importInstallationRepoMutation = useMutation({
    mutationFn: async (repo: GitHubDiscoveredRepo) => {
      if (!repo.installationId) {
        throw new Error('Missing installation reference for this repository.');
      }
      return repositorySummarySchema.parse(
        await apiFetch<unknown>('/api/v1/repositories', {
          method: 'POST',
          body: JSON.stringify({
            source: 'installation',
            installationRecordId: repo.installationId,
            fullName: repo.fullName,
          }),
        }),
      );
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['github-repos'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast({ tone: 'success', title: `Connected ${created.fullName}` });
      void navigate(`/app/repos/${created.id}`);
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Import failed',
        description: err instanceof Error ? err.message : 'Could not import repository.',
      });
    },
  });

  const onInstallClick = async () => {
    try {
      const { url } = githubInstallUrlSchema.parse(
        await apiFetch<unknown>('/api/v1/github/install-url'),
      );
      window.location.assign(url);
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'GitHub App unavailable',
        description: err instanceof Error ? err.message : 'Not configured.',
      });
    }
  };

  const onPublicSubmit = (event: FormEvent) => {
    event.preventDefault();
    setUrlError(null);
    if (!parsePublicGitHubRepoUrl(publicUrl)) {
      setUrlError('Only https://github.com/{owner}/{repo} URLs are allowed.');
      return;
    }
    importPublicMutation.mutate();
  };

  const status = statusQuery.data;
  const installations = installationsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connect a repository"
        description="Import a public GitHub repository URL or browse repositories authorized through your GitHub App."
      />

      <Card>
        <CardHeader>
          <CardTitle>Import a public GitHub repository</CardTitle>
          <CardDescription>
            Paste an exact <code className="font-mono">https://github.com/owner/repo</code> URL.
            Size limits are pre-checked before connecting.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onPublicSubmit} className="max-w-2xl space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <div className="space-y-1.5">
                <label
                  htmlFor="public-repo-url"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Repository URL
                </label>
                <Input
                  id="public-repo-url"
                  type="url"
                  required
                  value={publicUrl}
                  onChange={(e) => setPublicUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="public-repo-branch"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Branch (optional)
                </label>
                <Input
                  id="public-repo-branch"
                  value={trackedBranch}
                  onChange={(e) => setTrackedBranch(e.target.value)}
                  placeholder="Default branch"
                />
              </div>
            </div>
            {urlError && <ErrorState title="Could not import repository" message={urlError} />}
            <Button type="submit" disabled={importPublicMutation.isPending}>
              {importPublicMutation.isPending ? 'Checking repository…' : 'Import public URL'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle>GitHub App installations</CardTitle>
            <CardDescription>
              Grant read-only access to private and organization repositories.
            </CardDescription>
          </div>
          {status?.appConfigured && (
            <Button type="button" variant="outline" onClick={() => void onInstallClick()}>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>Install GitHub App</span>
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {statusQuery.isLoading ? (
            <Skeleton className="h-20 w-full" />
          ) : !status?.appConfigured ? (
            <EmptyState
              icon={<FolderGit2 className="h-5 w-5" />}
              title="GitHub App not configured"
              description="Set GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET, and GITHUB_APP_PRIVATE_KEY (see docs/GITHUB_APP_SETUP.md) to connect private repositories. Public URL import works without an installation."
            />
          ) : installationsQuery.isError ? (
            <ErrorState
              title="Could not load installations"
              message={
                installationsQuery.error instanceof ApiError &&
                installationsQuery.error.status === 401
                  ? 'Sign in to view your GitHub installations.'
                  : installationsQuery.error instanceof Error
                    ? installationsQuery.error.message
                    : 'Request failed.'
              }
            />
          ) : installations.length === 0 ? (
            <EmptyState
              icon={<FolderGit2 className="h-5 w-5" />}
              title="No installations linked yet"
              description="Sign in with GitHub and install the Ripplecite GitHub App to browse your authorized repositories."
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {installations.map((inst) => (
                  <StatusBadge
                    key={inst.id}
                    variant={inst.status === 'active' ? 'success' : 'warning'}
                    label={`${inst.accountLogin} (${inst.status})`}
                  />
                ))}
              </div>

              <div className="relative max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter repositories…"
                  aria-label="Filter GitHub repositories"
                  className="pl-9"
                />
              </div>

              {discoveredQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : discoveredQuery.isError ? (
                <ErrorState
                  title="Could not list GitHub repositories"
                  message={
                    discoveredQuery.error instanceof Error
                      ? discoveredQuery.error.message
                      : 'Request failed.'
                  }
                />
              ) : (discoveredQuery.data?.items.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">No matching repositories found.</p>
              ) : (
                <div className="space-y-2">
                  {discoveredQuery.data?.items.map((repo) => (
                    <div
                      key={repo.githubRepoId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-border bg-surface-secondary px-4 py-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-mono text-sm text-foreground">
                            {repo.fullName}
                          </span>
                          <StatusBadge
                            variant="neutral"
                            label={repo.isPrivate ? 'Private' : 'Public'}
                          />
                          {repo.exceedsLimit && (
                            <StatusBadge variant="warning" label="Exceeds size limit" />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1 font-mono">
                            <GitBranch className="h-3 w-3" aria-hidden="true" />
                            {repo.defaultBranch}
                          </span>
                          <span>~{Math.max(1, Math.round(repo.sizeKb / 1024))} MB</span>
                          {repo.language && <span>{repo.language}</span>}
                        </div>
                      </div>

                      {repo.alreadyConnected ? (
                        <Button asChild variant="outline" size="sm">
                          <Link to="/app">Connected</Link>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          disabled={repo.exceedsLimit || importInstallationRepoMutation.isPending}
                          onClick={() => importInstallationRepoMutation.mutate(repo)}
                        >
                          Import
                        </Button>
                      )}
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
                    <span>
                      Page {page} · {discoveredQuery.data?.totalCount ?? 0} total
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page * 20 >= (discoveredQuery.data?.totalCount ?? 0)}
                        onClick={() => setPage((p) => p + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
