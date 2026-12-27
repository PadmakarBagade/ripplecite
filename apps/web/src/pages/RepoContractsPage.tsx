import { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  GitBranch,
  Link2,
  Lock,
  ShieldAlert,
  TrendingUp,
  Undo2,
  XCircle,
} from 'lucide-react';
import type {
  BacktestRunDto,
  ContractDetailDto,
  ContractResultDto,
  ContractResultStatus,
  ContractSummaryDto,
  SnapshotOption,
  UnresolvedLinkCandidate,
  WhatIfChangeType,
} from '@ripplecite/shared';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge, type StatusBadgeVariant } from '../components/StatusBadge';
import { useToastStore } from '../stores/toast-store';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: 'include', ...init });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

function contractStatusBadge(status: ContractResultStatus): {
  variant: StatusBadgeVariant;
  label: string;
} {
  switch (status) {
    case 'protected_item_touched':
      return { variant: 'danger', label: 'Protected item touched' };
    case 'planned_not_found':
      return { variant: 'warning', label: 'Planned, not found' };
    case 'unplanned_change':
      return { variant: 'warning', label: 'Unplanned change' };
    case 'possibly_missed':
      return { variant: 'unconfirmed', label: 'Possibly missed' };
    case 'handled':
    default:
      return { variant: 'success', label: 'Handled' };
  }
}

