import { and, desc, eq } from 'drizzle-orm';
import type {
  ImpactGraphNode,
  ImpactGraphSnapshot,
  ImpactLimits,
  ImpactReviewPriority,
  ImpactSummary,
  ChangedItem,
  ImpactItem,
} from '@ripplecite/analyzer';
import type { CiResultDto, SnapshotOption } from '@ripplecite/shared';
import type { Database } from '../../db/client.js';
import {
  blobs,
  changedItems,
  ciResults,
  comparisons,
  files,
  graphEdges,
  graphNodes,
  impactItems,
  impactReports,
  repositories,
  snapshots,
  symbols,
} from '../../db/schema/index.js';

export interface StoredReportRow {
  id: string;
  repositoryId: string;
  comparisonId: string | null;
  whatIfInput: Record<string, unknown> | null;
  summary: ImpactSummary;
  limits: ImpactLimits;
  priority: ImpactReviewPriority;
  createdAt: Date;
}

export interface StoredComparisonRow {
  id: string;
  repositoryId: string;
  baseSnapshotId: string;
  headSnapshotId: string;
  trigger: string;
  status: string;
}

export interface ImpactRepository {
  getRepositoryForUser(
    userId: string,
    repositoryId: string,
  ): Promise<{ id: string; currentSnapshotId: string | null; fullName: string } | null>;
  listSnapshots(repositoryId: string): Promise<SnapshotOption[]>;
  getSnapshotMeta(
    repositoryId: string,
    snapshotId: string,
  ): Promise<{ id: string; commitSha: string } | null>;
  loadSnapshotGraph(snapshotId: string): Promise<ImpactGraphSnapshot>;
  getCiResultsForCommit(repositoryId: string, commitSha: string): Promise<CiResultDto[]>;
  createComparison(input: {
    repositoryId: string;
    baseSnapshotId: string;
    headSnapshotId: string;
    trigger: string;
    status: string;
  }): Promise<StoredComparisonRow>;
  getComparison(comparisonId: string): Promise<StoredComparisonRow | null>;
  createImpactReport(input: {
    repositoryId: string;
    comparisonId: string | null;
    whatIfInput: Record<string, unknown> | null;
    summary: ImpactSummary;
    limits: ImpactLimits;
    priority: ImpactReviewPriority;
    changed: ChangedItem[];
    impacts: ImpactItem[];
  }): Promise<StoredReportRow>;
  listImpactReports(repositoryId: string): Promise<StoredReportRow[]>;
  getImpactReportForUser(userId: string, reportId: string): Promise<StoredReportRow | null>;
  getReportChangedItems(reportId: string): Promise<ChangedItem[]>;
  getReportImpactItems(reportId: string): Promise<ImpactItem[]>;
}

