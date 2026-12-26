import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { dashboardResponseSchema, type DashboardResponse } from '@ripplecite/shared';
import {
  Clock,
  FileCode2,
  FolderGit2,
  GitCompareArrows,
  LayoutDashboard,
  MessageSquare,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { StatusBadge } from '../components/StatusBadge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { ApiError, apiFetch } from '../lib/api-client';

export function DashboardPage() {
  const query = useQuery<DashboardResponse>({
    queryKey: ['dashboard'],
    queryFn: async () =>
      dashboardResponseSchema.parse(await apiFetch<unknown>('/api/v1/dashboard')),
    retry: false,
  });

  if (query.isError) {
    const err = query.error;
    const apiErr = err instanceof ApiError ? err : null;
    return (
      <div className="space-y-6">
        <PageHeader
          title="Overview"
          description="Connected repositories, indexing activity, language distribution, and recent impact reports."
          actions={
            <Button asChild>
              <Link to="/app/repos/new">Connect repository</Link>
            </Button>
          }
        />
        <ErrorState
          title={
            apiErr?.status === 401
              ? 'Sign in to view your overview'
              : apiErr?.status === 503
                ? 'Database not configured'
                : 'Could not load overview'
          }
          message={err instanceof Error ? err.message : 'Unexpected error'}
          {...(apiErr?.requestId ? { requestId: apiErr.requestId } : {})}
          onRetry={() => void query.refetch()}
        />
        {apiErr?.status === 401 && (
          <Button asChild>
            <Link to="/login">Sign in</Link>
          </Button>
        )}
      </div>
    );
  }

  const data = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Connected repositories, indexing activity, language distribution, and recent impact reports."
        actions={
          <Button asChild>
            <Link to="/app/repos/new">Connect repository</Link>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Connected repositories"
          value={data?.counts.repositories ?? 0}
          icon={<FolderGit2 className="h-4 w-4" />}
          loading={query.isLoading}
        />
        <StatCard
          label="Indexed files"
          value={data?.counts.indexedFiles ?? 0}
          icon={<FileCode2 className="h-4 w-4" />}
          loading={query.isLoading}
        />
        <StatCard
          label="Lines analyzed"
          value={data?.counts.linesAnalyzed ?? 0}
          icon={<LayoutDashboard className="h-4 w-4" />}
          loading={query.isLoading}
        />
        <StatCard
          label="Last indexing"
          value={
            data?.counts.lastIndexedAt
              ? new Date(data.counts.lastIndexedAt).toLocaleDateString()
              : 'Never'
          }
          icon={<Clock className="h-4 w-4" />}
          loading={query.isLoading}
        />
      </div>

      {data && data.counts.repositories === 0 ? (
        <EmptyState
          icon={<FolderGit2 className="h-5 w-5" />}
          title="No repositories connected yet"
          description="Connect a GitHub App or paste a public repository URL to index your first codebase."
          action={
            <Button asChild>
              <Link to="/app/repos/new">Connect repository</Link>
            </Button>
          }
        />
      ) : (
        data && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Recent repositories</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.recentRepositories.map((repo) => (
                  <Link
                    key={repo.id}
                    to={`/app/repos/${repo.id}`}
                    className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-border bg-surface-secondary px-3 py-2 text-sm hover:border-border-strong"
                  >
                    <span className="truncate font-mono text-xs text-foreground">
                      {repo.fullName}
                    </span>
                    <StatusBadge variant="neutral" label={repo.status} />
                  </Link>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Language distribution</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.languageDistribution.length === 0 ? (
                  <p className="text-muted-foreground">No files indexed yet.</p>
                ) : (
                  data.languageDistribution.map((lang) => (
                    <div key={lang.language} className="flex items-center justify-between gap-2">
                      <span className="font-mono text-foreground">{lang.language}</span>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {lang.files} files · {lang.lines} lines
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center gap-2">
                <MessageSquare className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <CardTitle>Recent conversations</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.recentConversations.length === 0 ? (
                  <p className="text-muted-foreground">No conversations yet.</p>
                ) : (
                  data.recentConversations.map((conv) => (
                    <div key={conv.id} className="truncate text-foreground">
                      {conv.title}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center gap-2">
                <GitCompareArrows className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <CardTitle>Recent impact reports</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.recentImpactReports.length === 0 ? (
                  <p className="text-muted-foreground">No impact reports yet.</p>
                ) : (
                  data.recentImpactReports.map((rep) => (
                    <div key={rep.id} className="flex items-center justify-between">
                      <span className="font-mono text-muted-foreground">{rep.id.slice(0, 8)}</span>
                      <StatusBadge variant="neutral" label={rep.priority ?? 'unranked'} />
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        )
      )}
    </div>
  );
}
