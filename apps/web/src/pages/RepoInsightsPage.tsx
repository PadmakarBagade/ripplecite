import { useMemo } from 'react';
import { useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lightbulb } from 'lucide-react';
import type { InsightFindingDto, InsightsSummary } from '@ripplecite/shared';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { CodeRef } from '../components/CodeRef';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { useToastStore } from '../stores/toast-store';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export function RepoInsightsPage() {
  const { id: repoId = '' } = useParams();
  const queryClient = useQueryClient();
  const toast = useToastStore((s) => s.push);

  const insightsQuery = useQuery({
    queryKey: ['insights', repoId],
    enabled: Boolean(repoId),
    queryFn: () => fetchJson<InsightsSummary>(`/api/v1/repositories/${repoId}/insights`),
  });

  const dismissMutation = useMutation({
    mutationFn: (params: { findingId: string; dismissed: boolean }) =>
      fetchJson(`/api/v1/findings/${params.findingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dismissed: params.dismissed }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['insights', repoId] });
      toast({ tone: 'success', title: 'Updated finding status' });
    },
  });

  const columns: DataTableColumn<InsightFindingDto>[] = useMemo(
    () => [
      {
        id: 'rule',
        header: 'Rule (Heuristic)',
        sortValue: (f) => f.rule,
        cell: (f) => (
          <div className="space-y-1">
            <StatusBadge
              variant={
                f.dismissedAt ? 'neutral' : f.severity === 'medium' ? 'warning' : 'heuristic'
              }
              label={f.rule}
            />
          </div>
        ),
      },
      {
        id: 'location',
        header: 'Location',
        sortValue: (f) => f.path,
        cell: (f) => (
          <CodeRef path={f.path} {...(f.startLine !== null ? { startLine: f.startLine } : {})} />
        ),
      },
      {
        id: 'details',
        header: 'Message & Why It May Be Wrong',
        cell: (f) => (
          <div className="space-y-0.5 text-xs">
            <p className="text-foreground">{f.message}</p>
            <p className="text-muted-foreground">{f.rationale}</p>
          </div>
        ),
      },
      {
        id: 'action',
        header: 'Action',
        cell: (f) => (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => dismissMutation.mutate({ findingId: f.id, dismissed: !f.dismissedAt })}
          >
            {f.dismissedAt ? 'Restore' : 'Dismiss'}
          </Button>
        ),
      },
    ],
    [dismissMutation],
  );

  if (insightsQuery.isLoading) return <Skeleton className="h-48 w-full" />;
  if (insightsQuery.isError) {
    return (
      <ErrorState
        title="Unable to load insights"
        message={insightsQuery.error instanceof Error ? insightsQuery.error.message : 'Error'}
      />
    );
  }

  const data = insightsQuery.data;
  if (!data?.snapshotId) {
    return (
      <EmptyState
        icon={<Lightbulb className="h-5 w-5" />}
        title="Insights require a published snapshot"
        description="Index the repository to compute heuristic code insights, cycles, duplicates, and frameworks."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Health indicator" value={`${data.healthScore}/100`} />
        <StatCard label="Circular deps" value={data.circularDependencies.length} />
        <StatCard label="TODO / FIXME" value={data.todoCount} />
        <StatCard label="Duplicate blocks" value={data.duplicateBlockCount} />
      </div>

      <Card className="space-y-2 p-4 text-xs">
        <div className="font-medium text-foreground">Formula & Caveat</div>
        <p className="font-mono text-muted-foreground">{data.healthFormula}</p>
        <p className="text-muted-foreground">
          Every finding below is a heuristic indicator, never a verified vulnerability.
        </p>
        {data.frameworks.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {data.frameworks.map((fw) => (
              <StatusBadge
                key={fw.name}
                variant="brand"
                label={`${fw.name} (${fw.evidenceFile})`}
              />
            ))}
          </div>
        )}
      </Card>

      <DataTable
        columns={columns}
        rows={data.findings}
        rowKey={(f) => f.id}
        emptyState={
          <p className="py-6 text-center text-xs text-muted-foreground">
            No heuristic findings reported for this snapshot.
          </p>
        }
      />
    </div>
  );
}