export function RepoContractsPage() {
  const { id: repoId = '' } = useParams();
  const queryClient = useQueryClient();
  const toast = useToastStore((s) => s.push);

  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [baseSnapshotId, setBaseSnapshotId] = useState('');
  const [plannedKey, setPlannedKey] = useState('');
  const [plannedChangeType, setPlannedChangeType] = useState<WhatIfChangeType>('body');
  const [protectedKey, setProtectedKey] = useState('');
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
  const [headSnapshotId, setHeadSnapshotId] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const snapshotsQuery = useQuery({
    queryKey: ['repo-snapshots', repoId],
    enabled: Boolean(repoId),
    queryFn: () =>
      fetchJson<{ snapshots: SnapshotOption[] }>(`/api/v1/repositories/${repoId}/snapshots`),
  });

  const contractsQuery = useQuery({
    queryKey: ['contracts', repoId],
    enabled: Boolean(repoId),
    queryFn: () =>
      fetchJson<{ contracts: ContractSummaryDto[] }>(`/api/v1/repositories/${repoId}/contracts`),
  });

  const activeContractId = selectedContractId ?? contractsQuery.data?.contracts[0]?.id ?? null;

  const contractDetailQuery = useQuery({
    queryKey: ['contract', activeContractId],
    enabled: Boolean(activeContractId),
    queryFn: () => fetchJson<ContractDetailDto>(`/api/v1/contracts/${activeContractId}`),
  });

  const unresolvedQuery = useQuery({
    queryKey: ['unresolved-links', repoId],
    enabled: Boolean(repoId),
    queryFn: () =>
      fetchJson<{ links: UnresolvedLinkCandidate[] }>(
        `/api/v1/repositories/${repoId}/unresolved-links`,
      ),
  });

  const backtestsQuery = useQuery({
    queryKey: ['backtests', repoId],
    enabled: Boolean(repoId),
    queryFn: () =>
      fetchJson<{ runs: BacktestRunDto[] }>(`/api/v1/repositories/${repoId}/backtests`),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const items: Array<{
        role: 'planned' | 'protected';
        nodeKey: string;
        changeType?: WhatIfChangeType;
      }> = [];
      if (plannedKey.trim()) {
        items.push({ role: 'planned', nodeKey: plannedKey.trim(), changeType: plannedChangeType });
      }
      if (protectedKey.trim()) {
        items.push({ role: 'protected', nodeKey: protectedKey.trim() });
      }
      return fetchJson<ContractDetailDto>(`/api/v1/repositories/${repoId}/contracts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          ...(goal.trim() ? { goal: goal.trim() } : {}),
          baseSnapshotId,
          items,
        }),
      });
    },
    onSuccess: (created) => {
      setSelectedContractId(created.id);
      setTitle('');
      setGoal('');
      setPlannedKey('');
      setProtectedKey('');
      void queryClient.invalidateQueries({ queryKey: ['contracts', repoId] });
      toast({ tone: 'success', title: 'Draft Change Contract created' });
    },
    onError: (err: unknown) => {
      toast({
        tone: 'danger',
        title: 'Failed to create contract',
        description: err instanceof Error ? err.message : 'Unable to create contract',
      });
    },
  });

  const freezeMutation = useMutation({
    mutationFn: (contractId: string) =>
      fetchJson<ContractDetailDto>(`/api/v1/contracts/${contractId}/freeze`, { method: 'POST' }),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['contract', updated.id] });
      void queryClient.invalidateQueries({ queryKey: ['contracts', repoId] });
      toast({ tone: 'success', title: 'Contract frozen (immutable)' });
    },
    onError: (err: unknown) => {
      toast({
        tone: 'danger',
        title: 'Freeze failed',
        description: err instanceof Error ? err.message : 'Unable to freeze contract',
      });
    },
  });

  const versionMutation = useMutation({
    mutationFn: (contractId: string) =>
      fetchJson<ContractDetailDto>(`/api/v1/contracts/${contractId}/version`, { method: 'POST' }),
    onSuccess: (created) => {
      setSelectedContractId(created.id);
      void queryClient.invalidateQueries({ queryKey: ['contracts', repoId] });
      toast({ tone: 'success', title: `Created draft v${created.version}` });
    },
  });

  const reconcileMutation = useMutation({
    mutationFn: (contractId: string) =>
      fetchJson<ContractDetailDto>(`/api/v1/contracts/${contractId}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ headSnapshotId }),
      }),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['contract', updated.id] });
      toast({ tone: 'success', title: 'Reconciliation complete' });
    },
    onError: (err: unknown) => {
      toast({
        tone: 'danger',
        title: 'Reconciliation failed',
        description: err instanceof Error ? err.message : 'Unable to reconcile',
      });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: (params: { resultId: string; note: string }) =>
      fetchJson<ContractResultDto>(`/api/v1/contract-results/${params.resultId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewNote: params.note }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['contract', activeContractId] });
      toast({ tone: 'success', title: 'Saved review note (original status kept)' });
    },
  });

  const decisionMutation = useMutation({
    mutationFn: (params: { candidate: UnresolvedLinkCandidate; decision: 'confirm' | 'reject' }) =>
      fetchJson(`/api/v1/repositories/${repoId}/edge-decisions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceKey: params.candidate.sourceKey,
          targetKey: params.candidate.targetKey,
          kind: params.candidate.kind,
          decision: params.decision,
          sourceHash: params.candidate.sourceHash,
          targetHash: params.candidate.targetHash,
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['unresolved-links', repoId] });
      toast({ tone: 'success', title: 'Link decision saved' });
    },
  });

  const undoDecisionMutation = useMutation({
    mutationFn: (candidate: UnresolvedLinkCandidate) =>
      fetchJson(`/api/v1/repositories/${repoId}/edge-decisions`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceKey: candidate.sourceKey,
          targetKey: candidate.targetKey,
          kind: candidate.kind,
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['unresolved-links', repoId] });
      toast({ tone: 'success', title: 'Link decision removed' });
    },
  });

  const backtestMutation = useMutation({
    mutationFn: () =>
      fetchJson<BacktestRunDto>(`/api/v1/repositories/${repoId}/backtests`, { method: 'POST' }),
    onSuccess: (run) => {
      void queryClient.invalidateQueries({ queryKey: ['backtests', repoId] });
      toast({
        tone: run.status === 'not_enough_history' ? 'warning' : 'success',
        title:
          run.status === 'not_enough_history'
            ? 'Not enough history for Trust Score'
            : 'Trust Score backtest queued',
      });
    },
  });

  const resultColumns: DataTableColumn<ContractResultDto>[] = useMemo(
    () => [
      {
        id: 'status',
        header: 'Status',
        sortValue: (r) => r.status,
        cell: (r) => {
          const b = contractStatusBadge(r.status);
          return <StatusBadge variant={b.variant} label={b.label} />;
        },
      },
      {
        id: 'node',
        header: 'Item',
        sortValue: (r) => r.nodeKey,
        cell: (r) => <span className="font-mono text-xs text-foreground">{r.nodeKey}</span>,
      },
      {
        id: 'notes',
        header: 'Evidence & Notes',
        cell: (r) => (
          <div className="space-y-1 text-xs text-muted-foreground">
            {r.notes.map((n, i) => (
              <p key={i}>{n}</p>
            ))}
            {r.reviewNote && (
              <p className="text-foreground">
                Reviewed, no change needed: <span className="italic">{r.reviewNote}</span>
              </p>
            )}
            {r.status === 'possibly_missed' && !r.reviewNote && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  placeholder="Required review note..."
                  value={reviewNotes[r.id] ?? ''}
                  onChange={(e) => setReviewNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                  className="rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1 text-xs text-foreground"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={(reviewNotes[r.id] ?? '').trim().length < 3}
                  onClick={() =>
                    reviewMutation.mutate({
                      resultId: r.id,
                      note: (reviewNotes[r.id] ?? '').trim(),
                    })
                  }
                >
                  Save note
                </Button>
              </div>
            )}
          </div>
        ),
      },
    ],
    [reviewNotes, reviewMutation],
  );

  if (contractsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (contractsQuery.isError) {
    return (
      <ErrorState
        title="Unable to load Change Contracts"
        message={
          contractsQuery.error instanceof Error
            ? contractsQuery.error.message
            : 'Database or authentication is required.'
        }
      />
    );
  }

  const snapshots = snapshotsQuery.data?.snapshots ?? [];
  const active = contractDetailQuery.data;
  const unresolvedLinks = unresolvedQuery.data?.links ?? [];
  const latestBacktest = backtestsQuery.data?.runs[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Phase 7A: Create Draft Contract */}
      <Card className="space-y-4 p-4">
        <div className="flex items-center gap-2">
          <FileCheck2 className="h-4 w-4 text-brand-text" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">Create Change Contract</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Title</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Add MFA to login flow"
              className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-3 py-1.5 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Base snapshot</span>
            <select
              value={baseSnapshotId}
              onChange={(e) => setBaseSnapshotId(e.target.value)}
              className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 font-mono text-xs text-foreground"
            >
              <option value="">Select base snapshot...</option>
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.commitSha.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs text-muted-foreground">Goal (optional)</span>
            <input
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Describe the intended change without touching protected items"
              className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-3 py-1.5 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Planned change node key</span>
            <input
              type="text"
              value={plannedKey}
              onChange={(e) => setPlannedKey(e.target.value)}
              placeholder="sym:src/auth.ts#login"
              className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-3 py-1.5 font-mono text-xs text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Protected item node key</span>
            <input
              type="text"
              value={protectedKey}
              onChange={(e) => setProtectedKey(e.target.value)}
              placeholder="sym:src/billing.ts#charge"
              className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-3 py-1.5 font-mono text-xs text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Planned change type</span>
            <select
              value={plannedChangeType}
              onChange={(e) => setPlannedChangeType(e.target.value as WhatIfChangeType)}
              className="w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 text-xs text-foreground"
            >
              <option value="body">Body changed</option>
              <option value="signature">Signature changed</option>
              <option value="rename">Rename</option>
              <option value="delete">Delete</option>
            </select>
          </label>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={
            !title.trim() ||
            !baseSnapshotId ||
            (!plannedKey.trim() && !protectedKey.trim()) ||
            createMutation.isPending
          }
          onClick={() => createMutation.mutate()}
        >
          {createMutation.isPending ? 'Creating...' : 'Create draft contract'}
        </Button>
      </Card>

      {/* Active Contract Details & Reconciliation */}
      {!active ? (
        <EmptyState
          icon={<FileCheck2 className="h-5 w-5" />}
          title="No Change Contracts yet"
          description="Create a draft contract with planned changes and protected items, freeze it immutably, then reconcile against a head snapshot."
        />
      ) : (
        <Card className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {active.title} <span className="font-mono text-xs">v{active.version}</span>
                </h3>
                <StatusBadge
                  variant={active.status === 'frozen' ? 'brand' : 'neutral'}
                  label={active.status === 'frozen' ? 'Frozen' : 'Draft'}
                />
              </div>
              {active.goal && <p className="text-xs text-muted-foreground">{active.goal}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {active.status === 'draft' && (
                <Button
                  type="button"
                  size="sm"
                  disabled={freezeMutation.isPending}
                  onClick={() => freezeMutation.mutate(active.id)}
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Freeze contract</span>
                </Button>
              )}
              {active.status === 'frozen' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={versionMutation.isPending}
                  onClick={() => versionMutation.mutate(active.id)}
                >
                  <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New version</span>
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => window.open(`/api/v1/contracts/${active.id}/export`, '_blank')}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export .md</span>
              </Button>
            </div>
          </div>

          {active.protectedWarnings.length > 0 && (
            <div className="space-y-1 rounded-[var(--radius-control)] border border-warning/60 bg-surface-secondary p-3 text-xs text-warning">
              <div className="flex items-center gap-1.5 font-medium">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                <span>Protected item warnings</span>
              </div>
              {active.protectedWarnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </div>
          )}

          {active.status === 'frozen' && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={headSnapshotId}
                onChange={(e) => setHeadSnapshotId(e.target.value)}
                aria-label="Select head snapshot"
                className="rounded-[var(--radius-control)] border border-border bg-surface-secondary px-2 py-1.5 font-mono text-xs text-foreground"
              >
                <option value="">Select head snapshot to reconcile...</option>
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.commitSha.slice(0, 8)}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                disabled={!headSnapshotId || reconcileMutation.isPending}
                onClick={() => reconcileMutation.mutate(active.id)}
              >
                {reconcileMutation.isPending ? 'Reconciling...' : 'Reconcile'}
              </Button>
            </div>
          )}

          <DataTable
            columns={resultColumns}
            rows={active.results}
            rowKey={(r) => r.id}
            emptyState={
              <p className="py-4 text-center text-xs text-muted-foreground">
                Freeze the contract and reconcile against a head snapshot to view statuses.
              </p>
            }
          />
        </Card>
      )}

      {/* Phase 7B: Human-Confirmed Links & Trust Score */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3 p-4">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-brand-text" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">
              Unresolved & Dynamic Link Review
            </h2>
          </div>
          {unresolvedLinks.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No unresolved or heuristic candidate links pending review.
            </p>
          ) : (
            <ul className="space-y-2">
              {unresolvedLinks.slice(0, 15).map((c) => (
                <li
                  key={`${c.sourceKey}|${c.kind}|${c.targetKey}`}
                  className="space-y-2 rounded-[var(--radius-control)] border border-border bg-surface-secondary p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-foreground">
                      {c.sourceKey} —[{c.kind}]→ {c.targetKey}
                    </span>
                    <StatusBadge
                      variant={
                        c.existingDecision?.stale
                          ? 'warning'
                          : c.existingDecision?.decision === 'confirm'
                            ? 'user_confirmed'
                            : c.confidence === 'ai_inferred'
                              ? 'ai_inferred'
                              : 'heuristic'
                      }
                      label={
                        c.existingDecision?.stale
                          ? 'Stale — review again'
                          : c.existingDecision?.decision === 'confirm'
                            ? 'User-confirmed'
                            : c.confidence
                      }
                    />
                  </div>
                  <p className="text-muted-foreground">{c.reason}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => decisionMutation.mutate({ candidate: c, decision: 'confirm' })}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Confirm</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => decisionMutation.mutate({ candidate: c, decision: 'reject' })}
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reject</span>
                    </Button>
                    {c.existingDecision && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => undoDecisionMutation.mutate(c)}
                      >
                        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Undo</span>
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-brand-text" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">Trust Score (Backtest)</h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={backtestMutation.isPending}
              onClick={() => backtestMutation.mutate()}
            >
              {backtestMutation.isPending ? 'Running...' : 'Run backtest'}
            </Button>
          </div>
          {!latestBacktest ? (
            <p className="text-xs text-muted-foreground">
              Run an on-demand backtest over up to 50 recent non-merge commits (2–12 supported
              files) using parent snapshots only.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <StatusBadge
                  variant={latestBacktest.status === 'completed' ? 'brand' : 'warning'}
                  label={
                    latestBacktest.status === 'not_enough_history'
                      ? 'Not enough history'
                      : latestBacktest.status
                  }
                />
                <span className="font-mono text-muted-foreground">
                  Sample: {latestBacktest.sampleSize} commits
                </span>
              </div>
              {latestBacktest.precision !== null && latestBacktest.recall !== null && (
                <p className="font-mono text-foreground">
                  Precision: {(latestBacktest.precision * 100).toFixed(1)}% · Recall:{' '}
                  {(latestBacktest.recall * 100).toFixed(1)}%
                </p>
              )}
              {latestBacktest.errorMessage && (
                <p className="text-muted-foreground">{latestBacktest.errorMessage}</p>
              )}
              <p className="text-muted-foreground">{latestBacktest.caveat}</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
