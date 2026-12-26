import { desc, eq, inArray, max, sql } from 'drizzle-orm';
import type { DashboardResponse } from '@ripplecite/shared';
import type { Database } from '../../db/client.js';
import {
  conversations,
  files,
  impactReports,
  indexJobs,
  repositories,
} from '../../db/schema/index.js';

export interface DashboardRepository {
  getDashboardForUser(userId: string): Promise<DashboardResponse>;
}

export function createDrizzleDashboardRepository(db: Database): DashboardRepository {
  return {
    async getDashboardForUser(userId) {
      const userRepos = await db
        .select({
          id: repositories.id,
          fullName: repositories.fullName,
          trackedBranch: repositories.trackedBranch,
          isPrivate: repositories.isPrivate,
          status: repositories.status,
          currentSnapshotId: repositories.currentSnapshotId,
          updatedAt: repositories.updatedAt,
        })
        .from(repositories)
        .where(eq(repositories.userId, userId))
        .orderBy(desc(repositories.updatedAt));

      const repoIds = userRepos.map((repo) => repo.id);
      const snapshotIds = userRepos
        .map((repo) => repo.currentSnapshotId)
        .filter((id): id is string => id !== null);

      let indexedFiles = 0;
      let linesAnalyzed = 0;
      let languageDistribution: DashboardResponse['languageDistribution'] = [];

      if (snapshotIds.length > 0) {
        const langRows = await db
          .select({
            language: files.language,
            files: sql<number>`count(*)::int`,
            lines: sql<number>`coalesce(sum(${files.lines}), 0)::int`,
          })
          .from(files)
          .where(inArray(files.snapshotId, snapshotIds))
          .groupBy(files.language)
          .orderBy(desc(sql`count(*)`));

        languageDistribution = langRows.map((row) => ({
          language: row.language,
          files: row.files,
          lines: row.lines,
        }));
        indexedFiles = languageDistribution.reduce((sum, row) => sum + row.files, 0);
        linesAnalyzed = languageDistribution.reduce((sum, row) => sum + row.lines, 0);
      }

      let lastIndexedAt: string | null = null;
      let recentActivity: DashboardResponse['recentActivity'] = [];
      let recentImpactReports: DashboardResponse['recentImpactReports'] = [];

      if (repoIds.length > 0) {
        const [latestJob] = await db
          .select({ last: max(indexJobs.updatedAt) })
          .from(indexJobs)
          .where(inArray(indexJobs.repositoryId, repoIds));
        lastIndexedAt = latestJob?.last ? latestJob.last.toISOString() : null;

        const jobs = await db
          .select({
            id: indexJobs.id,
            repositoryId: indexJobs.repositoryId,
            type: indexJobs.type,
            status: indexJobs.status,
            stage: indexJobs.stage,
            progress: indexJobs.progress,
            updatedAt: indexJobs.updatedAt,
          })
          .from(indexJobs)
          .where(inArray(indexJobs.repositoryId, repoIds))
          .orderBy(desc(indexJobs.updatedAt))
          .limit(8);

        recentActivity = jobs.map((job) => ({
          id: job.id,
          repositoryId: job.repositoryId,
          type: job.type,
          status: job.status,
          stage: job.stage,
          progress: job.progress,
          updatedAt: job.updatedAt.toISOString(),
        }));

        const reports = await db
          .select({
            id: impactReports.id,
            repositoryId: impactReports.repositoryId,
            priority: impactReports.priority,
            createdAt: impactReports.createdAt,
          })
          .from(impactReports)
          .where(inArray(impactReports.repositoryId, repoIds))
          .orderBy(desc(impactReports.createdAt))
          .limit(5);

        recentImpactReports = reports.map((report) => ({
          id: report.id,
          repositoryId: report.repositoryId,
          priority: report.priority,
          createdAt: report.createdAt.toISOString(),
        }));
      }

      const recentConvs = await db
        .select({
          id: conversations.id,
          repositoryId: conversations.repositoryId,
          title: conversations.title,
          updatedAt: conversations.updatedAt,
        })
        .from(conversations)
        .where(eq(conversations.userId, userId))
        .orderBy(desc(conversations.updatedAt))
        .limit(5);

      return {
        counts: {
          repositories: userRepos.length,
          indexedFiles,
          linesAnalyzed,
          lastIndexedAt,
        },
        recentRepositories: userRepos.slice(0, 6).map((repo) => ({
          id: repo.id,
          fullName: repo.fullName,
          trackedBranch: repo.trackedBranch,
          isPrivate: repo.isPrivate,
          status: repo.status,
          updatedAt: repo.updatedAt.toISOString(),
        })),
        recentConversations: recentConvs.map((conv) => ({
          id: conv.id,
          repositoryId: conv.repositoryId,
          title: conv.title,
          updatedAt: conv.updatedAt.toISOString(),
        })),
        recentImpactReports,
        languageDistribution,
        recentActivity,
      };
    },
  };
}
