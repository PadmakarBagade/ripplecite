import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositorySummarySchema, type RepositorySummary } from '@ripplecite/shared';
import { Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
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

  const query = useQuery<RepositorySummary>({
    queryKey: ['repository', id],
    queryFn: async () =>
      repositorySummarySchema.parse(await apiFetch<unknown>(`/api/v1/repositories/${id}`)),
    enabled: Boolean(id),
    retry: false,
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
        <CardContent className="space-y-4">
          <p className="rounded-[var(--radius-control)] border border-dashed border-border bg-surface-secondary p-3 text-xs text-muted-foreground">
            Indexing pipeline, coverage meter, detected frameworks, entry points, and re-index
            controls activate in Phase 4.
          </p>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Remove repository</span>
            </Button>
          </div>
        </CardContent>
      </Card>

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
