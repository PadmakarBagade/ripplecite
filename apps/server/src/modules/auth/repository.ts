import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { account, auditEvents, user } from '../../db/schema/index.js';

export interface UserProfileRecord {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
  providers: string[];
}

export interface AuthRepository {
  findUserById(userId: string): Promise<UserProfileRecord | null>;
  getProviderAccessToken(userId: string, providerId: string): Promise<string | null>;
  updateUserById(
    userId: string,
    patch: { name?: string; image?: string | null },
  ): Promise<UserProfileRecord | null>;
  deleteUserById(userId: string): Promise<boolean>;
  recordAuditEvent(input: {
    userId: string | null;
    action: string;
    targetType?: string;
    targetId?: string;
    requestId?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;
}

export function createDrizzleAuthRepository(db: Database): AuthRepository {
  async function loadProviders(userId: string): Promise<string[]> {
    const rows = await db
      .select({ providerId: account.providerId })
      .from(account)
      .where(eq(account.userId, userId));
    return [...new Set(rows.map((r) => r.providerId))];
  }

  return {
    async findUserById(userId) {
      const [row] = await db.select().from(user).where(eq(user.id, userId)).limit(1);
      if (!row) return null;
      const providers = await loadProviders(userId);
      return { ...row, providers };
    },

    async getProviderAccessToken(userId, providerId) {
      const [row] = await db
        .select({ accessToken: account.accessToken })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, providerId)))
        .limit(1);
      return row?.accessToken ?? null;
    },

    async updateUserById(userId, patch) {
      const values: { name?: string; image?: string | null; updatedAt: Date } = {
        updatedAt: new Date(),
      };
      if (patch.name !== undefined) values.name = patch.name;
      if (patch.image !== undefined) values.image = patch.image;

      const [updated] = await db
        .update(user)
        .set(values)
        .where(and(eq(user.id, userId)))
        .returning();
      if (!updated) return null;
      const providers = await loadProviders(userId);
      return { ...updated, providers };
    },

    async deleteUserById(userId) {
      const deleted = await db.delete(user).where(eq(user.id, userId)).returning({ id: user.id });
      return deleted.length > 0;
    },

    async recordAuditEvent(input) {
      await db.insert(auditEvents).values({
        userId: input.userId,
        action: input.action,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        requestId: input.requestId ?? null,
        metadata: input.metadata ?? {},
      });
    },
  };
}
