import { createHmac, generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { createLogger } from '../../logger.js';
import { createAuthService } from '../auth/service.js';
import type { AuthRepository } from '../auth/repository.js';
import { createRepositoriesService } from '../repositories/service.js';
import type { RepositoriesRepository, RepositoryRecord } from '../repositories/repository.js';
import { createGitHubAppJwt, createGitHubClient, mapGitHubHttpError } from './client.js';
import type { GitHubInstallationRecord, GitHubRepository } from './repository.js';
import { createGitHubService } from './service.js';
import { verifyGitHubWebhookSignature } from './webhook.js';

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

function signPayload(body: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

function makeHarness(options: {
  webhookSecret?: string;
  oauthToken?: string | null;
  userInstallations?: Array<{
    id: number;
    account: { login: string; type: string };
    suspended_at: string | null;
  }>;
  repoLookup?: (owner: string, repo: string) => Response;
  maxRepoBytes?: number;
}) {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const deliveries = new Set<string>();
  const installations = new Map<string, GitHubInstallationRecord>();
  const repos = new Map<string, RepositoryRecord>();
  const audits: Array<{ userId: string | null; action: string }> = [];
  const purgedInstallations: string[][] = [];
  const purgedRepos: Array<{ instIds: string[]; repoIds: number[] }> = [];

  const authRepo: AuthRepository = {
    async findUserById() {
      return null;
    },
    async getProviderAccessToken(userId, providerId) {
      if (userId === 'user-a' && providerId === 'github') {
        return options.oauthToken === undefined ? 'gho_valid_user_a' : options.oauthToken;
      }
      return null;
    },
    async updateUserById() {
      return null;
    },
    async deleteUserById() {
      return false;
    },
    async recordAuditEvent(input) {
      audits.push({ userId: input.userId, action: input.action });
    },
  };

  const repositoriesRepo: RepositoriesRepository = {
    async listByUser(userId) {
      return [...repos.values()].filter((r) => r.userId === userId);
    },
    async listConnectedGithubRepoIdsByUser(userId) {
      return new Set(
        [...repos.values()].filter((r) => r.userId === userId).map((r) => r.githubRepoId),
      );
    },
    async findByIdForUser(userId, id) {
      const r = repos.get(id);
      return r && r.userId === userId ? r : null;
    },
    async findByUserAndGithubRepoId(userId, githubRepoId) {
      return (
        [...repos.values()].find((r) => r.userId === userId && r.githubRepoId === githubRepoId) ??
        null
      );
    },
    async create(input) {
      const id = `00000000-0000-4000-8000-${String(repos.size + 1).padStart(12, '0')}`;
      const now = new Date();
      const record: RepositoryRecord = {
        id,
        userId: input.userId,
        installationId: input.installationId,
        githubRepoId: input.githubRepoId,
        fullName: input.fullName,
        isPrivate: input.isPrivate,
        defaultBranch: input.defaultBranch,
        trackedBranch: input.trackedBranch,
        currentSnapshotId: null,
        status: 'pending',
        excludePatterns: [],
        aiConsentAt: null,
        createdAt: now,
        updatedAt: now,
      };
      repos.set(id, record);
      return record;
    },
    async updateForUser(userId, id, patch) {
      const r = repos.get(id);
      if (!r || r.userId !== userId) return null;
      const updated = {
        ...r,
        ...(patch.trackedBranch !== undefined ? { trackedBranch: patch.trackedBranch } : {}),
        ...(patch.excludePatterns !== undefined ? { excludePatterns: patch.excludePatterns } : {}),
        ...(patch.aiConsentAt !== undefined ? { aiConsentAt: patch.aiConsentAt } : {}),
        updatedAt: new Date(),
      };
      repos.set(id, updated);
      return updated;
    },
    async deleteForUser(userId, id) {
      const r = repos.get(id);
      if (!r || r.userId !== userId) return false;
      return repos.delete(id);
    },
    async purgeByInstallationRecordIds(ids) {
      purgedInstallations.push(ids);
      return ids.length;
    },
    async purgeByGithubRepoIds(instIds, repoIds) {
      purgedRepos.push({ instIds, repoIds });
      return repoIds.length;
    },
  };

  const ghRepo: GitHubRepository = {
    async listInstallationsByUser(userId) {
      return [...installations.values()].filter((i) => i.userId === userId);
    },
    async findInstallationRecordByIdForUser(userId, recordId) {
      const i = installations.get(recordId);
      return i && i.userId === userId ? i : null;
    },
    async findInstallationRecordsByGithubId(installationId) {
      return [...installations.values()].filter((i) => i.installationId === installationId);
    },
    async upsertInstallation(input) {
      const id = `11111111-1111-4111-8111-${String(installations.size + 1).padStart(12, '0')}`;
      const now = new Date();
      const rec: GitHubInstallationRecord = { id, ...input, createdAt: now, updatedAt: now };
      installations.set(id, rec);
      return rec;
    },
    async updateStatusByGithubInstallationId(installationId, status) {
      const matched = [...installations.values()].filter(
        (i) => i.installationId === installationId,
      );
      for (const m of matched) {
        installations.set(m.id, { ...m, status, updatedAt: new Date() });
      }
      return matched;
    },
    async deleteByGithubInstallationId(installationId) {
      const matched = [...installations.values()].filter(
        (i) => i.installationId === installationId,
      );
      for (const m of matched) {
        installations.delete(m.id);
      }
      return matched;
    },
    async recordWebhookDelivery(deliveryId) {
      if (deliveries.has(deliveryId)) return false;
      deliveries.add(deliveryId);
      return true;
    },
  };

  const fetchMock: typeof fetch = vi.fn(async (input) => {
    const url = String(input);
    if (url.includes('/user/installations')) {
      return new Response(JSON.stringify({ installations: options.userInstallations ?? [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/app/installations/') && url.endsWith('/access_tokens')) {
      return new Response(
        JSON.stringify({
          token: 'ghs_in_memory_only',
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    }
    const repoMatch = url.match(/\/repos\/([^/]+)\/([^/?]+)$/);
    if (repoMatch && options.repoLookup) {
      return options.repoLookup(repoMatch[1]!, repoMatch[2]!);
    }
    return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
  });

  const authService = createAuthService(authRepo);
  const repositoriesService = createRepositoriesService(repositoriesRepo);
  const client = createGitHubClient({
    appId: '12345',
    privateKey,
    fetchImpl: fetchMock,
    maxRetries: 0,
  });
  const githubService = createGitHubService({
    repo: ghRepo,
    client,
    authService,
    repositoriesService,
    flags: {
      appSlug: 'ripplecite-test',
      oauthConfigured: true,
      webhookSecret: options.webhookSecret ?? 'whsec_test_secret',
      maxRepoBytes: options.maxRepoBytes ?? 200 * 1024 * 1024,
    },
  });

  const app = createApp({
    logger: createLogger('silent'),
    appUrl: 'http://localhost:5173',
    githubWebhookSecret: options.webhookSecret ?? 'whsec_test_secret',
    maxRepoBytes: options.maxRepoBytes ?? 200 * 1024 * 1024,
    authService,
    repositoriesService,
    githubService,
    sessionResolver: async (req) => {
      const uid = req.header('x-test-user');
      if (uid === 'user-a') return { id: 'user-a', email: 'a@example.com', name: 'Alice' };
      if (uid === 'user-b') return { id: 'user-b', email: 'b@example.com', name: 'Bob' };
      return null;
    },
  });

  return { app, audits, installations, purgedInstallations, purgedRepos, repos, client, fetchMock };
}

async function listen(app: ReturnType<typeof createApp>) {
  const server = createServer(app);
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('GitHub integration, webhooks, spoof prevention, and error paths', () => {
  it('verifies webhook signatures with constant-time HMAC-SHA256', () => {
    const raw = Buffer.from('{"action":"ping"}');
    const valid = signPayload(raw.toString('utf8'), 'secret-1');
    expect(verifyGitHubWebhookSignature(raw, valid, 'secret-1')).toBe(true);
    expect(verifyGitHubWebhookSignature(raw, valid, 'wrong-secret')).toBe(false);
    expect(verifyGitHubWebhookSignature(raw, 'sha256=deadbeef', 'secret-1')).toBe(false);
    expect(verifyGitHubWebhookSignature(raw, undefined, 'secret-1')).toBe(false);
    expect(verifyGitHubWebhookSignature(Buffer.from('tampered'), valid, 'secret-1')).toBe(false);
  });

  it('rejects invalid webhook signatures, deduplicates deliveries, and purges on suspend/remove', async () => {
    const h = makeHarness({ webhookSecret: 'whsec_test' });
    await h.installations.set('inst-rec-1', {
      id: 'inst-rec-1',
      userId: 'user-a',
      installationId: 42,
      accountLogin: 'acme',
      accountType: 'Organization',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const baseUrl = await listen(h.app);

    const payload = JSON.stringify({ action: 'suspend', installation: { id: 42 } });
    const bad = await fetch(`${baseUrl}/api/v1/webhooks/github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Delivery': 'del-1',
        'X-GitHub-Event': 'installation',
        'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64),
      },
      body: payload,
    });
    expect(bad.status).toBe(401);

    const sig = signPayload(payload, 'whsec_test');
    const ok1 = await fetch(`${baseUrl}/api/v1/webhooks/github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Delivery': 'del-1',
        'X-GitHub-Event': 'installation',
        'X-Hub-Signature-256': sig,
      },
      body: payload,
    });
    expect(ok1.status).toBe(200);
    expect(await ok1.json()).toEqual({
      ok: true,
      deduplicated: false,
      actionTaken: 'installation_suspended_and_purged',
    });
    expect(h.purgedInstallations).toEqual([['inst-rec-1']]);

    // Duplicate delivery is safely ignored
    const dup = await fetch(`${baseUrl}/api/v1/webhooks/github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Delivery': 'del-1',
        'X-GitHub-Event': 'installation',
        'X-Hub-Signature-256': sig,
      },
      body: payload,
    });
    expect(dup.status).toBe(200);
    expect((await dup.json()).deduplicated).toBe(true);
    expect(h.purgedInstallations).toHaveLength(1);
  });

  it('blocks spoofed installation_id callbacks and links only verified installations', async () => {
    const h = makeHarness({
      userInstallations: [
        { id: 777, account: { login: 'alice', type: 'User' }, suspended_at: null },
      ],
    });
    const baseUrl = await listen(h.app);

    // Spoofed installation ID not in user's GitHub OAuth installations
    const spoof = await fetch(`${baseUrl}/api/v1/github/setup?installation_id=99999`, {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(spoof.status).toBe(403);
    expect((await spoof.json()).error.code).toBe('INSTALLATION_ACCESS_DENIED');
    expect(h.audits.some((a) => a.action === 'github.installation.spoof_blocked')).toBe(true);

    // Legitimate installation linked
    const valid = await fetch(`${baseUrl}/api/v1/github/setup?installation_id=777`, {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(valid.status).toBe(200);
    expect((await valid.json()).accountLogin).toBe('alice');
  });

  it('validates public URLs, enforces size pre-check, handles errors, and isolates users', async () => {
    const h = makeHarness({
      maxRepoBytes: 1024 * 1024, // 1 MB
      repoLookup(owner, repo) {
        if (repo === 'huge') {
          return new Response(
            JSON.stringify({
              id: 2,
              full_name: `${owner}/${repo}`,
              name: repo,
              owner: { login: owner },
              private: false,
              default_branch: 'main',
              size: 5000, // ~5 MB
              description: null,
              language: 'TypeScript',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (repo === 'secret') {
          return new Response(
            JSON.stringify({
              id: 3,
              full_name: `${owner}/${repo}`,
              name: repo,
              owner: { login: owner },
              private: true,
              default_branch: 'main',
              size: 10,
              description: null,
              language: 'TypeScript',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            id: 1,
            full_name: `${owner}/${repo}`,
            name: repo,
            owner: { login: owner },
            private: false,
            default_branch: 'main',
            size: 120,
            description: 'Demo',
            language: 'TypeScript',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    const baseUrl = await listen(h.app);

    // SSRF rejection
    const ssrf = await fetch(`${baseUrl}/api/v1/repositories`, {
      method: 'POST',
      headers: {
        'x-test-user': 'user-a',
        Origin: 'http://localhost:5173',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ source: 'public_url', url: 'http://127.0.0.1/admin/repo' }),
    });
    expect(ssrf.status).toBe(400);

    // Size pre-check
    const huge = await fetch(`${baseUrl}/api/v1/repositories`, {
      method: 'POST',
      headers: {
        'x-test-user': 'user-a',
        Origin: 'http://localhost:5173',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ source: 'public_url', url: 'https://github.com/acme/huge' }),
    });
    expect(huge.status).toBe(422);
    expect((await huge.json()).error.code).toBe('REPO_TOO_LARGE');

    // Private repo via public URL rejected
    const priv = await fetch(`${baseUrl}/api/v1/repositories`, {
      method: 'POST',
      headers: {
        'x-test-user': 'user-a',
        Origin: 'http://localhost:5173',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ source: 'public_url', url: 'https://github.com/acme/secret' }),
    });
    expect(priv.status).toBe(403);
    expect((await priv.json()).error.code).toBe('REPOSITORY_PRIVATE');

    // Valid import succeeds for user A
    const createdRes = await fetch(`${baseUrl}/api/v1/repositories`, {
      method: 'POST',
      headers: {
        'x-test-user': 'user-a',
        Origin: 'http://localhost:5173',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ source: 'public_url', url: 'https://github.com/acme/demo' }),
    });
    expect(createdRes.status).toBe(201);
    const created = await createdRes.json();

    // User B gets 404 on User A's repository
    expect(
      (
        await fetch(`${baseUrl}/api/v1/repositories/${created.id}`, {
          headers: { 'x-test-user': 'user-b' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/repositories/${created.id}`, {
          method: 'DELETE',
          headers: { 'x-test-user': 'user-b', Origin: 'http://localhost:5173' },
        })
      ).status,
    ).toBe(404);
  });

  it('maps 401/403/404/422/rate-limit errors and mints RS256 App JWTs', () => {
    expect(mapGitHubHttpError(401, new Headers()).code).toBe('GITHUB_UNAUTHORIZED');
    expect(mapGitHubHttpError(403, new Headers()).code).toBe('GITHUB_FORBIDDEN');
    expect(mapGitHubHttpError(404, new Headers()).code).toBe('GITHUB_NOT_FOUND');
    expect(mapGitHubHttpError(422, new Headers()).code).toBe('GITHUB_VALIDATION_FAILED');

    const rlHeaders = new Headers({
      'x-ratelimit-remaining': '0',
      'x-ratelimit-reset': '1800000000',
    });
    const rlErr = mapGitHubHttpError(403, rlHeaders);
    expect(rlErr.status).toBe(429);
    expect(rlErr.code).toBe('GITHUB_RATE_LIMITED');
    expect(rlErr.resetAt).toBeTruthy();

    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const jwt = createGitHubAppJwt('999', privateKey, 1_700_000_000);
    expect(jwt.split('.')).toHaveLength(3);
  });
});
