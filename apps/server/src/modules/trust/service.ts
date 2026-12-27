import {
  ANALYZER_VERSION,
  evaluateEdgeDecisionsStaleness,
  MIN_BACKTEST_COMMITS,
  TRUST_SCORE_CAVEAT,
} from '@ripplecite/analyzer';
import type {
  BacktestRunDto,
  DeleteEdgeDecisionRequest,
  EdgeDecisionDto,
  PutEdgeDecisionRequest,
  UnresolvedLinkCandidate,
} from '@ripplecite/shared';
import { toEdgeDecisionDto, type TrustRepository } from './repository.js';

export interface TrustService {
  listUnresolvedLinks(
    userId: string,
    repositoryId: string,
  ): Promise<UnresolvedLinkCandidate[] | null>;
  putEdgeDecision(
    userId: string,
    repositoryId: string,
    input: PutEdgeDecisionRequest,
  ): Promise<EdgeDecisionDto | null>;
  deleteEdgeDecision(
    userId: string,
    repositoryId: string,
    input: DeleteEdgeDecisionRequest,
  ): Promise<boolean | null>;
  listBacktests(userId: string, repositoryId: string): Promise<BacktestRunDto[] | null>;
  triggerBacktest(
    userId: string,
    repositoryId: string,
  ): Promise<BacktestRunDto | { error: 'NOT_FOUND' | 'NO_SNAPSHOT' }>;
}

export function createTrustService(repo: TrustRepository): TrustService {
  return {
    async listUnresolvedLinks(userId, repositoryId) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return null;
      if (!owned.currentSnapshotId) return [];

      const [candidates, decisions] = await Promise.all([
        repo.listCandidateEdges(owned.currentSnapshotId),
        repo.listEdgeDecisions(userId, repositoryId),
      ]);

      const hashes = new Map<string, string>();
      for (const c of candidates) {
        hashes.set(c.sourceKey, c.sourceHash);
        hashes.set(c.targetKey, c.targetHash);
      }

      const evaluated = evaluateEdgeDecisionsStaleness(decisions, hashes);
      const evalByKey = new Map(
        evaluated.map((e) => [`${e.sourceKey}|${e.kind}|${e.targetKey}`, e]),
      );
      const rawById = new Map(decisions.map((d) => [d.id, d]));

      const visible: UnresolvedLinkCandidate[] = [];
      for (const c of candidates) {
        const match = evalByKey.get(`${c.sourceKey}|${c.kind}|${c.targetKey}`);
        if (match && match.decision === 'reject' && !match.nextStale) {
          // Rejected candidates are not suggested again while hashes match (SPEC §7)
          continue;
        }
        const raw = match ? rawById.get(match.id) : undefined;
        visible.push({
          sourceKey: c.sourceKey,
          targetKey: c.targetKey,
          kind: c.kind,
          reason: c.reason,
          sourceHash: c.sourceHash,
          targetHash: c.targetHash,
          confidence: c.confidence,
          existingDecision: raw ? { ...toEdgeDecisionDto(raw), stale: match!.nextStale } : null,
        });
      }

      return visible;
    },

    async putEdgeDecision(userId, repositoryId, input) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return null;
      const saved = await repo.upsertEdgeDecision({
        repositoryId,
        userId,
        sourceKey: input.sourceKey,
        targetKey: input.targetKey,
        kind: input.kind,
        decision: input.decision,
        sourceHash: input.sourceHash,
        targetHash: input.targetHash,
        note: input.note ?? null,
      });
      return toEdgeDecisionDto(saved);
    },

    async deleteEdgeDecision(userId, repositoryId, input) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return null;
      return repo.deleteEdgeDecision({
        repositoryId,
        userId,
        sourceKey: input.sourceKey,
        targetKey: input.targetKey,
        kind: input.kind,
      });
    },

    async listBacktests(userId, repositoryId) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return null;
      return repo.listBacktestRuns(repositoryId);
    },

    async triggerBacktest(userId, repositoryId) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return { error: 'NOT_FOUND' };
      if (!owned.currentSnapshotId) return { error: 'NO_SNAPSHOT' };

      const meta = await repo.getSnapshotMeta(owned.currentSnapshotId);
      const snapshotCount = await repo.countPublishedSnapshots(repositoryId);

      // Without 20+ parent snapshots stored locally, report honestly as not_enough_history
      if (snapshotCount < MIN_BACKTEST_COMMITS) {
        return repo.createBacktestRun({
          repositoryId,
          commitSha: meta?.commitSha ?? 'unknown',
          analyzerVersion: meta?.analyzerVersion ?? ANALYZER_VERSION,
          sampleSize: snapshotCount,
          precision: null,
          recall: null,
          dateRange: { caveat: TRUST_SCORE_CAVEAT, minRequired: MIN_BACKTEST_COMMITS },
          status: 'not_enough_history',
          errorMessage: `At least ${MIN_BACKTEST_COMMITS} usable non-merge commits (2–12 supported files) with parent snapshots are required.`,
        });
      }

      return repo.createBacktestRun({
        repositoryId,
        commitSha: meta?.commitSha ?? 'unknown',
        analyzerVersion: meta?.analyzerVersion ?? ANALYZER_VERSION,
        sampleSize: snapshotCount,
        precision: null,
        recall: null,
        dateRange: { caveat: TRUST_SCORE_CAVEAT },
        status: 'pending',
        errorMessage: null,
      });
    },
  };
}

