import { EventEmitter } from 'node:events';
import {
  analyzeDirectory,
  type AnalyzeOptions,
  type DirectoryAnalysisOutput,
} from '@ripplecite/analyzer';
import type { CoverageReport, IndexJobSummary } from '@ripplecite/shared';
import type { Logger } from '../../logger.js';
import type { GitHubService } from '../github/service.js';
import {
  cleanupTempDir,
  fetchRepositorySafely,
  type GitFetchOptions,
  type GitFetchResult,
} from './git.js';
import { toIndexJobSummary, type IndexingRepository } from './repository.js';

export const INDEX_QUEUE_NAME = 'index-repository';

export interface IndexJobPayload {
  jobId: string;
  userId: string;
  repositoryId: string;
}

export class IndexingError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'IndexingError';
    this.status = status;
    this.code = code;
  }
}

export interface IndexingLimits {
  maxFiles: number;
  maxFileBytes: number;
  maxRepoBytes: number;
  fileParseTimeoutMs: number;
}

export interface IndexingService {
  triggerSync(
    userId: string,
    repositoryId: string,
    type?: 'manual' | 'webhook' | 'initial',
  ): Promise<IndexJobSummary>;
  listJobs(userId: string, repositoryId: string): Promise<IndexJobSummary[]>;
  getJob(userId: string, jobId: string): Promise<IndexJobSummary | null>;
  cancelJob(userId: string, jobId: string): Promise<IndexJobSummary | null>;
  getCoverage(userId: string, repositoryId: string): Promise<CoverageReport | null>;
  runJob(payload: IndexJobPayload): Promise<void>;
  subscribeJobEvents(jobId: string, listener: (job: IndexJobSummary) => void): () => void;
  sweepStaleJobs(olderThanMs?: number): Promise<number>;
}

