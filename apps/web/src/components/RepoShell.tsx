import { NavLink, Outlet, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  coverageReportSchema,
  repositorySummarySchema,
  triggerSyncResponseSchema,
  type CoverageReport,
  type RepositorySummary,
} from '@ripplecite/shared';
import { GitBranch, RefreshCw } from 'lucide-react';
import { Button } from './ui/button';
import { apiFetch } from '../lib/api-client';
import { toast } from '../stores/toast-store';
import { cn } from '../lib/utils';

const repoTabs = [
  { segment: '', label: 'Summary', end: true },
  { segment: 'map', label: 'Brain Map', end: false },
  { segment: 'impact', label: 'Impact', end: false },
  { segment: 'contracts', label: 'Contracts', end: false },
  { segment: 'explorer', label: 'Explorer', end: false },
  { segment: 'assistant', label: 'Assistant', end: false },
  { segment: 'docs', label: 'Docs', end: false },
  { segment: 'insights', label: 'Insights', end: false },
] as const;

export function RepoShell() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const basePath = `/app/repos/${encodeURIComponent(id ?? '')}`;

  const repoQuery = useQuery<RepositorySummary>({
    queryKey: ['repository', id],
    queryFn: async () =>
      repositorySummarySchema.parse(await apiFetch<unknown>(`/api/v1/repositories/${id}`)),
    enabled: Boolean(id),
    retry: false,
  });

  const coverageQuery = useQuery<CoverageReport>({
    queryKey: ['repository-coverage', id],
    queryFn: async () =>
      coverageReportSchema.parse(await apiFetch<unknown>(`/api/v1/repositories/${id}/coverage`)),
    enabled: Boolean(id) && Boolean(repoQuery.data?.currentSnapshotId),
    retry: false,
  });

  const syncMutation = useMutation({
    mutationFn: async () =>
      triggerSyncResponseSchema.parse(
        await apiFetch<unknown>(`/api/v1/repositories/${id}/sync`, { method: 'POST' }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['repository-jobs', id] });
      toast({ tone: 'info', title: 'Indexing job queued' });
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Could not start sync',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const repo = repoQuery.data;
  const commitShort = coverageQuery.data?.commitSha?.slice(0, 7);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-border pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-mono text-sm font-medium text-foreground">
              {repo ? repo.fullName : `Repository: ${id}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground">
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {repo ? repo.trackedBranch : '—'}
                {commitShort ? ` @ ${commitShort}` : ''}
              </span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!repo || syncMutation.isPending}
              onClick={() => syncMutation.mutate()}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', syncMutation.isPending && 'animate-spin')}
                aria-hidden="true"
              />
              <span>{syncMutation.isPending ? 'Syncing…' : 'Sync now'}</span>
            </Button>
          </div>
        </div>

        <nav aria-label="Repository sections" className="-mb-3 flex gap-1 overflow-x-auto pb-0">
          {repoTabs.map((tab) => {
            const to = tab.segment ? `${basePath}/${tab.segment}` : basePath;
            return (
              <NavLink
                key={tab.label}
                to={to}
                end={tab.end}
                className={({ isActive }) =>
                  cn(
                    'whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors duration-150',
                    isActive
                      ? 'border-brand text-foreground'
                      : 'border-transparent text-muted-foreground hover:border-border-strong hover:text-foreground',
                  )
                }
              >
                {tab.label}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <Outlet />
    </div>
  );
}
