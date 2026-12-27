import {
  analyzeImpact,
  computeGraphDiff,
  renderImpactReportMarkdown,
  whatIfToChangedItem,
  type CiTestFailure,
} from '@ripplecite/analyzer';
import type {
  CreateComparisonRequest,
  GraphDiffResponse,
  ImpactReportDetail,
  ImpactReportSummary,
  SnapshotOption,
  WhatIfRequest,
} from '@ripplecite/shared';
import type { ImpactRepository, StoredReportRow } from './repository.js';

function toSummaryDto(row: StoredReportRow): ImpactReportSummary {
  return {
    id: row.id,
    repositoryId: row.repositoryId,
    comparisonId: row.comparisonId,
    whatIfInput: row.whatIfInput,
    summary: row.summary,
    limits: row.limits,
    priority: row.priority,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface ImpactService {
  listSnapshots(userId: string, repositoryId: string): Promise<SnapshotOption[] | null>;
  runWhatIf(
    userId: string,
    repositoryId: string,
    input: WhatIfRequest,
  ): Promise<ImpactReportDetail | { error: 'NOT_FOUND' | 'NO_SNAPSHOT' | 'NODE_NOT_FOUND' }>;
  createComparison(
    userId: string,
    repositoryId: string,
    input: CreateComparisonRequest,
  ): Promise<ImpactReportDetail | { error: 'NOT_FOUND' | 'SNAPSHOT_NOT_FOUND' }>;
  listReports(userId: string, repositoryId: string): Promise<ImpactReportSummary[] | null>;
  getReport(userId: string, reportId: string): Promise<ImpactReportDetail | null>;
  getGraphDiff(userId: string, reportId: string): Promise<GraphDiffResponse | null>;
  exportReportMarkdown(userId: string, reportId: string): Promise<string | null>;
}

export function createImpactService(repo: ImpactRepository): ImpactService {
  return {
    async listSnapshots(userId, repositoryId) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return null;
      return repo.listSnapshots(repositoryId);
    },

    async runWhatIf(userId, repositoryId, input) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return { error: 'NOT_FOUND' };
      if (!owned.currentSnapshotId) return { error: 'NO_SNAPSHOT' };

      const graph = await repo.loadSnapshotGraph(owned.currentSnapshotId);
      const exists = graph.nodes.some((n) => n.stableKey === input.nodeKey);
      if (!exists) return { error: 'NODE_NOT_FOUND' };

      const changed = whatIfToChangedItem(graph, input.nodeKey, input.changeType, {
        newName: input.newName,
        signatureDelta: input.signatureDelta,
      });

      const result = analyzeImpact({
        baseGraph: graph,
        changedItems: [changed],
        maxDepth: input.maxDepth,
        signatureDeltaByKey: input.signatureDelta
          ? { [input.nodeKey]: input.signatureDelta }
          : undefined,
      });

      const stored = await repo.createImpactReport({
        repositoryId,
        comparisonId: null,
        whatIfInput: input as unknown as Record<string, unknown>,
        summary: result.summary,
        limits: result.limits,
        priority: result.priority,
        changed: result.changedItems,
        impacts: result.impactItems,
      });

      return {
        ...toSummaryDto(stored),
        changedItems: result.changedItems,
        impactItems: result.impactItems,
        ciResults: [],
      };
    },

    async createComparison(userId, repositoryId, input) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return { error: 'NOT_FOUND' };

      const [baseMeta, headMeta] = await Promise.all([
        repo.getSnapshotMeta(repositoryId, input.baseSnapshotId),
        repo.getSnapshotMeta(repositoryId, input.headSnapshotId),
      ]);
      if (!baseMeta || !headMeta) return { error: 'SNAPSHOT_NOT_FOUND' };

      const [baseGraph, headGraph, ciRows] = await Promise.all([
        repo.loadSnapshotGraph(baseMeta.id),
        repo.loadSnapshotGraph(headMeta.id),
        repo.getCiResultsForCommit(repositoryId, headMeta.commitSha),
      ]);

      const ciFailures: CiTestFailure[] = ciRows
        .filter((c) => c.conclusion === 'failure' || c.conclusion === 'timed_out')
        .map((c) => ({
          checkName: c.checkName,
          testFilePath: null,
          message: `Check conclusion: ${c.conclusion ?? 'failure'}`,
        }));

      const result = analyzeImpact({
        baseGraph,
        headGraph,
        maxDepth: input.maxDepth,
        ciFailures,
      });

      const comparison = await repo.createComparison({
        repositoryId,
        baseSnapshotId: baseMeta.id,
        headSnapshotId: headMeta.id,
        trigger: input.trigger,
        status: 'completed',
      });

      const stored = await repo.createImpactReport({
        repositoryId,
        comparisonId: comparison.id,
        whatIfInput: null,
        summary: result.summary,
        limits: result.limits,
        priority: result.priority,
        changed: result.changedItems,
        impacts: result.impactItems,
      });

      return {
        ...toSummaryDto(stored),
        changedItems: result.changedItems,
        impactItems: result.impactItems,
        ciResults: ciRows,
      };
    },

    async listReports(userId, repositoryId) {
      const owned = await repo.getRepositoryForUser(userId, repositoryId);
      if (!owned) return null;
      const rows = await repo.listImpactReports(repositoryId);
      return rows.map(toSummaryDto);
    },

    async getReport(userId, reportId) {
      const row = await repo.getImpactReportForUser(userId, reportId);
      if (!row) return null;
      const [changed, impacts] = await Promise.all([
        repo.getReportChangedItems(row.id),
        repo.getReportImpactItems(row.id),
      ]);
      return {
        ...toSummaryDto(row),
        changedItems: changed,
        impactItems: impacts,
        ciResults: [],
      };
    },

    async getGraphDiff(userId, reportId) {
      const row = await repo.getImpactReportForUser(userId, reportId);
      if (!row) return null;
      if (!row.comparisonId) {
        return {
          reportId: row.id,
          baseSnapshotId: null,
          headSnapshotId: null,
          addedEdges: [],
          removedEdges: [],
        };
      }
      const comparison = await repo.getComparison(row.comparisonId);
      if (!comparison) {
        return {
          reportId: row.id,
          baseSnapshotId: null,
          headSnapshotId: null,
          addedEdges: [],
          removedEdges: [],
        };
      }
      const [baseGraph, headGraph] = await Promise.all([
        repo.loadSnapshotGraph(comparison.baseSnapshotId),
        repo.loadSnapshotGraph(comparison.headSnapshotId),
      ]);
      const diff = computeGraphDiff(baseGraph, headGraph);
      return {
        reportId: row.id,
        baseSnapshotId: comparison.baseSnapshotId,
        headSnapshotId: comparison.headSnapshotId,
        addedEdges: diff.addedEdges,
        removedEdges: diff.removedEdges,
      };
    },

    async exportReportMarkdown(userId, reportId) {
      const detail = await this.getReport(userId, reportId);
      if (!detail) return null;
      return renderImpactReportMarkdown({
        title: detail.comparisonId
          ? `Impact Comparison Report (${detail.id.slice(0, 8)})`
          : `What-If Impact Report (${detail.id.slice(0, 8)})`,
        priority: detail.priority,
        summary: detail.summary,
        limits: detail.limits,
        changedItems: detail.changedItems,
        impactItems: detail.impactItems,
      });
    },
  };
}