export function createIndexingService(options: {
  repo: IndexingRepository;
  githubService?: GitHubService | null | undefined;
  limits: IndexingLimits;
  logger: Logger;
  enqueueJob?: ((payload: IndexJobPayload) => Promise<void>) | undefined;
  fetchRepo?: ((opts: GitFetchOptions) => Promise<GitFetchResult>) | undefined;
  analyzeDir?: ((opts: AnalyzeOptions) => Promise<DirectoryAnalysisOutput>) | undefined;
}): IndexingService {
  const {
    repo,
    githubService,
    limits,
    logger,
    enqueueJob,
    fetchRepo = fetchRepositorySafely,
    analyzeDir = analyzeDirectory,
  } = options;

  const emitter = new EventEmitter();
  emitter.setMaxListeners(100);

  function emitProgress(job: IndexJobSummary) {
    emitter.emit(`job:${job.id}`, job);
  }

  async function updateAndEmit(
    jobId: string,
    patch: Parameters<IndexingRepository['updateJobProgress']>[1],
  ) {
    const updated = await repo.updateJobProgress(jobId, patch);
    if (updated) {
      emitProgress(toIndexJobSummary(updated));
    }
    return updated;
  }

  return {
    async triggerSync(userId, repositoryId, type = 'manual') {
      const target = await repo.findRepositoryForUser(userId, repositoryId);
      if (!target) {
        throw new IndexingError(404, 'NOT_FOUND', 'Repository not found.');
      }

      const active = await repo.findActiveJobForRepo(repositoryId);
      if (active) {
        return toIndexJobSummary(active);
      }

      const created = await repo.createJob(repositoryId, type);
      const summary = toIndexJobSummary(created);
      emitProgress(summary);

      if (enqueueJob) {
        await enqueueJob({ jobId: created.id, userId, repositoryId });
      }

      return summary;
    },

    async listJobs(userId, repositoryId) {
      const target = await repo.findRepositoryForUser(userId, repositoryId);
      if (!target) {
        throw new IndexingError(404, 'NOT_FOUND', 'Repository not found.');
      }
      const rows = await repo.listJobsForRepo(userId, repositoryId);
      return rows.map(toIndexJobSummary);
    },

    async getJob(userId, jobId) {
      const job = await repo.findJobForUser(userId, jobId);
      return job ? toIndexJobSummary(job) : null;
    },

    async cancelJob(userId, jobId) {
      const cancelled = await repo.cancelJobForUser(userId, jobId);
      if (!cancelled) return null;
      const summary = toIndexJobSummary(cancelled);
      emitProgress(summary);
      return summary;
    },

    async getCoverage(userId, repositoryId) {
      const target = await repo.findRepositoryForUser(userId, repositoryId);
      if (!target) {
        throw new IndexingError(404, 'NOT_FOUND', 'Repository not found.');
      }
      return repo.getLatestCoverageForRepo(userId, repositoryId);
    },

    subscribeJobEvents(jobId, listener) {
      const eventName = `job:${jobId}`;
      emitter.on(eventName, listener);
      return () => {
        emitter.off(eventName, listener);
      };
    },

    sweepStaleJobs(olderThanMs = 30 * 60 * 1000) {
      return repo.failStaleJobs(olderThanMs);
    },

    async runJob(payload) {
      const current = await repo.findJobForUser(payload.userId, payload.jobId);
      if (!current || current.status === 'cancelled' || current.status === 'completed') {
        return;
      }

      const target = await repo.findRepositoryForUser(payload.userId, payload.repositoryId);
      if (!target) {
        await updateAndEmit(payload.jobId, {
          status: 'failed',
          errorCode: 'REPOSITORY_NOT_FOUND',
          errorMessage: 'Repository no longer exists.',
        });
        return;
      }

      let tempDir: string | null = null;
      try {
        await updateAndEmit(payload.jobId, {
          status: 'processing',
          stage: 'fetch',
          progress: 10,
        });

        let accessToken: string | undefined;
        if (target.isPrivate) {
          if (!githubService || target.installationGithubId === null) {
            throw new IndexingError(
              403,
              'INSTALLATION_REQUIRED',
              'Private repository requires an active GitHub App installation.',
            );
          }
          accessToken = await githubService.client.getInstallationToken(
            target.installationGithubId,
          );
        }

        const previousCommitSha = await repo.getLastIndexedCommitSha(target.id);
        const fetched = await fetchRepo({
          remoteUrl: `https://github.com/${target.fullName}.git`,
          branch: target.trackedBranch,
          previousCommitSha,
          accessToken,
        });
        tempDir = fetched.tempDir;

        // Check cancellation before parsing
        const midCheck = await repo.findJobForUser(payload.userId, payload.jobId);
        if (midCheck?.status === 'cancelled') return;

        await updateAndEmit(payload.jobId, {
          commitSha: fetched.commitSha,
          stage: 'inventory',
          progress: 20,
        });

        const stageProgress: Record<
          | 'inventory'
          | 'filter'
          | 'secret_scan'
          | 'parse'
          | 'resolve'
          | 'extract_frameworks'
          | 'chunk',
          number
        > = {
          inventory: 20,
          filter: 30,
          secret_scan: 40,
          parse: 52,
          resolve: 65,
          extract_frameworks: 75,
          chunk: 85,
        };

        const analysis = await analyzeDir({
          rootDir: tempDir,
          maxFiles: limits.maxFiles,
          maxFileBytes: limits.maxFileBytes,
          maxRepoBytes: limits.maxRepoBytes,
          fileParseTimeoutMs: limits.fileParseTimeoutMs,
          userExcludePatterns: target.excludePatterns,
          forcePushFallback: fetched.forcePushFallback,
          onStage: async (stage) => {
            await updateAndEmit(payload.jobId, {
              stage,
              progress: stageProgress[stage],
            });
          },
        });

        const prePublishCheck = await repo.findJobForUser(payload.userId, payload.jobId);
        if (prePublishCheck?.status === 'cancelled') return;

        await updateAndEmit(payload.jobId, {
          stage: 'publish_snapshot',
          progress: 90,
        });

        await repo.publishSnapshotAtomically({
          repositoryId: target.id,
          commitSha: fetched.commitSha,
          analyzerVersion: analysis.analyzerVersion,
          coverage: analysis.coverage,
          files: analysis.files,
          symbols: analysis.symbols,
          nodes: analysis.nodes,
          edges: analysis.edges,
        });

        await repo.cleanupSnapshotRetention(target.id, 5);

        await updateAndEmit(payload.jobId, {
          status: 'completed',
          stage: 'publish_snapshot',
          progress: 100,
        });

        logger.info(
          {
            jobId: payload.jobId,
            repositoryId: target.id,
            commitSha: fetched.commitSha,
            parsedCount: analysis.coverage.parsedCount,
            skippedCount: analysis.skippedFiles.length,
            redactionCount: analysis.redactions.length,
          },
          'Repository indexing completed',
        );
      } catch (err) {
        const errorCode = err instanceof IndexingError ? err.code : 'INDEXING_FAILED';
        const errorMessage =
          err instanceof Error ? err.message.slice(0, 500) : 'Repository indexing failed.';
        logger.error({ err, jobId: payload.jobId, repositoryId: target.id }, 'Indexing job failed');
        await updateAndEmit(payload.jobId, {
          status: 'failed',
          errorCode,
          errorMessage,
        });
      } finally {
        if (tempDir) {
          await cleanupTempDir(tempDir);
        }
      }
    },
  };
}
