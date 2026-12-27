import { createHash } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { BacktestRunDto, EdgeDecisionDto, EdgeDecisionValue } from '@ripplecite/shared';
import { TRUST_SCORE_CAVEAT } from '@ripplecite/analyzer';
import type { Database } from '../../db/client.js';
import {
  backtestRuns,
  edgeDecisions,
  graphEdges,
  graphNodes,
  repositories,
  snapshots,
} from '../../db/schema/index.js';

export interface CandidateEdgeRow {
  sourceKey: string;
  targetKey: string;
  kind: string;
  reason: string;
  confidence: 'heuristic' | 'ai_inferred';
  sourceHash: string;
  targetHash: string;
}

export interface StoredEdgeDecisionRow {
  id: string;
  repositoryId: string;
  userId: string;
  sourceKey: string;
  targetKey: string;
  kind: string;
  decision: EdgeDecisionValue;
  sourceHash: string;
  targetHash: string;
  note: string | null;
  stale: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface TrustRepository {
  getRepositoryForUser(
    userId: string,
    repositoryId: string,
  ): Promise<{ id: string; currentSnapshotId: string | null } | null>;
  getSnapshotMeta(
    snapshotId: string,
  ): Promise<{ id: string; commitSha: string; analyzerVersion: string } | null>;
  listCandidateEdges(snapshotId: string): Promise<CandidateEdgeRow[]>;
  listEdgeDecisions(userId: string, repositoryId: string): Promise<StoredEdgeDecisionRow[]>;
  upsertEdgeDecision(input: {
    repositoryId: string;
    userId: string;
    sourceKey: string;
    targetKey: string;
    kind: string;
    decision: EdgeDecisionValue;
    sourceHash: string;
    targetHash: string;
    note: string | null;
  }): Promise<StoredEdgeDecisionRow>;
  deleteEdgeDecision(input: {
    repositoryId: string;
    userId: string;
    sourceKey: string;
    targetKey: string;
    kind: string;
  }): Promise<boolean>;
  listBacktestRuns(repositoryId: string): Promise<BacktestRunDto[]>;
  countPublishedSnapshots(repositoryId: string): Promise<number>;
  createBacktestRun(input: {
    repositoryId: string;
    commitSha: string;
    analyzerVersion: string;
    sampleSize: number;
    precision: number | null;
    recall: number | null;
    dateRange: Record<string, unknown>;
    status: BacktestRunDto['status'];
    errorMessage: string | null;
  }): Promise<BacktestRunDto>;
}

function hashStableKey(label: string): string {
  return createHash('sha256').update(label).digest('hex').slice(0, 16);
}

export function toEdgeDecisionDto(row: StoredEdgeDecisionRow): EdgeDecisionDto {
  return {
    id: row.id,
    repositoryId: row.repositoryId,
    userId: row.userId,
    sourceKey: row.sourceKey,
    targetKey: row.targetKey,
    kind: row.kind,
    decision: row.decision,
    sourceHash: row.sourceHash,
    targetHash: row.targetHash,
    note: row.note,
    stale: row.stale,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createDrizzleTrustRepository(db: Database): TrustRepository {
  return {
    async getRepositoryForUser(userId, repositoryId) {
      const [row] = await db
        .select({
          id: repositories.id,
          currentSnapshotId: repositories.currentSnapshotId,
        })
        .from(repositories)
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      return row ?? null;
    },

    async getSnapshotMeta(snapshotId) {
      const [row] = await db
        .select({
          id: snapshots.id,
          commitSha: snapshots.commitSha,
          analyzerVersion: snapshots.analyzerVersion,
        })
        .from(snapshots)
        .where(eq(snapshots.id, snapshotId))
        .limit(1);
      return row ?? null;
    },

    async listCandidateEdges(snapshotId) {
      const nodes = await db
        .select({ id: graphNodes.id, stableKey: graphNodes.stableKey, label: graphNodes.label })
        .from(graphNodes)
        .where(eq(graphNodes.snapshotId, snapshotId));
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      const edges = await db
        .select()
        .from(graphEdges)
        .where(
          and(
            eq(graphEdges.snapshotId, snapshotId),
            inArray(graphEdges.confidence, ['heuristic', 'ai_inferred']),
          ),
        )
        .limit(100);

      return edges
        .map((e) => {
          const src = nodeById.get(e.sourceId);
          const tgt = nodeById.get(e.targetId);
          if (!src || !tgt) return null;
          return {
            sourceKey: src.stableKey,
            targetKey: tgt.stableKey,
            kind: e.kind,
            reason: e.reason ?? 'Unresolved or dynamic reference candidate.',
            confidence: e.confidence as 'heuristic' | 'ai_inferred',
            sourceHash: hashStableKey(`${src.stableKey}:${src.label}`),
            targetHash: hashStableKey(`${tgt.stableKey}:${tgt.label}`),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    },

    async listEdgeDecisions(userId, repositoryId) {
      const rows = await db
        .select()
        .from(edgeDecisions)
        .where(and(eq(edgeDecisions.repositoryId, repositoryId), eq(edgeDecisions.userId, userId)))
        .orderBy(desc(edgeDecisions.updatedAt));
      return rows.map((r) => ({ ...r, decision: r.decision as EdgeDecisionValue }));
    },

    async upsertEdgeDecision(input) {
      const [existing] = await db
        .select()
        .from(edgeDecisions)
        .where(
          and(
            eq(edgeDecisions.repositoryId, input.repositoryId),
            eq(edgeDecisions.userId, input.userId),
            eq(edgeDecisions.sourceKey, input.sourceKey),
            eq(edgeDecisions.targetKey, input.targetKey),
            eq(edgeDecisions.kind, input.kind),
          ),
        )
        .limit(1);

      if (existing) {
        const [updated] = await db
          .update(edgeDecisions)
          .set({
            decision: input.decision,
            sourceHash: input.sourceHash,
            targetHash: input.targetHash,
            note: input.note,
            stale: false,
            updatedAt: new Date(),
          })
          .where(eq(edgeDecisions.id, existing.id))
          .returning();
        return { ...updated!, decision: updated!.decision as EdgeDecisionValue };
      }

      const [inserted] = await db
        .insert(edgeDecisions)
        .values({
          repositoryId: input.repositoryId,
          userId: input.userId,
          sourceKey: input.sourceKey,
          targetKey: input.targetKey,
          kind: input.kind,
          decision: input.decision,
          sourceHash: input.sourceHash,
          targetHash: input.targetHash,
          note: input.note,
          stale: false,
        })
        .returning();
      return { ...inserted!, decision: inserted!.decision as EdgeDecisionValue };
    },

    async deleteEdgeDecision(input) {
      const deleted = await db
        .delete(edgeDecisions)
        .where(
          and(
            eq(edgeDecisions.repositoryId, input.repositoryId),
            eq(edgeDecisions.userId, input.userId),
            eq(edgeDecisions.sourceKey, input.sourceKey),
            eq(edgeDecisions.targetKey, input.targetKey),
            eq(edgeDecisions.kind, input.kind),
          ),
        )
        .returning({ id: edgeDecisions.id });
      return deleted.length > 0;
    },

    async listBacktestRuns(repositoryId) {
      const rows = await db
        .select()
        .from(backtestRuns)
        .where(eq(backtestRuns.repositoryId, repositoryId))
        .orderBy(desc(backtestRuns.createdAt))
        .limit(20);
      return rows.map((r) => ({
        id: r.id,
        repositoryId: r.repositoryId,
        commitSha: r.commitSha,
        analyzerVersion: r.analyzerVersion,
        sampleSize: r.sampleSize,
        precision: r.precision !== null ? Number(r.precision) : null,
        recall: r.recall !== null ? Number(r.recall) : null,
        dateRange: r.dateRange,
        status: r.status as BacktestRunDto['status'],
        errorMessage: r.errorMessage,
        caveat: TRUST_SCORE_CAVEAT,
        createdAt: r.createdAt.toISOString(),
      }));
    },

    async countPublishedSnapshots(repositoryId) {
      const rows = await db
        .select({ id: snapshots.id })
        .from(snapshots)
        .where(and(eq(snapshots.repositoryId, repositoryId), eq(snapshots.status, 'published')));
      return rows.length;
    },

    async createBacktestRun(input) {
      const [row] = await db
        .insert(backtestRuns)
        .values({
          repositoryId: input.repositoryId,
          commitSha: input.commitSha,
          analyzerVersion: input.analyzerVersion,
          sampleSize: input.sampleSize,
          precision: input.precision !== null ? String(input.precision) : null,
          recall: input.recall !== null ? String(input.recall) : null,
          dateRange: input.dateRange,
          status: input.status,
          errorMessage: input.errorMessage,
        })
        .returning();
      return {
        id: row!.id,
        repositoryId: row!.repositoryId,
        commitSha: row!.commitSha,
        analyzerVersion: row!.analyzerVersion,
        sampleSize: row!.sampleSize,
        precision: row!.precision !== null ? Number(row!.precision) : null,
        recall: row!.recall !== null ? Number(row!.recall) : null,
        dateRange: row!.dateRange,
        status: row!.status as BacktestRunDto['status'],
        errorMessage: row!.errorMessage,
        caveat: TRUST_SCORE_CAVEAT,
        createdAt: row!.createdAt.toISOString(),
      };
    },
  };
}

