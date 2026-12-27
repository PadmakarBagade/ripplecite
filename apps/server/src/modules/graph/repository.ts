import { and, asc, eq } from 'drizzle-orm';
import type {
  FileTreeEntry,
  GraphEdgeDto,
  GraphNodeDto,
  SharedEdgeConfidence,
  SymbolEntry,
} from '@ripplecite/shared';
import type { Database } from '../../db/client.js';
import {
  blobs,
  files,
  graphEdges,
  graphNodes,
  repositories,
  symbols,
} from '../../db/schema/index.js';

export interface SnapshotGraphData {
  snapshotId: string;
  nodes: GraphNodeDto[];
  edges: GraphEdgeDto[];
}

export interface GraphRepository {
  getCurrentSnapshotIdForUser(userId: string, repositoryId: string): Promise<string | null>;
  getSnapshotGraph(snapshotId: string): Promise<SnapshotGraphData>;
  listFiles(snapshotId: string): Promise<FileTreeEntry[]>;
  getFileWithContent(
    snapshotId: string,
    fileId: string,
  ): Promise<{ file: FileTreeEntry; content: string } | null>;
  listSymbols(snapshotId: string, fileId?: string): Promise<SymbolEntry[]>;
}

export function createDrizzleGraphRepository(db: Database): GraphRepository {
  return {
    async getCurrentSnapshotIdForUser(userId, repositoryId) {
      const [row] = await db
        .select({ currentSnapshotId: repositories.currentSnapshotId })
        .from(repositories)
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      return row?.currentSnapshotId ?? null;
    },

    async getSnapshotGraph(snapshotId) {
      const fileRows = await db
        .select({ id: files.id, path: files.path })
        .from(files)
        .where(eq(files.snapshotId, snapshotId));
      const pathByFileId = new Map(fileRows.map((f) => [f.id, f.path]));

      const nodeRows = await db
        .select()
        .from(graphNodes)
        .where(eq(graphNodes.snapshotId, snapshotId));

      const edgeRows = await db
        .select()
        .from(graphEdges)
        .where(eq(graphEdges.snapshotId, snapshotId));

      return {
        snapshotId,
        nodes: nodeRows.map((n) => ({
          id: n.id,
          stableKey: n.stableKey,
          kind: n.kind,
          label: n.label,
          layer: n.layer,
          layerConfidence: n.layerConfidence,
          fileId: n.fileId,
          filePath: n.fileId ? (pathByFileId.get(n.fileId) ?? null) : null,
          symbolId: n.symbolId,
          metadata: n.metadata,
        })),
        edges: edgeRows.map((e) => ({
          id: e.id,
          sourceId: e.sourceId,
          targetId: e.targetId,
          kind: e.kind,
          confidence: e.confidence as SharedEdgeConfidence,
          extractor: e.extractor,
          evidenceFilePath: e.evidenceFileId ? (pathByFileId.get(e.evidenceFileId) ?? null) : null,
          startLine: e.startLine,
          endLine: e.endLine,
          reason: e.reason,
        })),
      };
    },

    async listFiles(snapshotId) {
      const rows = await db
        .select({
          id: files.id,
          path: files.path,
          language: files.language,
          lines: files.lines,
          supportLevel: files.supportLevel,
        })
        .from(files)
        .where(eq(files.snapshotId, snapshotId))
        .orderBy(asc(files.path));
      return rows;
    },

    async getFileWithContent(snapshotId, fileId) {
      const [row] = await db
        .select({
          id: files.id,
          path: files.path,
          language: files.language,
          lines: files.lines,
          supportLevel: files.supportLevel,
          content: blobs.content,
        })
        .from(files)
        .leftJoin(blobs, eq(blobs.id, files.blobId))
        .where(and(eq(files.snapshotId, snapshotId), eq(files.id, fileId)))
        .limit(1);
      if (!row) return null;
      return {
        file: {
          id: row.id,
          path: row.path,
          language: row.language,
          lines: row.lines,
          supportLevel: row.supportLevel,
        },
        content: row.content ?? '',
      };
    },

    async listSymbols(snapshotId, fileId) {
      const rows = await db
        .select({
          id: symbols.id,
          fileId: symbols.fileId,
          filePath: files.path,
          stableKey: symbols.stableKey,
          kind: symbols.kind,
          name: symbols.name,
          signature: symbols.signature,
          startLine: symbols.startLine,
          endLine: symbols.endLine,
          exported: symbols.exported,
        })
        .from(symbols)
        .innerJoin(files, eq(files.id, symbols.fileId))
        .where(
          fileId
            ? and(eq(symbols.snapshotId, snapshotId), eq(symbols.fileId, fileId))
            : eq(symbols.snapshotId, snapshotId),
        )
        .orderBy(asc(files.path), asc(symbols.startLine));
      return rows;
    },
  };
}
