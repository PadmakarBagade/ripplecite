import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { BacktestRunDto } from '@ripplecite/shared';
import { TRUST_SCORE_CAVEAT } from '@ripplecite/analyzer';
import { createApp } from '../../app.js';
import { createLogger } from '../../logger.js';
import type { StoredEdgeDecisionRow, TrustRepository } from './repository.js';
import { createTrustService } from './service.js';

const openServers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  await Promise.all(
    openServers
      .splice(0)
      .map((s) => new Promise<void>((res, rej) => s.close((e) => (e ? rej(e) : res())))),
  );
});

function createMemoryTrustRepo(): TrustRepository {
  const decisions = new Map<string, StoredEdgeDecisionRow>();
  const backtests: BacktestRunDto[] = [];

  return {
    async getRepositoryForUser(userId, repositoryId) {
      return userId === 'user-a' && repositoryId === 'repo-1'
        ? { id: 'repo-1', currentSnapshotId: 'snap-1' }
        : null;
    },
    async getSnapshotMeta(snapshotId) {
      return { id: snapshotId, commitSha: 'abc1234', analyzerVersion: '1.0.0' };
    },
    async listCandidateEdges() {
      return [
        {
          sourceKey: 'sym:loader#load',
          targetKey: 'sym:plugin#run',
          kind: 'calls',
          reason: 'Dynamic import candidate',
          confidence: 'heuristic',
          sourceHash: 'h-src-1',
          targetHash: 'h-tgt-1',
        },
      ];
    },
    async listEdgeDecisions(userId, repositoryId) {
      return Array.from(decisions.values()).filter(
        (d) => d.userId === userId && d.repositoryId === repositoryId,
      );
    },
    async upsertEdgeDecision(input) {
      const key = `${input.sourceKey}|${input.kind}|${input.targetKey}`;
      const now = new Date();
      const row: StoredEdgeDecisionRow = {
        id: decisions.get(key)?.id ?? randomUUID(),
        ...input,
        stale: false,
        createdAt: decisions.get(key)?.createdAt ?? now,
        updatedAt: now,
      };
      decisions.set(key, row);
      return row;
    },
    async deleteEdgeDecision(input) {
      const key = `${input.sourceKey}|${input.kind}|${input.targetKey}`;
      return decisions.delete(key);
    },
    async listBacktestRuns() {
      return backtests;
    },
    async countPublishedSnapshots() {
      return 3;
    },
    async createBacktestRun(input) {
      const run: BacktestRunDto = {
        id: randomUUID(),
        ...input,
        caveat: TRUST_SCORE_CAVEAT,
        createdAt: new Date().toISOString(),
      };
      backtests.push(run);
      return run;
    },
  };
}

describe('Trust & Edge Decisions API (Phase 7B)', () => {
  it('supports confirm, reject (hidden while hashes match), undo, backtest not_enough_history, and 404 isolation', async () => {
    const app = createApp({
      logger: createLogger('silent'),
      trustService: createTrustService(createMemoryTrustRepo()),
      sessionResolver: async (req) => {
        const userId = req.header('x-test-user');
        return userId
          ? { id: userId, email: `${userId}@example.com`, name: userId, emailVerified: true }
          : null;
      },
    });
    const server = createServer(app);
    openServers.push(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // Cross-user 404
    const cross = await fetch(`${baseUrl}/api/v1/repositories/repo-1/unresolved-links`, {
      headers: { 'x-test-user': 'user-b' },
    });
    expect(cross.status).toBe(404);

    // Owner confirms link
    const confirmRes = await fetch(`${baseUrl}/api/v1/repositories/repo-1/edge-decisions`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({
        sourceKey: 'sym:loader#load',
        targetKey: 'sym:plugin#run',
        kind: 'calls',
        decision: 'confirm',
        sourceHash: 'h-src-1',
        targetHash: 'h-tgt-1',
        note: 'Verified locally',
      }),
    });
    expect(confirmRes.status).toBe(200);

    // Owner rejects -> hidden from unresolved list while hashes match
    await fetch(`${baseUrl}/api/v1/repositories/repo-1/edge-decisions`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({
        sourceKey: 'sym:loader#load',
        targetKey: 'sym:plugin#run',
        kind: 'calls',
        decision: 'reject',
        sourceHash: 'h-src-1',
        targetHash: 'h-tgt-1',
      }),
    });
    const listAfterReject = await fetch(`${baseUrl}/api/v1/repositories/repo-1/unresolved-links`, {
      headers: { 'x-test-user': 'user-a' },
    });
    const rejectedBody = (await listAfterReject.json()) as { links: unknown[] };
    expect(rejectedBody.links).toHaveLength(0);

    // Undo decision -> candidate reappears
    const undoRes = await fetch(`${baseUrl}/api/v1/repositories/repo-1/edge-decisions`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({
        sourceKey: 'sym:loader#load',
        targetKey: 'sym:plugin#run',
        kind: 'calls',
      }),
    });
    expect(undoRes.status).toBe(204);
    const listAfterUndo = await fetch(`${baseUrl}/api/v1/repositories/repo-1/unresolved-links`, {
      headers: { 'x-test-user': 'user-a' },
    });
    const undoBody = (await listAfterUndo.json()) as { links: unknown[] };
    expect(undoBody.links).toHaveLength(1);

    // Backtest reports not_enough_history honestly
    const btRes = await fetch(`${baseUrl}/api/v1/repositories/repo-1/backtests`, {
      method: 'POST',
      headers: { 'x-test-user': 'user-a' },
    });
    expect(btRes.status).toBe(201);
    const btBody = (await btRes.json()) as { status: string; sampleSize: number; caveat: string };
    expect(btBody.status).toBe('not_enough_history');
    expect(btBody.sampleSize).toBe(3);
    expect(btBody.caveat).toBe(TRUST_SCORE_CAVEAT);
  });
});
