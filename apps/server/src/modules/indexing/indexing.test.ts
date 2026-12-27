import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CoverageReport } from '@ripplecite/shared';
import { createApp } from '../../app.js';
import { createLogger } from '../../logger.js';
import { fetchRepositorySafely, cleanupTempDir } from './git.js';
import type { IndexJobRecord, IndexingRepository, PublishSnapshotInput } from './repository.js';
import { createIndexingService } from './service.js';

const tempDirs: string[] = [];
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
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

async function createFixtureGitRepo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-git-fixture-'));
  tempDirs.push(dir);
  const run = (args: string[]) =>
    execFileSync('git', args, {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    });

  run(['init', '-b', 'main']);
  await fs.mkdir(path.join(dir, 'src'), { recursive: true });
  await fs.writeFile(path.join(dir, 'src/index.ts'), 'export function main() { return 1; }\n');
  await fs.writeFile(path.join(dir, '.env'), 'SECRET_KEY=should_never_be_stored\n');
  run(['add', '.']);
  run(['commit', '-m', 'initial']);
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir }).toString('utf8').trim();
  return { dir, sha };
}

function makeInMemoryIndexingRepo(ownerUserId: string, repoId: string) {
  let currentSnapshotId: string | null = null;
  let lastCommitSha: string | null = null;
  const snapshots = new Map<string, { commitSha: string; coverage: CoverageReport }>();
  const jobs = new Map<string, IndexJobRecord>();
  const blobsByHash = new Map<string, string>();
  const publishedInputs: PublishSnapshotInput[] = [];

  const repo: IndexingRepository = {
    async findRepositoryForUser(userId, id) {
      if (userId !== ownerUserId || id !== repoId) return null;
      return {
        id: repoId,
        fullName: 'acme/fixture',
        isPrivate: false,
        trackedBranch: 'main',
        currentSnapshotId,
        excludePatterns: [],
        installationGithubId: null,
      };
    },
    async findActiveJobForRepo(id) {
      return (
        [...jobs.values()].find(
          (j) => j.repositoryId === id && (j.status === 'pending' || j.status === 'processing'),
        ) ?? null
      );
    },
    async createJob(id, type) {
      const jobId = `22222222-2222-4222-8222-${String(jobs.size + 1).padStart(12, '0')}`;
      const now = new Date();
      const rec: IndexJobRecord = {
        id: jobId,
        repositoryId: id,
        type,
        status: 'pending',
        stage: 'fetch',
        progress: 0,
        commitSha: null,
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      };
      jobs.set(jobId, rec);
      return rec;
    },
    async findJobForUser(userId, jobId) {
      if (userId !== ownerUserId) return null;
      return jobs.get(jobId) ?? null;
    },
    async listJobsForRepo(userId, id) {
      if (userId !== ownerUserId) return [];
      return [...jobs.values()].filter((j) => j.repositoryId === id).reverse();
    },
    async updateJobProgress(jobId, patch) {
      const curr = jobs.get(jobId);
      if (!curr) return null;
      const updated = { ...curr, ...patch, updatedAt: new Date() };
      jobs.set(jobId, updated);
      return updated;
    },
    async cancelJobForUser(userId, jobId) {
      if (userId !== ownerUserId) return null;
      const curr = jobs.get(jobId);
      if (!curr) return null;
      const updated = { ...curr, status: 'cancelled' as const, updatedAt: new Date() };
      jobs.set(jobId, updated);
      return updated;
    },
    async getLatestCoverageForRepo(userId, id) {
      if (userId !== ownerUserId || id !== repoId || !currentSnapshotId) return null;
      const snap = snapshots.get(currentSnapshotId);
      return snap
        ? { ...snap.coverage, snapshotId: currentSnapshotId, commitSha: snap.commitSha }
        : null;
    },
    async getLastIndexedCommitSha() {
      return lastCommitSha;
    },
    async publishSnapshotAtomically(input) {
      publishedInputs.push(input);
      for (const f of input.files) {
        blobsByHash.set(f.contentHash, f.redactedContent);
      }
      const snapId = `33333333-3333-4333-8333-${String(snapshots.size + 1).padStart(12, '0')}`;
      snapshots.set(snapId, { commitSha: input.commitSha, coverage: input.coverage });
      currentSnapshotId = snapId;
      lastCommitSha = input.commitSha;
      return { snapshotId: snapId };
    },
    async cleanupSnapshotRetention() {},
    async failStaleJobs() {
      return 0;
    },
  };

  return {
    repo,
    getCurrentSnapshotId: () => currentSnapshotId,
    blobsByHash,
    publishedInputs,
  };
}

