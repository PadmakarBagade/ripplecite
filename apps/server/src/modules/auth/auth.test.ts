import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { DashboardResponse } from '@ripplecite/shared';
import { createApp } from '../../app.js';
import { createLogger } from '../../logger.js';
import type { AuthRepository, UserProfileRecord } from './repository.js';
import { createAuthService } from './service.js';
import { createDashboardService } from '../dashboard/service.js';

const openServers: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(
    openServers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        }),
    ),
  );
});

function createTestAuthRepo(initialUsers: UserProfileRecord[]) {
  const users = new Map<string, UserProfileRecord>(initialUsers.map((u) => [u.id, { ...u }]));
  const audits: Array<{ userId: string | null; action: string }> = [];

  const repo: AuthRepository = {
    async findUserById(userId) {
      return users.get(userId) ?? null;
    },
    async updateUserById(userId, patch) {
      const existing = users.get(userId);
      if (!existing) return null;
      const updated: UserProfileRecord = {
        ...existing,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.image !== undefined ? { image: patch.image } : {}),
        updatedAt: new Date(),
      };
      users.set(userId, updated);
      return updated;
    },
    async deleteUserById(userId) {
      return users.delete(userId);
    },
    async recordAuditEvent(input) {
      audits.push({ userId: input.userId, action: input.action });
    },
  };

  return { repo, users, audits };
}

function emptyDashboard(repositories: number, indexedFiles: number): DashboardResponse {
  return {
    counts: { repositories, indexedFiles, linesAnalyzed: indexedFiles * 10, lastIndexedAt: null },
    recentRepositories: [],
    recentConversations: [],
    recentImpactReports: [],
    languageDistribution: [],
    recentActivity: [],
  };
}

describe('auth routes and user isolation', () => {
  const now = new Date('2026-12-26T00:00:00.000Z');
  const alice: UserProfileRecord = {
    id: 'user-alice',
    name: 'Alice',
    email: 'alice@example.com',
    emailVerified: true,
    image: null,
    createdAt: now,
    updatedAt: now,
    providers: ['credential'],
  };
  const bob: UserProfileRecord = {
    id: 'user-bob',
    name: 'Bob',
    email: 'bob@example.com',
    emailVerified: false,
    image: null,
    createdAt: now,
    updatedAt: now,
    providers: ['credential'],
  };

  it('returns 503 when auth backend is not configured', async () => {
    const app = createApp({ logger: createLogger('silent') });
    const server = createServer(app);
    openServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const authStatus = await fetch(`${baseUrl}/api/v1/auth/status`);
    expect(authStatus.status).toBe(200);
    expect(await authStatus.json()).toEqual({
      emailPassword: false,
      emailVerificationRequired: false,
      github: false,
      google: false,
      smtpConfigured: false,
    });

    expect((await fetch(`${baseUrl}/api/v1/me`)).status).toBe(503);
    expect((await fetch(`${baseUrl}/api/auth/get-session`)).status).toBe(503);
  });

  it('enforces 401 when unauthenticated and isolates profile & dashboard per user', async () => {
    const { repo, users, audits } = createTestAuthRepo([alice, bob]);
    const authService = createAuthService(repo);
    const dashboardService = createDashboardService({
      async getDashboardForUser(userId) {
        return userId === 'user-alice' ? emptyDashboard(2, 42) : emptyDashboard(1, 5);
      },
    });

    const app = createApp({
      logger: createLogger('silent'),
      appUrl: 'http://localhost:5173',
      authService,
      dashboardService,
      sessionResolver: async (req) => {
        const token = req.header('x-test-user');
        if (token === 'alice') return { id: alice.id, email: alice.email, name: alice.name };
        if (token === 'bob') return { id: bob.id, email: bob.email, name: bob.name };
        return null;
      },
    });
    const server = createServer(app);
    openServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // Unauthenticated
    expect((await fetch(`${baseUrl}/api/v1/me`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/v1/dashboard`)).status).toBe(401);

    // Alice reads own profile and dashboard
    const aliceMe = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { 'x-test-user': 'alice' },
    });
    expect(aliceMe.status).toBe(200);
    expect((await aliceMe.json()).email).toBe('alice@example.com');

    const aliceDash = await fetch(`${baseUrl}/api/v1/dashboard`, {
      headers: { 'x-test-user': 'alice' },
    });
    expect((await aliceDash.json()).counts.repositories).toBe(2);

    const bobDash = await fetch(`${baseUrl}/api/v1/dashboard`, {
      headers: { 'x-test-user': 'bob' },
    });
    expect((await bobDash.json()).counts.repositories).toBe(1);

    // Validation error on empty PATCH body
    const badPatch = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'PATCH',
      headers: {
        'x-test-user': 'alice',
        Origin: 'http://localhost:5173',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    expect(badPatch.status).toBe(400);

    // Alice updates profile — Bob remains untouched
    const patched = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'PATCH',
      headers: {
        'x-test-user': 'alice',
        Origin: 'http://localhost:5173',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Alice Updated' }),
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).name).toBe('Alice Updated');
    expect(users.get(bob.id)?.name).toBe('Bob');

    // Alice deletes own account — Bob remains untouched & audit recorded
    const deleted = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'alice', Origin: 'http://localhost:5173' },
    });
    expect(deleted.status).toBe(204);
    expect(users.has(alice.id)).toBe(false);
    expect(users.has(bob.id)).toBe(true);
    expect(audits.some((a) => a.action === 'account.deleted')).toBe(true);
  });
});
