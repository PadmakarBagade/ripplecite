import { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Download, GitCompareArrows, Play, ShieldAlert } from 'lucide-react';
import type {
  FindingType,
  GraphDiffResponse,
  ImpactItemDto,
  ImpactReportDetail,
  ImpactReportSummary,
  SnapshotOption,
  WhatIfChangeType,
} from '@ripplecite/shared';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { CodeRef } from '../components/CodeRef';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatCard } from '../components/StatCard';
import { StatusBadge, type StatusBadgeVariant } from '../components/StatusBadge';
import { useToastStore } from '../stores/toast-store';

function findingBadge(
  finding: FindingType,
  depth: number,
): {
  variant: StatusBadgeVariant;
  label: string;
} {
  switch (finding) {
    case 'verified_failing_test':
      return { variant: 'danger', label: 'CI failing (not proof)' };
    case 'potential_behavioral':
      return { variant: 'warning', label: 'Potential behavioral' };
    case 'user_confirmed':
      return { variant: 'user_confirmed', label: 'User-confirmed' };
    case 'inferred':
      return { variant: 'unconfirmed', label: 'Inferred (unconfirmed)' };
    case 'confirmed_structural':
    default:
      return depth === 1
        ? { variant: 'direct', label: 'Confirmed structural' }
        : { variant: 'indirect', label: `Confirmed indirect (d${depth})` };
  }
}

function priorityVariant(priority: string): StatusBadgeVariant {
  if (priority === 'high') return 'danger';
  if (priority === 'medium') return 'warning';
  return 'neutral';
}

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

