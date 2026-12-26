import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { githubInstallations, webhookDeliveries } from '../../db/schema/index.js';

export interface GitHubInstallationRecord {
  id: string;
  userId: string;
  installationId: number;
  accountLogin: string;
  accountType: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface GitHubRepository {
  listInstallationsByUser(userId: string): Promise<GitHubInstallationRecord[]>;
  findInstallationRecordByIdForUser(
    userId: string,
    recordId: string,
  ): Promise<GitHubInstallationRecord | null>;
  findInstallationRecordsByGithubId(installationId: number): Promise<GitHubInstallationRecord[]>;
  upsertInstallation(input: {
    userId: string;
    installationId: number;
    accountLogin: string;
    accountType: string;
    status: string;
  }): Promise<GitHubInstallationRecord>;
  updateStatusByGithubInstallationId(
    installationId: number,
    status: string,
  ): Promise<GitHubInstallationRecord[]>;
  deleteByGithubInstallationId(installationId: number): Promise<GitHubInstallationRecord[]>;
  recordWebhookDelivery(deliveryId: string, event: string): Promise<boolean>;
}

export function createDrizzleGitHubRepository(db: Database): GitHubRepository {
  return {
    listInstallationsByUser(userId) {
      return db
        .select()
        .from(githubInstallations)
        .where(eq(githubInstallations.userId, userId))
        .orderBy(desc(githubInstallations.createdAt));
    },

    async findInstallationRecordByIdForUser(userId, recordId) {
      const [row] = await db
        .select()
        .from(githubInstallations)
        .where(and(eq(githubInstallations.id, recordId), eq(githubInstallations.userId, userId)))
        .limit(1);
      return row ?? null;
    },

    findInstallationRecordsByGithubId(installationId) {
      return db
        .select()
        .from(githubInstallations)
        .where(eq(githubInstallations.installationId, installationId));
    },

    async upsertInstallation(input) {
      const [existing] = await db
        .select()
        .from(githubInstallations)
        .where(
          and(
            eq(githubInstallations.userId, input.userId),
            eq(githubInstallations.installationId, input.installationId),
          ),
        )
        .limit(1);

      if (existing) {
        const [updated] = await db
          .update(githubInstallations)
          .set({
            accountLogin: input.accountLogin,
            accountType: input.accountType,
            status: input.status,
            updatedAt: new Date(),
          })
          .where(eq(githubInstallations.id, existing.id))
          .returning();
        if (!updated) throw new Error('Failed to update GitHub installation.');
        return updated;
      }

      const [created] = await db
        .insert(githubInstallations)
        .values({
          userId: input.userId,
          installationId: input.installationId,
          accountLogin: input.accountLogin,
          accountType: input.accountType,
          status: input.status,
        })
        .returning();
      if (!created) throw new Error('Failed to insert GitHub installation.');
      return created;
    },

    updateStatusByGithubInstallationId(installationId, status) {
      return db
        .update(githubInstallations)
        .set({ status, updatedAt: new Date() })
        .where(eq(githubInstallations.installationId, installationId))
        .returning();
    },

    deleteByGithubInstallationId(installationId) {
      return db
        .delete(githubInstallations)
        .where(eq(githubInstallations.installationId, installationId))
        .returning();
    },

    async recordWebhookDelivery(deliveryId, event) {
      const inserted = await db
        .insert(webhookDeliveries)
        .values({ deliveryId, event })
        .onConflictDoNothing({ target: webhookDeliveries.deliveryId })
        .returning({ id: webhookDeliveries.id });
      return inserted.length > 0;
    },
  };
}
