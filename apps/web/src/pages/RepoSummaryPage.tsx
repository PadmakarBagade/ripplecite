import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  coverageReportSchema,
  indexJobSummarySchema,
  jobsListResponseSchema,
  repositorySummarySchema,
  triggerSyncResponseSchema,
  type CoverageReport,
  type IndexJobSummary,
  type RepositorySummary,
} from '@ripplecite/shared';
import { RefreshCw, ShieldAlert, Trash2, XCircle } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CoverageMeter } from '../components/CoverageMeter';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { ApiError, apiFetch } from '../lib/api-client';
import { toast } from '../stores/toast-store';

export function RepoSummaryPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [liveJob, setLiveJob] = useState<IndexJobSummary | null>(null);

  const query = useQuery<RepositorySummary>({
    queryKey: ['repository', id],
    queryFn: async () =>
      repositorySummarySchema.parse(await apiFetch<unknown>(`/api/v1/repositories/${id}`)),
    enabled: Boolean(id),
    retry: false,
  });

  const jobsQuery = useQuery<{ items: IndexJobSummary[] }>({
    queryKey: ['repository-jobs', id],
    queryFn: async () =>
      jobsListResponseSchema.parse(await apiFetch<unknown>(`/api/v1/repositories/${id}/jobs`)),
    enabled: Boolean(id) && query.isSuccess,
    retry: false,
  });

  const coverageQuery = useQuery<CoverageReport>({
    queryKey: ['repository-coverage', id],
    queryFn: async () =>
      coverageReportSchema.parse(await apiFetch<unknown>(`/api/v1/repositories/${id}/coverage`)),
    enabled: Boolean(id) && Boolean(query.data?.currentSnapshotId),
    retry: false,
  });

  const latestJob = liveJob ?? jobsQuery.data?.items[0] ?? null;
  const activeJobId =
    latestJob && (latestJob.status === 'pending' || latestJob.status === 'processing')
      ? latestJob.id
      : null;

  // Subscribe to Server-Sent Events while a job is active (SPEC §6).
  useEffect(() => {
    if (!activeJobId) return;
    const es = new EventSource(`/api/v1/jobs/${encodeURIComponent(activeJobId)}/events`, {
      withCredentials: true,
    });

    es.addEventListener('progress', (event) => {
      try {
        const parsed = indexJobSummarySchema.parse(JSON.parse((event as MessageEvent).data));
        setLiveJob(parsed);
        if (
          parsed.status === 'completed' ||
          parsed.status === 'failed' ||
          parsed.status === 'cancelled'
        ) {
          es.close();
          void queryClient.invalidateQueries({ queryKey: ['repository', id] });
          void queryClient.invalidateQueries({ queryKey: ['repository-jobs', id] });
          void queryClient.invalidateQueries({ queryKey: ['repository-coverage', id] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        }
      } catch {
        // Ignore malformed SSE frames.
      }
    });

    es.onerror = () => {
      es.close();
    };

    return () => {
      es.close();
    };
  }, [activeJobId, id, queryClient]);

  const syncMutation = useMutation({
    mutationFn: async () =>
      triggerSyncResponseSchema.parse(
        await apiFetch<unknown>(`/api/v1/repositories/${id}/sync`, { method: 'POST' }),
      ),
    onSuccess: (res) => {
      setLiveJob(res.job);
      void queryClient.invalidateQueries({ queryKey: ['repository-jobs', id] });
      toast({ tone: 'info', title: 'Indexing started' });
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Could not start indexing',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (jobId: string) =>
      triggerSyncResponseSchema.parse(
        await apiFetch<unknown>(`/api/v1/jobs/${jobId}/cancel`, { method: 'POST' }),
      ),
    onSuccess: (res) => {
      setLiveJob(res.job);
      void queryClient.invalidateQueries({ queryKey: ['repository-jobs', id] });
      toast({ tone: 'warning', title: 'Indexing cancelled' });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => apiFetch<void>(`/api/v1/repositories/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast({ tone: 'info', title: 'Repository removed' });
      void navigate('/app');
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Could not remove repository',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  if (query.isLoading) {
    return <Skeleton className="h-48 w-full" />;
  }

  if (query.isError) {
    const apiErr = query.error instanceof ApiError ? query.error : null;
    return (
      <ErrorState
        title={apiErr?.status === 404 ? 'Repository not found' : 'Could not load repository'}
        message={query.error instanceof Error ? query.error.message : 'Request failed.'}
        {...(apiErr?.requestId ? { requestId: apiErr.requestId } : {})}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const repo = query.data;
  if (!repo) return null;

  const coverage = coverageQuery.data;
  const displayedJob = liveJob ?? jobsQuery.data?.items[0] ?? null;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-wrap items-start justify-between gap-3 sm:flex-row">
          <div className="space-y-1">
            <CardTitle className="font-mono text-lg">{repo.fullName}</CardTitle>
            <CardDescription>
              Tracking branch{' '}
              <code className="font-mono text-foreground">{repo.trackedBranch}</code> (default:{' '}
              <code className="font-mono">{repo.defaultBranch}</code>)
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge variant="neutral" label={repo.isPrivate ? 'Private' : 'Public'} />
            <StatusBadge
              variant={
                repo.status === 'ready'
                  ? 'success'
                  : repo.status === 'suspended' || repo.status === 'removed'
                    ? 'danger'
                    : 'warning'
              }
              label={repo.status}
            />
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={syncMutation.isPending || activeJobId !== null}
              onClick={() => syncMutation.mutate()}
            >
              <RefreshCw
                className={
                  syncMutation.isPending || activeJobId !== null
                    ? 'h-3.5 w-3.5 animate-spin'
                    : 'h-3.5 w-3.5'
                }
                aria-hidden="true"
              />
              <span>{repo.currentSnapshotId ? 'Re-index repository' : 'Index repository'}</span>
            </Button>
            {activeJobId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(activeJobId)}
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cancel job</span>
              </Button>
            )}
          </div>
          <Button type="button" variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Remove repository</span>
          </Button>
        </CardContent>
      </Card>

      {displayedJob && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm">Latest indexing job</CardTitle>
              <CardDescription className="font-mono text-xs">
                Stage: {displayedJob.stage ?? 'queued'} · {displayedJob.progress}%
                {displayedJob.commitSha ? ` · ${displayedJob.commitSha.slice(0, 7)}` : ''}
              </CardDescription>
            </div>
            <StatusBadge
              variant={
                displayedJob.status === 'completed'
                  ? 'success'
                  : displayedJob.status === 'failed'
                    ? 'danger'
                    : displayedJob.status === 'cancelled'
                      ? 'warning'
                      : 'brand'
              }
              label={displayedJob.status}
            />
          </CardHeader>
          <CardContent className="space-y-2">
            <div
              role="progressbar"
              aria-label="Indexing progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={displayedJob.progress}
              className="h-2 w-full overflow-hidden rounded-[var(--radius-control)] border border-border bg-surface-secondary"
            >
              <div
                style={{ width: `${displayedJob.progress}%` }}
                className="h-full bg-brand transition-all duration-150"
              />
            </div>
            {displayedJob.errorMessage && (
              <p className="text-xs text-danger">{displayedJob.errorMessage}</p>
            )}
          </CardContent>
        </Card>
      )}

      {coverage && (
        <>
          <CoverageMeter
            segments={[
              { label: 'Deep', count: coverage.filesBySupportLevel.deep, tone: 'deep' },
              {
                label: 'Structural',
                count: coverage.filesBySupportLevel.structural,
                tone: 'structural',
              },
              { label: 'Basic', count: coverage.filesBySupportLevel.basic, tone: 'basic' },
              { label: 'Skipped', count: coverage.skippedFiles.length, tone: 'skipped' },
            ]}
          />

          {coverage.redactions.length > 0 && (
            <Card>
              <CardHeader className="flex-row items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-warning" aria-hidden="true" />
                <CardTitle className="text-sm">
                  Redacted secrets ({coverage.redactions.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs text-muted-foreground">
                {coverage.redactions.slice(0, 20).map((r, idx) => (
                  <div key={`${r.path}-${r.line}-${idx}`} className="font-mono">
                    {r.path}:{r.line} ({r.rule})
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Remove ${repo.fullName}?`}
        description="This deletes the repository record and cascades all indexed files, symbols, graph edges, chunks, embeddings, reports, and contracts."
        confirmLabel="Remove repository"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}