export function RepoImpactPage() {
  const { id: repoId = '' } = useParams();
  const queryClient = useQueryClient();
  const toast = useToastStore((s) => s.push);

  const [nodeKey, setNodeKey] = useState('');
  const [changeType, setChangeType] = useState<WhatIfChangeType>('signature');
  const [maxDepth, setMaxDepth] = useState(4);
  const [requiredParamDelta, setRequiredParamDelta] = useState(1);

  const [baseSnapshotId, setBaseSnapshotId] = useState('');
  const [headSnapshotId, setHeadSnapshotId] = useState('');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const reportsQuery = useQuery({
    queryKey: ['impact-reports', repoId],
    enabled: Boolean(repoId),
    queryFn: () =>
      fetchJson<{ reports: ImpactReportSummary[] }>(
        `/api/v1/repositories/${repoId}/impact-reports`,
      ),
  });

  const snapshotsQuery = useQuery({
    queryKey: ['repo-snapshots', repoId],
    enabled: Boolean(repoId),
    queryFn: () =>
      fetchJson<{ snapshots: SnapshotOption[] }>(`/api/v1/repositories/${repoId}/snapshots`),
  });

  const activeReportId = selectedReportId ?? reportsQuery.data?.reports[0]?.id ?? null;

  const reportDetailQuery = useQuery({
    queryKey: ['impact-report', activeReportId],
    enabled: Boolean(activeReportId),
    queryFn: () => fetchJson<ImpactReportDetail>(`/api/v1/impact-reports/${activeReportId}`),
  });

  const graphDiffQuery = useQuery({
    queryKey: ['impact-graph-diff', activeReportId],
    enabled: Boolean(activeReportId && reportDetailQuery.data?.comparisonId),
    queryFn: () =>
      fetchJson<GraphDiffResponse>(`/api/v1/impact-reports/${activeReportId}/graph-diff`),
  });

  const whatIfMutation = useMutation({
    mutationFn: () =>
      fetchJson<ImpactReportDetail>(`/api/v1/repositories/${repoId}/impact/what-if`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeKey: nodeKey.trim(),
          changeType,
          maxDepth,
          signatureDelta:
            changeType === 'signature' && requiredParamDelta > 0
              ? { requiredParamDelta }
              : undefined,
        }),
      }),
    onSuccess: (report) => {
      setSelectedReportId(report.id);
      void queryClient.invalidateQueries({ queryKey: ['impact-reports', repoId] });
      toast({ tone: 'success', title: 'What-if analysis complete' });
    },
    onError: (err: unknown) => {
      toast({
        tone: 'danger',
        title: 'What-if analysis failed',
        description: err instanceof Error ? err.message : 'Unable to run what-if',
      });
    },
  });

  const compareMutation = useMutation({
    mutationFn: () =>
      fetchJson<ImpactReportDetail>(`/api/v1/repositories/${repoId}/comparisons`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseSnapshotId,
          headSnapshotId,
          maxDepth,
          trigger: 'manual',
        }),
      }),
    onSuccess: (report) => {
      setSelectedReportId(report.id);
      void queryClient.invalidateQueries({ queryKey: ['impact-reports', repoId] });
      toast({ tone: 'success', title: 'Snapshot comparison complete' });
    },
    onError: (err: unknown) => {
      toast({
        tone: 'danger',
        title: 'Comparison failed',
        description: err instanceof Error ? err.message : 'Unable to compare snapshots',
      });
    },
  });

  const columns: DataTableColumn<ImpactItemDto>[] = useMemo(
    () => [
      {
        id: 'finding',
        header: 'Finding',
        sortValue: (row) => row.findingType,
        cell: (row) => {
          const badge = findingBadge(row.findingType, row.depth);
          return <StatusBadge variant={badge.variant} label={badge.label} depth={row.depth} />;
        },
      },
      {
        id: 'target',
        header: 'Potentially Affected',
        sortValue: (row) => row.targetSymbolName ?? row.targetNodeKey,
        cell: (row) => (
          <div className="space-y-0.5">
            <div className="font-mono text-xs text-foreground">
              {row.targetSymbolName ?? row.targetNodeKey}
            </div>
            {row.targetFilePath && (
              <CodeRef
                path={row.targetFilePath}
                {...(typeof row.evidence.startLine === 'number'
                  ? { startLine: row.evidence.startLine }
                  : {})}
              />
            )}
          </div>
        ),
      },
      {
        id: 'depth',
        header: 'Depth',
        sortValue: (row) => row.depth,
        cell: (row) => <span className="font-mono text-xs tabular-nums">{row.depth}</span>,
      },
      {
        id: 'reason',
        header: 'Evidence & Reason',
        cell: (row) => <p className="max-w-md text-xs text-muted-foreground">{row.reason}</p>,
      },
    ],
    [],
  );

  const report = reportDetailQuery.data;
  const snapshots = snapshotsQuery.data?.snapshots ?? [];

  if (reportsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (reportsQuery.isError) {
    return (
      <ErrorState
        title="Unable to load impact reports"
        message={
          reportsQuery.error instanceof Error
            ? reportsQuery.error.message
            : 'Database or authentication is required.'
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-4">
          <div className="flex items-center gap-2">
            <Play className="h-4 w-4 text-brand-text" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">Manual What-If Analysis</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs text-muted-foreground">Node key (file or symbol)</span>
              <input
                type="text"
                value={nodeKey}
                onChange={(e) => setNodeKey(e.target.value)}
                placeholder="e.g. sym:src/auth.ts#authenticateUser"
                className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-3 py-1.5 font-mono text-xs text-foreground placeholder:text-muted-foreground"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Change type</span>
              <select
                value={changeType}
                onChange={(e) => setChangeType(e.target.value as WhatIfChangeType)}
                className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 text-xs text-foreground"
              >
                <option value="signature">Signature changed</option>
                <option value="body">Body changed</option>
                <option value="rename">Rename</option>
                <option value="delete">Delete</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Max depth (1–8)</span>
              <input
                type="number"
                min={1}
                max={8}
                value={maxDepth}
                onChange={(e) => setMaxDepth(Math.max(1, Math.min(8, Number(e.target.value) || 4)))}
                className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 font-mono text-xs text-foreground"
              />
            </label>
            {changeType === 'signature' && (
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs text-muted-foreground">Added required parameters</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={requiredParamDelta}
                  onChange={(e) => setRequiredParamDelta(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 font-mono text-xs text-foreground"
                />
              </label>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            disabled={!nodeKey.trim() || whatIfMutation.isPending}
            onClick={() => whatIfMutation.mutate()}
          >
            {whatIfMutation.isPending ? 'Analyzing...' : 'Run what-if'}
          </Button>
        </Card>

        <Card className="space-y-4 p-4">
          <div className="flex items-center gap-2">
            <GitCompareArrows className="h-4 w-4 text-brand-text" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">Compare Snapshots</h2>
          </div>
          {snapshots.length < 2 ? (
            <p className="text-xs text-muted-foreground">
              Index at least two snapshots (base and head) to run a commit-to-commit graph diff.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Base snapshot</span>
                <select
                  value={baseSnapshotId}
                  onChange={(e) => setBaseSnapshotId(e.target.value)}
                  className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 font-mono text-xs text-foreground"
                >
                  <option value="">Select base...</option>
                  {snapshots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.commitSha.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Head snapshot</span>
                <select
                  value={headSnapshotId}
                  onChange={(e) => setHeadSnapshotId(e.target.value)}
                  className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 font-mono text-xs text-foreground"
                >
                  <option value="">Select head...</option>
                  {snapshots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.commitSha.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="sm:col-span-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={!baseSnapshotId || !headSnapshotId || compareMutation.isPending}
                  onClick={() => compareMutation.mutate()}
                >
                  {compareMutation.isPending ? 'Comparing...' : 'Compare snapshots'}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      {!report ? (
        <EmptyState
          icon={<GitCompareArrows className="h-5 w-5" />}
          title="No impact reports yet"
          description="Run a manual what-if analysis or compare two snapshots to inspect potential impact paths with evidence."
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <StatusBadge
                variant={priorityVariant(report.priority)}
                label={`Priority: ${report.priority.toUpperCase()} (${report.summary.priorityScore})`}
              />
              <span className="font-mono text-xs text-muted-foreground">
                Report {report.id.slice(0, 8)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {(reportsQuery.data?.reports.length ?? 0) > 1 && (
                <select
                  value={activeReportId ?? ''}
                  onChange={(e) => setSelectedReportId(e.target.value)}
                  aria-label="Select impact report"
                  className="rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 font-mono text-xs text-foreground"
                >
                  {reportsQuery.data?.reports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id.slice(0, 8)} · {r.priority}
                    </option>
                  ))}
                </select>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  window.open(`/api/v1/impact-reports/${report.id}/export`, '_blank');
                }}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export .md</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard label="Changed files" value={report.summary.changedFiles} />
            <StatCard label="Changed symbols" value={report.summary.changedSymbols} />
            <StatCard label="Direct" value={report.summary.direct} />
            <StatCard label="Indirect" value={report.summary.indirect} />
            <StatCard label="Behavioral" value={report.summary.behavioral} />
            <StatCard label="Unconfirmed" value={report.summary.unconfirmed} />
          </div>

          <Card className="space-y-2 p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <ShieldAlert className="h-4 w-4 text-warning" aria-hidden="true" />
              <span>Review Priority Formula & Analysis Limits</span>
            </div>
            <p className="font-mono text-xs text-muted-foreground">{report.summary.formula}</p>
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span>Max depth: {report.limits.maxDepth}</span>
              <span>
                Truncated:{' '}
                {report.limits.truncatedByDepth
                  ? `yes (${report.limits.truncatedCount} edges)`
                  : 'no'}
              </span>
              <span>CI: {report.limits.ciStatus === 'verified' ? 'verified' : 'not verified'}</span>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
              <span>{report.limits.ciNote}</span>
            </p>
          </Card>

          <DataTable
            columns={columns}
            rows={report.impactItems}
            rowKey={(row) => `${row.targetNodeKey}:${row.findingType}`}
            emptyState={
              <p className="py-6 text-center text-xs text-muted-foreground">
                No impacted dependents were found within depth {report.limits.maxDepth}.
              </p>
            }
          />

          {graphDiffQuery.data &&
            (graphDiffQuery.data.addedEdges.length > 0 ||
              graphDiffQuery.data.removedEdges.length > 0) && (
              <Card className="space-y-3 p-4">
                <h3 className="text-sm font-semibold text-foreground">Before / After Graph Diff</h3>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <h4 className="mb-2 text-xs font-medium text-success">
                      Added edges ({graphDiffQuery.data.addedEdges.length})
                    </h4>
                    <ul className="space-y-1 font-mono text-xs text-muted-foreground">
                      {graphDiffQuery.data.addedEdges.slice(0, 25).map((e, idx) => (
                        <li key={`${e.sourceKey}-${e.targetKey}-${idx}`}>
                          + {e.sourceKey} —[{e.kind}]→ {e.targetKey}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="mb-2 text-xs font-medium text-danger">
                      Removed edges ({graphDiffQuery.data.removedEdges.length})
                    </h4>
                    <ul className="space-y-1 font-mono text-xs text-muted-foreground">
                      {graphDiffQuery.data.removedEdges.slice(0, 25).map((e, idx) => (
                        <li key={`${e.sourceKey}-${e.targetKey}-${idx}`}>
                          - {e.sourceKey} —[{e.kind}]→ {e.targetKey}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </Card>
            )}
        </div>
      )}
    </div>
  );
}
