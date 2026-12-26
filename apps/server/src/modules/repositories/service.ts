import type {
  PaginatedRepositoriesResponse,
  RepositorySummary,
  UpdateRepositoryRequest,
} from '@ripplecite/shared';
import type { RepositoriesRepository, RepositoryRecord } from './repository.js';

export function toRepositorySummary(record: RepositoryRecord): RepositorySummary {
  return {
    id: record.id,
    githubRepoId: record.githubRepoId,
    fullName: record.fullName,
    isPrivate: record.isPrivate,
    defaultBranch: record.defaultBranch,
    trackedBranch: record.trackedBranch,
    currentSnapshotId: record.currentSnapshotId,
    installationId: record.installationId,
    status: record.status,
    excludePatterns: record.excludePatterns,
    aiConsentAt: record.aiConsentAt ? record.aiConsentAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export interface RepositoriesService {
  list(
    userId: string,
    options: { limit: number; cursor?: string | undefined },
  ): Promise<PaginatedRepositoriesResponse>;
  listConnectedGithubRepoIds(userId: string): Promise<Set<number>>;
  getById(userId: string, id: string): Promise<RepositorySummary | null>;
  findByUserAndGithubRepoId(
    userId: string,
    githubRepoId: number,
  ): Promise<RepositorySummary | null>;
  create(input: {
    userId: string;
    installationId: string | null;
    githubRepoId: number;
    fullName: string;
    isPrivate: boolean;
    defaultBranch: string;
    trackedBranch: string;
  }): Promise<RepositorySummary>;
  update(
    userId: string,
    id: string,
    patch: UpdateRepositoryRequest,
  ): Promise<RepositorySummary | null>;
  delete(userId: string, id: string): Promise<boolean>;
  purgeByInstallationRecordIds(installationRecordIds: string[], newStatus: string): Promise<number>;
  purgeByGithubRepoIds(
    installationRecordIds: string[],
    githubRepoIds: number[],
    newStatus: string,
  ): Promise<number>;
}

export function createRepositoriesService(repo: RepositoriesRepository): RepositoriesService {
  return {
    async list(userId, options) {
      const limit = Math.min(Math.max(options.limit, 1), 100);
      const cursorDate =
        options.cursor && !Number.isNaN(Date.parse(options.cursor))
          ? new Date(options.cursor)
          : undefined;
      const rows = await repo.listByUser(userId, { limit: limit + 1, cursorUpdatedAt: cursorDate });
      const hasMore = rows.length > limit;
      const pageRows = hasMore ? rows.slice(0, limit) : rows;
      const last = pageRows.at(-1);
      return {
        items: pageRows.map(toRepositorySummary),
        nextCursor: hasMore && last ? last.updatedAt.toISOString() : null,
      };
    },

    listConnectedGithubRepoIds(userId) {
      return repo.listConnectedGithubRepoIdsByUser(userId);
    },

    async getById(userId, id) {
      const row = await repo.findByIdForUser(userId, id);
      return row ? toRepositorySummary(row) : null;
    },

    async findByUserAndGithubRepoId(userId, githubRepoId) {
      const row = await repo.findByUserAndGithubRepoId(userId, githubRepoId);
      return row ? toRepositorySummary(row) : null;
    },

    async create(input) {
      const row = await repo.create(input);
      return toRepositorySummary(row);
    },

    async update(userId, id, patch) {
      const row = await repo.updateForUser(userId, id, {
        trackedBranch: patch.trackedBranch,
        excludePatterns: patch.excludePatterns,
        aiConsentAt:
          patch.aiConsent === undefined ? undefined : patch.aiConsent ? new Date() : null,
      });
      return row ? toRepositorySummary(row) : null;
    },

    delete(userId, id) {
      return repo.deleteForUser(userId, id);
    },

    purgeByInstallationRecordIds(installationRecordIds, newStatus) {
      return repo.purgeByInstallationRecordIds(installationRecordIds, newStatus);
    },

    purgeByGithubRepoIds(installationRecordIds, githubRepoIds, newStatus) {
      return repo.purgeByGithubRepoIds(installationRecordIds, githubRepoIds, newStatus);
    },
  };
}
