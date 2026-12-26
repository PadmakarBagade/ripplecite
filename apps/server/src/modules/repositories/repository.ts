import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { blobs, indexJobs, repositories, snapshots } from '../../db/schema/index.js';

export interface RepositoryRecord {
  id: string;
  userId: string;
  installationId: string | null;
  githubRepoId: number;
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  trackedBranch: string;
  currentSnapshotId: string | null;
  status: string;
  excludePatterns: string[];
  aiConsentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RepositoriesRepository {
  listByUser(
    userId: string,
    options: { limit: number; cursorUpdatedAt?: Date | undefined },
  ): Promise<RepositoryRecord[]>;
  listConnectedGithubRepoIdsByUser(userId: string): Promise<Set<number>>;
  findByIdForUser(userId: string, id: string): Promise<RepositoryRecord | null>;
  findByUserAndGithubRepoId(userId: string, githubRepoId: number): Promise<RepositoryRecord | null>;
  create(input: {
    userId: string;
    installationId: string | null;
    githubRepoId: number;
    fullName: string;
    isPrivate: boolean;
    defaultBranch: string;
    trackedBranch: string;
  }): Promise<RepositoryRecord>;
  updateForUser(
    userId: string,
    id: string,
    patch: {
      trackedBranch?: string | undefined;
      excludePatterns?: string[] | undefined;
      aiConsentAt?: Date | null | undefined;
    },
  ): Promise<RepositoryRecord | null>;
  deleteForUser(userId: string, id: string): Promise<boolean>;
  purgeByInstallationRecordIds(installationRecordIds: string[], newStatus: string): Promise<number>;
  purgeByGithubRepoIds(
    installationRecordIds: string[],
    githubRepoIds: number[],
    newStatus: string,
  ): Promise<number>;
}

export function createDrizzleRepositoriesRepository(db: Database): RepositoriesRepository {
  async function purgeRepoData(repoIds: string[], newStatus: string): Promise<number> {
    if (repoIds.length === 0) return 0;

    // Cancel active indexing jobs.
    await db
      .update(indexJobs)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(
        and(
          inArray(indexJobs.repositoryId, repoIds),
          inArray(indexJobs.status, ['pending', 'processing']),
        ),
      );

    // Purge code blobs (cascades chunks & embeddings) and snapshots (cascades files, symbols, graph, findings).
    await db.delete(blobs).where(inArray(blobs.repositoryId, repoIds));
    await db.delete(snapshots).where(inArray(snapshots.repositoryId, repoIds));

    // Mark repositories suspended/removed and clear active snapshot pointer.
    const updated = await db
      .update(repositories)
      .set({
        currentSnapshotId: null,
        status: newStatus,
        updatedAt: new Date(),
      })
      .where(inArray(repositories.id, repoIds))
      .returning({ id: repositories.id });

    return updated.length;
  }

  return {
    async listByUser(userId, options) {
      const conditions = [eq(repositories.userId, userId)];
      if (options.cursorUpdatedAt) {
        conditions.push(lt(repositories.updatedAt, options.cursorUpdatedAt));
      }
      return db
        .select()
        .from(repositories)
        .where(and(...conditions))
        .orderBy(desc(repositories.updatedAt))
        .limit(options.limit);
    },

    async listConnectedGithubRepoIdsByUser(userId) {
      const rows = await db
        .select({ githubRepoId: repositories.githubRepoId })
        .from(repositories)
        .where(eq(repositories.userId, userId));
      return new Set(rows.map((r) => r.githubRepoId));
    },

    async findByIdForUser(userId, id) {
      const [row] = await db
        .select()
        .from(repositories)
        .where(and(eq(repositories.id, id), eq(repositories.userId, userId)))
        .limit(1);
      return row ?? null;
    },

    async findByUserAndGithubRepoId(userId, githubRepoId) {
      const [row] = await db
        .select()
        .from(repositories)
        .where(and(eq(repositories.userId, userId), eq(repositories.githubRepoId, githubRepoId)))
        .limit(1);
      return row ?? null;
    },

    async create(input) {
      const [row] = await db
        .insert(repositories)
        .values({
          userId: input.userId,
          installationId: input.installationId,
          githubRepoId: input.githubRepoId,
          fullName: input.fullName,
          isPrivate: input.isPrivate,
          defaultBranch: input.defaultBranch,
          trackedBranch: input.trackedBranch,
          status: 'pending',
        })
        .returning();
      if (!row) {
        throw new Error('Failed to insert repository.');
      }
      return row;
    },

    async updateForUser(userId, id, patch) {
      const values: {
        trackedBranch?: string;
        excludePatterns?: string[];
        aiConsentAt?: Date | null;
        updatedAt: Date;
      } = { updatedAt: new Date() };
      if (patch.trackedBranch !== undefined) values.trackedBranch = patch.trackedBranch;
      if (patch.excludePatterns !== undefined) values.excludePatterns = patch.excludePatterns;
      if (patch.aiConsentAt !== undefined) values.aiConsentAt = patch.aiConsentAt;

      const [updated] = await db
        .update(repositories)
        .set(values)
        .where(and(eq(repositories.id, id), eq(repositories.userId, userId)))
        .returning();
      return updated ?? null;
    },

    async deleteForUser(userId, id) {
      const deleted = await db
        .delete(repositories)
        .where(and(eq(repositories.id, id), eq(repositories.userId, userId)))
        .returning({ id: repositories.id });
      return deleted.length > 0;
    },

    async purgeByInstallationRecordIds(installationRecordIds, newStatus) {
      if (installationRecordIds.length === 0) return 0;
      const rows = await db
        .select({ id: repositories.id })
        .from(repositories)
        .where(inArray(repositories.installationId, installationRecordIds));
      return purgeRepoData(
        rows.map((r) => r.id),
        newStatus,
      );
    },

    async purgeByGithubRepoIds(installationRecordIds, githubRepoIds, newStatus) {
      if (installationRecordIds.length === 0 || githubRepoIds.length === 0) return 0;
      const rows = await db
        .select({ id: repositories.id })
        .from(repositories)
        .where(
          and(
            inArray(repositories.installationId, installationRecordIds),
            inArray(repositories.githubRepoId, githubRepoIds),
          ),
        );
      return purgeRepoData(
        rows.map((r) => r.id),
        newStatus,
      );
    },
  };
}