describe('Indexing pipeline, git safety, failure resilience, and user isolation', () => {
  const repoUuid = '00000000-0000-4000-8000-000000000001';

  it('clones safely into temp dir, detects force-push fallback, and cleans up temp dir', async () => {
    const fixture = await createFixtureGitRepo();
    const fetched = await fetchRepositorySafely({
      remoteUrl: fixture.dir,
      branch: 'main',
      previousCommitSha: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
    });
    expect(fetched.commitSha).toBe(fixture.sha);
    expect(fetched.forcePushFallback).toBe(true);
    await cleanupTempDir(fetched.tempDir);
    await expect(fs.stat(fetched.tempDir)).rejects.toThrow();
  });

  it('indexes fixture repo, preserves previous snapshot on failure, and enforces cross-user 404', async () => {
    const fixture = await createFixtureGitRepo();
    const store = makeInMemoryIndexingRepo('user-a', repoUuid);

    let shouldFail = false;
    const service = createIndexingService({
      repo: store.repo,
      limits: {
        maxFiles: 5000,
        maxFileBytes: 512_000,
        maxRepoBytes: 200 * 1024 * 1024,
        fileParseTimeoutMs: 5000,
      },
      logger: createLogger('silent'),
      fetchRepo: async () => {
        if (shouldFail) {
          throw new Error('Simulated clone failure');
        }
        return fetchRepositorySafely({
          remoteUrl: fixture.dir,
          branch: 'main',
          previousCommitSha: null,
        });
      },
    });

    // 1. Trigger and run successful initial index
    const job1 = await service.triggerSync('user-a', repoUuid, 'initial');
    await service.runJob({ jobId: job1.id, userId: 'user-a', repositoryId: repoUuid });

    const done1 = await service.getJob('user-a', job1.id);
    expect(done1?.status).toBe('completed');
    expect(done1?.progress).toBe(100);
    const firstSnapshotId = store.getCurrentSnapshotId();
    expect(firstSnapshotId).toBeTruthy();

    // .env was excluded and never stored
    for (const content of store.blobsByHash.values()) {
      expect(content).not.toContain('should_never_be_stored');
    }

    // 2. Subsequent failed run leaves the first good snapshot usable
    shouldFail = true;
    const job2 = await service.triggerSync('user-a', repoUuid, 'manual');
    await service.runJob({ jobId: job2.id, userId: 'user-a', repositoryId: repoUuid });
    const failed2 = await service.getJob('user-a', job2.id);
    expect(failed2?.status).toBe('failed');
    expect(store.getCurrentSnapshotId()).toBe(firstSnapshotId);

    // 3. Cross-user 404 isolation across sync, jobs, coverage, SSE, and cancel
    const app = createApp({
      logger: createLogger('silent'),
      appUrl: 'http://localhost:5173',
      indexingService: service,
      sessionResolver: async (req) => {
        const uid = req.header('x-test-user');
        if (uid === 'user-a') return { id: 'user-a', email: 'a@example.com', name: 'Alice' };
        if (uid === 'user-b') return { id: 'user-b', email: 'b@example.com', name: 'Bob' };
        return null;
      },
    });
    const server = createServer(app);
    openServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    expect(
      (
        await fetch(`${baseUrl}/api/v1/repositories/${repoUuid}/sync`, {
          method: 'POST',
          headers: { 'x-test-user': 'user-b', Origin: 'http://localhost:5173' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/repositories/${repoUuid}/jobs`, {
          headers: { 'x-test-user': 'user-b' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/repositories/${repoUuid}/coverage`, {
          headers: { 'x-test-user': 'user-b' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/jobs/${job1.id}/events`, {
          headers: { 'x-test-user': 'user-b' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/jobs/${job1.id}/cancel`, {
          method: 'POST',
          headers: { 'x-test-user': 'user-b', Origin: 'http://localhost:5173' },
        })
      ).status,
    ).toBe(404);

    // Owner receives coverage and SSE stream
    const covRes = await fetch(`${baseUrl}/api/v1/repositories/${repoUuid}/coverage`, {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(covRes.status).toBe(200);
    expect((await covRes.json()).parsedCount).toBe(1);

    const sseRes = await fetch(`${baseUrl}/api/v1/jobs/${job1.id}/events`, {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    const sseBody = await sseRes.text();
    expect(sseBody).toContain('event: progress');
    expect(sseBody).toContain('"status":"completed"');
  });
});
