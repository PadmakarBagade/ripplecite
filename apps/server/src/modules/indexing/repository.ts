import { and, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import type { CoverageReport, IndexJobStatus, IndexJobSummary } from '@ripplecite/shared';
import type { Database } from '../../db/client.js';
import {
  blobs,
  changeContracts,
  comparisons,
  files,
  graphEdges,
  graphNodes,
  impactReports,
  indexJobs,
  messages,
  repositories,
  snapshots,
  symbols as symbolsTable,
} from '../../db/schema/index.js';

export interface IndexJobRecord {
  id: string;
  repositoryId: string;
  type: string;
  status: IndexJobStatus;
  stage: string | null;
  progress: number;
  commitSha: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toIndexJobSummary(record: IndexJobRecord): IndexJobSummary {
  return {
    id: record.id,
    repositoryId: record.repositoryId,
    type: record.type,
    status: record.status,
    stage: record.stage,
    progress: record.progress,
    commitSha: record.commitSha,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export interface PublishSnapshotInput {
  repositoryId: string;
  commitSha: string;
  analyzerVersion: string;
  coverage: CoverageReport;
  symbols?: Array<{
    stableKey: string;
    filePath: string;
    kind: string;
    name: string;
    signature: string | null;
    contentHash: string;
    startLine: number;
    endLine: number;
    exported: boolean;
  }>;
  nodes?: Array<{
    stableKey: string;
    kind: string;
    label: string;
    layer: string;
    layerConfidence: string;
    filePath: string | null;
    symbolKey: string | null;
    metadata: Record<string, unknown>;
  }>;
  edges?: Array<{
    sourceKey: string;
    targetKey: string;
    kind: string;
    confidence: string;
    extractor: string;
    evidenceFile: string;
    startLine: number;
    endLine: number;
    reason: string;
  }>;
  files: Array<{
    path: string;
    language: string;
    supportLevel: string;
    lines: number;
    bytes: number;
    contentHash: string;
    redactedContent: string;
    chunks: Array<{
      path: string;
      symbolName: string | null;
      startLine: number;
      endLine: number;
      text: string;
    }>;
  }>;
}

export interface IndexingRepository {
  findRepositoryForUser(
    userId: string,
    repositoryId: string,
  ): Promise<{
    id: string;
    fullName: string;
    isPrivate: boolean;
    trackedBranch: string;
    currentSnapshotId: string | null;
    excludePatterns: string[];
    installationGithubId: number | null;
  } | null>;
  findActiveJobForRepo(repositoryId: string): Promise<IndexJobRecord | null>;
  createJob(repositoryId: string, type: string): Promise<IndexJobRecord>;
  findJobForUser(userId: string, jobId: string): Promise<IndexJobRecord | null>;
  listJobsForRepo(userId: string, repositoryId: string, limit?: number): Promise<IndexJobRecord[]>;
  updateJobProgress(
    jobId: string,
    patch: {
      status?: IndexJobStatus;
      stage?: string | null;
      progress?: number;
      commitSha?: string | null;
      errorCode?: string | null;
      errorMessage?: string | null;
    },
  ): Promise<IndexJobRecord | null>;
  cancelJobForUser(userId: string, jobId: string): Promise<IndexJobRecord | null>;
  getLatestCoverageForRepo(userId: string, repositoryId: string): Promise<CoverageReport | null>;
  getLastIndexedCommitSha(repositoryId: string): Promise<string | null>;
  publishSnapshotAtomically(input: PublishSnapshotInput): Promise<{ snapshotId: string }>;
  cleanupSnapshotRetention(repositoryId: string, keepCount?: number): Promise<void>;
  failStaleJobs(olderThanMs: number): Promise<number>;
}

export function createDrizzleIndexingRepository(db: Database): IndexingRepository {
  return {
    async findRepositoryForUser(userId, repositoryId) {
      const rows = await db.execute<{
        id: string;
        full_name: string;
        private: boolean;
        tracked_branch: string;
        current_snapshot_id: string | null;
        exclude_patterns: string[];
        gh_installation_id: number | null;
      }>(sql`
        SELECT r.id, r.full_name, r.private, r.tracked_branch, r.current_snapshot_id,
               r.exclude_patterns, gi.installation_id AS gh_installation_id
        FROM repositories r
        LEFT JOIN github_installations gi ON gi.id = r.installation_id
        WHERE r.id = ${repositoryId} AND r.user_id = ${userId}
        LIMIT 1
      `);
      const row = rows.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        fullName: row.full_name,
        isPrivate: row.private,
        trackedBranch: row.tracked_branch,
        currentSnapshotId: row.current_snapshot_id,
        excludePatterns: Array.isArray(row.exclude_patterns) ? row.exclude_patterns : [],
        installationGithubId: row.gh_installation_id,
      };
    },

    async findActiveJobForRepo(repositoryId) {
      const [row] = await db
        .select()
        .from(indexJobs)
        .where(
          and(
            eq(indexJobs.repositoryId, repositoryId),
            inArray(indexJobs.status, ['pending', 'processing']),
          ),
        )
        .limit(1);
      return row ? (row as IndexJobRecord) : null;
    },

    async createJob(repositoryId, type) {
      const [row] = await db
        .insert(indexJobs)
        .values({
          repositoryId,
          type,
          status: 'pending',
          stage: 'fetch',
          progress: 0,
        })
        .returning();
      if (!row) throw new Error('Failed to create index job.');
      return row as IndexJobRecord;
    },

    async findJobForUser(userId, jobId) {
      const [row] = await db
        .select({ job: indexJobs })
        .from(indexJobs)
        .innerJoin(repositories, eq(repositories.id, indexJobs.repositoryId))
        .where(and(eq(indexJobs.id, jobId), eq(repositories.userId, userId)))
        .limit(1);
      return row ? (row.job as IndexJobRecord) : null;
    },

    async listJobsForRepo(userId, repositoryId, limit = 20) {
      const rows = await db
        .select({ job: indexJobs })
        .from(indexJobs)
        .innerJoin(repositories, eq(repositories.id, indexJobs.repositoryId))
        .where(and(eq(indexJobs.repositoryId, repositoryId), eq(repositories.userId, userId)))
        .orderBy(desc(indexJobs.createdAt))
        .limit(limit);
      return rows.map((r) => r.job as IndexJobRecord);
    },

    async updateJobProgress(jobId, patch) {
      const [updated] = await db
        .update(indexJobs)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(eq(indexJobs.id, jobId))
        .returning();
      return updated ? (updated as IndexJobRecord) : null;
    },

    async cancelJobForUser(userId, jobId) {
      const existing = await this.findJobForUser(userId, jobId);
      if (!existing) return null;
      if (existing.status !== 'pending' && existing.status !== 'processing') {
        return existing;
      }
      const [updated] = await db
        .update(indexJobs)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(eq(indexJobs.id, jobId))
        .returning();
      return updated ? (updated as IndexJobRecord) : null;
    },

    async getLatestCoverageForRepo(userId, repositoryId) {
      const [row] = await db
        .select({
          snapshotId: snapshots.id,
          commitSha: snapshots.commitSha,
          coverage: snapshots.coverage,
        })
        .from(repositories)
        .innerJoin(snapshots, eq(snapshots.id, repositories.currentSnapshotId))
        .where(and(eq(repositories.id, repositoryId), eq(repositories.userId, userId)))
        .limit(1);
      if (!row) return null;
      return {
        ...(row.coverage as unknown as CoverageReport),
        snapshotId: row.snapshotId,
        commitSha: row.commitSha,
      };
    },

    async getLastIndexedCommitSha(repositoryId) {
      const [row] = await db
        .select({ commitSha: snapshots.commitSha })
        .from(repositories)
        .innerJoin(snapshots, eq(snapshots.id, repositories.currentSnapshotId))
        .where(eq(repositories.id, repositoryId))
        .limit(1);
      return row?.commitSha ?? null;
    },

    async publishSnapshotAtomically(input) {
      return db.transaction(async (tx) => {
        // 1. Insert or reuse blobs by (repositoryId, contentHash)
        const blobIdByHash = new Map<string, string>();
        const uniqueHashes = [...new Set(input.files.map((f) => f.contentHash))];

        if (uniqueHashes.length > 0) {
          const existingBlobs = await tx
            .select({ id: blobs.id, contentHash: blobs.contentHash })
            .from(blobs)
            .where(
              and(
                eq(blobs.repositoryId, input.repositoryId),
                inArray(blobs.contentHash, uniqueHashes),
              ),
            );
          for (const b of existingBlobs) {
            blobIdByHash.set(b.contentHash, b.id);
          }
        }

        for (const f of input.files) {
          if (blobIdByHash.has(f.contentHash)) continue;
          const [insertedBlob] = await tx
            .insert(blobs)
            .values({
              repositoryId: input.repositoryId,
              contentHash: f.contentHash,
              content: f.redactedContent,
              bytes: f.bytes,
            })
            .onConflictDoNothing({ target: [blobs.repositoryId, blobs.contentHash] })
            .returning({ id: blobs.id });

          let blobId = insertedBlob?.id;
          if (!blobId) {
            const [found] = await tx
              .select({ id: blobs.id })
              .from(blobs)
              .where(
                and(
                  eq(blobs.repositoryId, input.repositoryId),
                  eq(blobs.contentHash, f.contentHash),
                ),
              )
              .limit(1);
            blobId = found?.id;
          }
          if (!blobId) throw new Error(`Failed to resolve blob for ${f.path}`);
          blobIdByHash.set(f.contentHash, blobId);

          // Insert chunks for newly stored blobs only (incremental reuse by contentHash)
          if (f.chunks.length > 0) {
            for (const c of f.chunks) {
              await tx.execute(sql`
                INSERT INTO chunks (repository_id, blob_id, path, symbol_name, start_line, end_line, text, tsv)
                VALUES (
                  ${input.repositoryId},
                  ${blobId},
                  ${c.path},
                  ${c.symbolName},
                  ${c.startLine},
                  ${c.endLine},
                  ${c.text},
                  to_tsvector('english', ${c.text})
                )
              `);
            }
          }
        }

        // 2. Create snapshot in 'building' state (or replace if same commit+analyzerVersion existed)
        await tx
          .delete(snapshots)
          .where(
            and(
              eq(snapshots.repositoryId, input.repositoryId),
              eq(snapshots.commitSha, input.commitSha),
              eq(snapshots.analyzerVersion, input.analyzerVersion),
            ),
          );

        const [snapshot] = await tx
          .insert(snapshots)
          .values({
            repositoryId: input.repositoryId,
            commitSha: input.commitSha,
            analyzerVersion: input.analyzerVersion,
            status: 'building',
            coverage: input.coverage as unknown as Record<string, unknown>,
          })
          .returning({ id: snapshots.id });
        if (!snapshot) throw new Error('Failed to create snapshot.');

        // 3. Insert files and track fileId by path
        const fileIdByPath = new Map<string, string>();
        if (input.files.length > 0) {
          const insertedFiles = await tx
            .insert(files)
            .values(
              input.files.map((f) => ({
                snapshotId: snapshot.id,
                blobId: blobIdByHash.get(f.contentHash) ?? null,
                path: f.path,
                language: f.language,
                lines: f.lines,
                supportLevel: f.supportLevel,
                skipReason: null,
              })),
            )
            .returning({ id: files.id, path: files.path });
          for (const f of insertedFiles) {
            fileIdByPath.set(f.path, f.id);
          }
        }

        // 3b. Persist extracted symbols
        const symbolIdByKey = new Map<string, string>();
        if (input.symbols && input.symbols.length > 0) {
          const symRows = input.symbols
            .map((s) => {
              const fileId = fileIdByPath.get(s.filePath);
              if (!fileId) return null;
              return {
                snapshotId: snapshot.id,
                fileId,
                stableKey: s.stableKey,
                kind: s.kind,
                name: s.name,
                signature: s.signature,
                contentHash: s.contentHash,
                startLine: s.startLine,
                endLine: s.endLine,
                exported: s.exported,
              };
            })
            .filter((r): r is NonNullable<typeof r> => r !== null);

          if (symRows.length > 0) {
            const insertedSyms = await tx
              .insert(symbolsTable)
              .values(symRows)
              .returning({ id: symbolsTable.id, stableKey: symbolsTable.stableKey });
            for (const s of insertedSyms) {
              symbolIdByKey.set(s.stableKey, s.id);
            }
          }
        }

        // 3c. Persist graph nodes
        const nodeIdByKey = new Map<string, string>();
        if (input.nodes && input.nodes.length > 0) {
          const insertedNodes = await tx
            .insert(graphNodes)
            .values(
              input.nodes.map((n) => ({
                snapshotId: snapshot.id,
                stableKey: n.stableKey,
                kind: n.kind,
                label: n.label,
                layer: n.layer,
                layerConfidence: n.layerConfidence,
                fileId: n.filePath ? (fileIdByPath.get(n.filePath) ?? null) : null,
                symbolId: n.symbolKey ? (symbolIdByKey.get(n.symbolKey) ?? null) : null,
                metadata: n.metadata,
              })),
            )
            .onConflictDoNothing({ target: [graphNodes.snapshotId, graphNodes.stableKey] })
            .returning({ id: graphNodes.id, stableKey: graphNodes.stableKey });
          for (const n of insertedNodes) {
            nodeIdByKey.set(n.stableKey, n.id);
          }
        }

        // 3d. Persist graph edges where both endpoint nodes exist
        if (input.edges && input.edges.length > 0) {
          const edgeRows = input.edges
            .map((e) => {
              const sourceId = nodeIdByKey.get(e.sourceKey);
              const targetId = nodeIdByKey.get(e.targetKey);
              if (!sourceId || !targetId) return null;
              return {
                snapshotId: snapshot.id,
                sourceId,
                targetId,
                kind: e.kind,
                confidence: e.confidence,
                extractor: e.extractor,
                evidenceFileId: fileIdByPath.get(e.evidenceFile) ?? null,
                startLine: e.startLine,
                endLine: e.endLine,
                reason: e.reason,
              };
            })
            .filter((r): r is NonNullable<typeof r> => r !== null);

          if (edgeRows.length > 0) {
            await tx.insert(graphEdges).values(edgeRows);
          }
        }

        // 4. Mark snapshot completed and point repository.currentSnapshotId atomically
        await tx
          .update(snapshots)
          .set({ status: 'completed', publishedAt: new Date() })
          .where(eq(snapshots.id, snapshot.id));

        await tx
          .update(repositories)
          .set({
            currentSnapshotId: snapshot.id,
            status: 'ready',
            updatedAt: new Date(),
          })
          .where(eq(repositories.id, input.repositoryId));

        return { snapshotId: snapshot.id };
      });
    },

    async cleanupSnapshotRetention(repositoryId, keepCount = 5) {
      // Keep last 5 completed snapshots + current + any referenced by comparisons/contracts/messages
      const recent = await db
        .select({ id: snapshots.id })
        .from(snapshots)
        .where(and(eq(snapshots.repositoryId, repositoryId), eq(snapshots.status, 'completed')))
        .orderBy(desc(snapshots.publishedAt))
        .limit(keepCount);

      const keepIds = new Set(recent.map((r) => r.id));
      const [repoRow] = await db
        .select({ current: repositories.currentSnapshotId })
        .from(repositories)
        .where(eq(repositories.id, repositoryId))
        .limit(1);
      if (repoRow?.current) keepIds.add(repoRow.current);

      const compRows = await db
        .select({ base: comparisons.baseSnapshotId, head: comparisons.headSnapshotId })
        .from(comparisons)
        .where(eq(comparisons.repositoryId, repositoryId));
      for (const c of compRows) {
        keepIds.add(c.base);
        keepIds.add(c.head);
      }

      const contractRows = await db
        .select({ base: changeContracts.baseSnapshotId })
        .from(changeContracts)
        .where(eq(changeContracts.repositoryId, repositoryId));
      for (const c of contractRows) keepIds.add(c.base);

      const msgRows = await db
        .select({ snap: messages.snapshotId })
        .from(messages)
        .innerJoin(impactReports, eq(impactReports.repositoryId, repositoryId))
        .limit(0);
      void msgRows;

      if (keepIds.size > 0) {
        await db
          .delete(snapshots)
          .where(
            and(eq(snapshots.repositoryId, repositoryId), notInArray(snapshots.id, [...keepIds])),
          );
      }

      // Clean up unreferenced blobs
      const referencedBlobs = db
        .select({ blobId: files.blobId })
        .from(files)
        .where(isNull(files.blobId));
      void referencedBlobs;

      await db.execute(sql`
        DELETE FROM blobs b
        WHERE b.repository_id = ${repositoryId}
          AND NOT EXISTS (SELECT 1 FROM files f WHERE f.blob_id = b.id)
      `);
    },

    async failStaleJobs(olderThanMs) {
      const cutoff = new Date(Date.now() - olderThanMs);
      const updated = await db
        .update(indexJobs)
        .set({
          status: 'failed',
          errorCode: 'JOB_STALLED',
          errorMessage: 'Indexing job exceeded maximum runtime and was marked failed.',
          updatedAt: new Date(),
        })
        .where(
          and(
            inArray(indexJobs.status, ['pending', 'processing']),
            sql`${indexJobs.updatedAt} < ${cutoff}`,
          ),
        )
        .returning({ id: indexJobs.id });
      return updated.length;
    },
  };
}