export function createDrizzleImpactRepository(db: Database): ImpactRepository {
  return {
    async getRepositoryForUser(userId, repositoryId) {
      const [row] = await db
        .select({
          id: repositories.id,
          currentSnapshotId: repositories.currentSnapshotId,
          fullName: repositories.fullName,
        })
        .from(repositories)
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      return row ?? null;
    },

    async listSnapshots(repositoryId) {
      const rows = await db
        .select({
          id: snapshots.id,
          commitSha: snapshots.commitSha,
          analyzerVersion: snapshots.analyzerVersion,
          status: snapshots.status,
          publishedAt: snapshots.publishedAt,
        })
        .from(snapshots)
        .where(eq(snapshots.repositoryId, repositoryId))
        .orderBy(desc(snapshots.createdAt))
        .limit(20);
      return rows.map((r) => ({
        id: r.id,
        commitSha: r.commitSha,
        analyzerVersion: r.analyzerVersion,
        status: r.status,
        publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
      }));
    },

    async getSnapshotMeta(repositoryId, snapshotId) {
      const [row] = await db
        .select({ id: snapshots.id, commitSha: snapshots.commitSha })
        .from(snapshots)
        .where(and(eq(snapshots.id, snapshotId), eq(snapshots.repositoryId, repositoryId)))
        .limit(1);
      return row ?? null;
    },

    async loadSnapshotGraph(snapshotId) {
      const fileRows = await db
        .select({
          id: files.id,
          path: files.path,
          content: blobs.content,
        })
        .from(files)
        .leftJoin(blobs, eq(blobs.id, files.blobId))
        .where(eq(files.snapshotId, snapshotId));

      const pathByFileId = new Map<string, string>();
      const fileContents: Record<string, string> = {};
      for (const f of fileRows) {
        pathByFileId.set(f.id, f.path);
        if (f.content !== null) {
          fileContents[f.path] = f.content;
        }
      }

      const symRows = await db.select().from(symbols).where(eq(symbols.snapshotId, snapshotId));
      const symById = new Map(symRows.map((s) => [s.id, s]));

      const nodeRows = await db
        .select()
        .from(graphNodes)
        .where(eq(graphNodes.snapshotId, snapshotId));
      const keyById = new Map(nodeRows.map((n) => [n.id, n.stableKey]));

      const nodes: ImpactGraphNode[] = nodeRows.map((n) => {
        const sym = n.symbolId ? symById.get(n.symbolId) : undefined;
        return {
          stableKey: n.stableKey,
          kind: n.kind,
          label: n.label,
          layer: n.layer,
          filePath: n.fileId ? (pathByFileId.get(n.fileId) ?? null) : null,
          symbolName: sym?.name ?? n.label,
          signature: sym?.signature ?? null,
          exported: sym?.exported ?? false,
          startLine: sym?.startLine ?? null,
          endLine: sym?.endLine ?? null,
          metadata: n.metadata,
        };
      });

      const edgeRows = await db
        .select()
        .from(graphEdges)
        .where(eq(graphEdges.snapshotId, snapshotId));

      const edges = edgeRows
        .map((e) => {
          const sourceKey = keyById.get(e.sourceId);
          const targetKey = keyById.get(e.targetId);
          if (!sourceKey || !targetKey) return null;
          return {
            sourceKey,
            targetKey,
            kind: e.kind,
            confidence: e.confidence as ImpactGraphSnapshot['edges'][number]['confidence'],
            evidenceFilePath: e.evidenceFileId
              ? (pathByFileId.get(e.evidenceFileId) ?? null)
              : null,
            startLine: e.startLine,
            endLine: e.endLine,
            reason: e.reason,
          };
        })
        .filter((e): e is NonNullable<typeof e> => e !== null);

      return { nodes, edges, fileContents };
    },

    async getCiResultsForCommit(repositoryId, commitSha) {
      const rows = await db
        .select()
        .from(ciResults)
        .where(and(eq(ciResults.repositoryId, repositoryId), eq(ciResults.commitSha, commitSha)));
      return rows.map((r) => ({
        id: r.id,
        commitSha: r.commitSha,
        checkName: r.checkName,
        conclusion: r.conclusion,
        annotations: r.annotations,
      }));
    },

    async createComparison(input) {
      const [row] = await db
        .insert(comparisons)
        .values({
          repositoryId: input.repositoryId,
          baseSnapshotId: input.baseSnapshotId,
          headSnapshotId: input.headSnapshotId,
          trigger: input.trigger,
          status: input.status,
        })
        .returning();
      return row!;
    },

    async getComparison(comparisonId) {
      const [row] = await db
        .select()
        .from(comparisons)
        .where(eq(comparisons.id, comparisonId))
        .limit(1);
      return row ?? null;
    },

    async createImpactReport(input) {
      const [report] = await db
        .insert(impactReports)
        .values({
          repositoryId: input.repositoryId,
          comparisonId: input.comparisonId,
          whatIfInput: input.whatIfInput,
          summary: input.summary as unknown as Record<string, unknown>,
          limits: input.limits as unknown as Record<string, unknown>,
          priority: input.priority,
        })
        .returning();

      if (input.changed.length > 0) {
        await db.insert(changedItems).values(
          input.changed.map((c) => ({
            reportId: report!.id,
            nodeKey: c.nodeKey,
            changeType: c.changeType,
            evidence: {
              ...c.evidence,
              filePath: c.filePath,
              symbolName: c.symbolName,
            },
          })),
        );
      }

      if (input.impacts.length > 0) {
        await db.insert(impactItems).values(
          input.impacts.map((i) => ({
            reportId: report!.id,
            sourceNodeKey: i.sourceNodeKey,
            targetNodeKey: i.targetNodeKey,
            findingType: i.findingType,
            confidence: i.confidence,
            depth: i.depth,
            paths: i.paths,
            reason: i.reason,
            evidence: {
              ...i.evidence,
              sourceFilePath: i.sourceFilePath,
              sourceSymbolName: i.sourceSymbolName,
              targetFilePath: i.targetFilePath,
              targetSymbolName: i.targetSymbolName,
              targetKind: i.targetKind,
              targetLayer: i.targetLayer,
              changeType: i.changeType,
              edgeKinds: i.edgeKinds,
              behavioralRule: i.behavioralRule,
            },
          })),
        );
      }

      return {
        id: report!.id,
        repositoryId: report!.repositoryId,
        comparisonId: report!.comparisonId,
        whatIfInput: report!.whatIfInput,
        summary: report!.summary as unknown as ImpactSummary,
        limits: report!.limits as unknown as ImpactLimits,
        priority: (report!.priority ?? 'low') as ImpactReviewPriority,
        createdAt: report!.createdAt,
      };
    },

    async listImpactReports(repositoryId) {
      const rows = await db
        .select()
        .from(impactReports)
        .where(eq(impactReports.repositoryId, repositoryId))
        .orderBy(desc(impactReports.createdAt))
        .limit(50);

      return rows.map((r) => ({
        id: r.id,
        repositoryId: r.repositoryId,
        comparisonId: r.comparisonId,
        whatIfInput: r.whatIfInput,
        summary: r.summary as unknown as ImpactSummary,
        limits: r.limits as unknown as ImpactLimits,
        priority: (r.priority ?? 'low') as ImpactReviewPriority,
        createdAt: r.createdAt,
      }));
    },

    async getImpactReportForUser(userId, reportId) {
      const [row] = await db
        .select({
          id: impactReports.id,
          repositoryId: impactReports.repositoryId,
          comparisonId: impactReports.comparisonId,
          whatIfInput: impactReports.whatIfInput,
          summary: impactReports.summary,
          limits: impactReports.limits,
          priority: impactReports.priority,
          createdAt: impactReports.createdAt,
        })
        .from(impactReports)
        .innerJoin(repositories, eq(repositories.id, impactReports.repositoryId))
        .where(and(eq(impactReports.id, reportId), eq(repositories.userId, userId)))
        .limit(1);
      if (!row) return null;
      return {
        id: row.id,
        repositoryId: row.repositoryId,
        comparisonId: row.comparisonId,
        whatIfInput: row.whatIfInput,
        summary: row.summary as unknown as ImpactSummary,
        limits: row.limits as unknown as ImpactLimits,
        priority: (row.priority ?? 'low') as ImpactReviewPriority,
        createdAt: row.createdAt,
      };
    },

    async getReportChangedItems(reportId) {
      const rows = await db.select().from(changedItems).where(eq(changedItems.reportId, reportId));
      return rows.map((r) => {
        const ev = r.evidence ?? {};
        return {
          nodeKey: r.nodeKey,
          filePath: typeof ev.filePath === 'string' ? ev.filePath : null,
          symbolName: typeof ev.symbolName === 'string' ? ev.symbolName : null,
          changeType: r.changeType as ChangedItem['changeType'],
          evidence: ev,
        };
      });
    },

    async getReportImpactItems(reportId) {
      const rows = await db.select().from(impactItems).where(eq(impactItems.reportId, reportId));
      return rows.map((r) => {
        const ev = r.evidence ?? {};
        return {
          sourceNodeKey: r.sourceNodeKey,
          sourceFilePath: typeof ev.sourceFilePath === 'string' ? ev.sourceFilePath : null,
          sourceSymbolName: typeof ev.sourceSymbolName === 'string' ? ev.sourceSymbolName : null,
          targetNodeKey: r.targetNodeKey,
          targetFilePath: typeof ev.targetFilePath === 'string' ? ev.targetFilePath : null,
          targetSymbolName: typeof ev.targetSymbolName === 'string' ? ev.targetSymbolName : null,
          targetKind: typeof ev.targetKind === 'string' ? ev.targetKind : 'symbol',
          targetLayer: typeof ev.targetLayer === 'string' ? ev.targetLayer : 'unknown',
          changeType: (typeof ev.changeType === 'string'
            ? ev.changeType
            : 'body_changed') as ImpactItem['changeType'],
          findingType: r.findingType as ImpactItem['findingType'],
          confidence: r.confidence as ImpactItem['confidence'],
          depth: r.depth,
          edgeKinds: Array.isArray(ev.edgeKinds)
            ? ev.edgeKinds.filter((x): x is string => typeof x === 'string')
            : [],
          paths: (Array.isArray(r.paths) ? r.paths : []) as ImpactItem['paths'],
          reason: r.reason,
          behavioralRule: typeof ev.behavioralRule === 'string' ? ev.behavioralRule : null,
          evidence: ev,
        };
      });
    },
  };
}
