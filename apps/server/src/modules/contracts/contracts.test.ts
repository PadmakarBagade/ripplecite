import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { ImpactGraphSnapshot } from '@ripplecite/analyzer';
import { createApp } from '../../app.js';
import { createLogger } from '../../logger.js';
import type {
  ContractsRepository,
  StoredContract,
  StoredContractItem,
  StoredContractResult,
} from './repository.js';
import { createContractsService } from './service.js';

const openServers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  await Promise.all(
    openServers
      .splice(0)
      .map((s) => new Promise<void>((res, rej) => s.close((e) => (e ? rej(e) : res())))),
  );
});

const BASE_SNAP = '11111111-1111-4111-8111-111111111111';
const HEAD_SNAP = '22222222-2222-4222-8222-222222222222';

function createMemoryContractsRepo(): ContractsRepository {
  const contracts = new Map<string, StoredContract>();
  const itemsByContract = new Map<string, StoredContractItem[]>();
  const resultsByContract = new Map<string, StoredContractResult[]>();

  const baseGraph: ImpactGraphSnapshot = {
    nodes: [
      {
        stableKey: 'sym:auth#login',
        kind: 'symbol',
        label: 'login',
        layer: 'service',
        filePath: 'src/auth.ts',
        bodyText: 'return 1;',
      },
      {
        stableKey: 'sym:ui#LoginForm',
        kind: 'component',
        label: 'LoginForm',
        layer: 'ui',
        filePath: 'src/LoginForm.tsx',
        bodyText: 'return <form />;',
      },
    ],
    edges: [
      {
        sourceKey: 'sym:ui#LoginForm',
        targetKey: 'sym:auth#login',
        kind: 'calls',
        confidence: 'resolved',
        evidenceFilePath: 'src/LoginForm.tsx',
        startLine: 10,
        endLine: 10,
      },
    ],
  };

  const headGraph: ImpactGraphSnapshot = {
    ...baseGraph,
    nodes: baseGraph.nodes.map((n) =>
      n.stableKey === 'sym:auth#login' ? { ...n, bodyText: 'return 2;' } : n,
    ),
  };

  return {
    async getRepositoryForUser(userId, repositoryId) {
      return userId === 'user-a' && repositoryId === 'repo-1' ? { id: 'repo-1' } : null;
    },
    async getSnapshotMeta(repositoryId, snapshotId) {
      if (repositoryId !== 'repo-1') return null;
      return snapshotId === BASE_SNAP || snapshotId === HEAD_SNAP ? { id: snapshotId } : null;
    },
    async loadSnapshotGraph(snapshotId) {
      return snapshotId === BASE_SNAP ? baseGraph : headGraph;
    },
    async createContract(input) {
      const id = randomUUID();
      const now = new Date();
      const contract: StoredContract = {
        id,
        repositoryId: input.repositoryId,
        userId: input.userId,
        version: input.version,
        parentId: input.parentId,
        title: input.title,
        goal: input.goal,
        baseSnapshotId: input.baseSnapshotId,
        status: 'draft',
        frozenAt: null,
        createdAt: now,
        updatedAt: now,
      };
      const items: StoredContractItem[] = input.items.map((i) => ({
        id: randomUUID(),
        contractId: id,
        ...i,
      }));
      contracts.set(id, contract);
      itemsByContract.set(id, items);
      resultsByContract.set(id, []);
      return { contract, items };
    },
    async listContracts(userId, repositoryId) {
      return Array.from(contracts.values()).filter(
        (c) => c.userId === userId && c.repositoryId === repositoryId,
      );
    },
    async getContractForUser(userId, contractId) {
      const c = contracts.get(contractId);
      if (!c || c.userId !== userId) return null;
      return {
        contract: c,
        items: itemsByContract.get(contractId) ?? [],
        results: resultsByContract.get(contractId) ?? [],
      };
    },
    async updateDraftContract(contractId, input) {
      const c = contracts.get(contractId)!;
      if (input.title !== undefined) c.title = input.title;
      if (input.goal !== undefined) c.goal = input.goal;
      c.updatedAt = new Date();
      if (input.items) {
        itemsByContract.set(
          contractId,
          input.items.map((i) => ({ id: randomUUID(), contractId, ...i })),
        );
      }
      return { contract: c, items: itemsByContract.get(contractId) ?? [] };
    },
    async deleteContract(contractId) {
      contracts.delete(contractId);
    },
    async freezeContract(contractId, predictedItems) {
      const c = contracts.get(contractId)!;
      c.status = 'frozen';
      c.frozenAt = new Date();
      const existing = itemsByContract.get(contractId) ?? [];
      itemsByContract.set(contractId, [
        ...existing,
        ...predictedItems.map((p) => ({
          id: randomUUID(),
          contractId,
          role: 'predicted' as const,
          nodeKey: p.nodeKey,
          changeType: null,
          evidence: p.evidence,
        })),
      ]);
      return c;
    },
    async replaceResults(contractId, headSnapshotId, results) {
      const stored: StoredContractResult[] = results.map((r) => ({
        id: randomUUID(),
        contractId,
        headSnapshotId,
        nodeKey: r.nodeKey,
        status: r.status,
        notes: r.notes,
        evidence: r.evidence,
        reviewedBy: null,
        reviewNote: null,
        reviewedAt: null,
      }));
      resultsByContract.set(contractId, stored);
      return stored;
    },
    async reviewResult(userId, resultId, reviewNote) {
      for (const [cid, list] of resultsByContract) {
        const c = contracts.get(cid);
        if (!c || c.userId !== userId) continue;
        const found = list.find((r) => r.id === resultId);
        if (found) {
          found.reviewedBy = userId;
          found.reviewNote = reviewNote;
          found.reviewedAt = new Date();
          return found;
        }
      }
      return null;
    },
  };
}

describe('Change Contracts API — freeze immutability, versioning, reconcile, review, 404 isolation', () => {
  it('enforces full contract lifecycle and cross-user 404 isolation', async () => {
    const app = createApp({
      logger: createLogger('silent'),
      contractsService: createContractsService(createMemoryContractsRepo()),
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

    // Create draft
    const createRes = await fetch(`${baseUrl}/api/v1/repositories/repo-1/contracts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({
        title: 'Refactor auth',
        baseSnapshotId: BASE_SNAP,
        items: [
          { role: 'planned', nodeKey: 'sym:auth#login', changeType: 'body' },
          { role: 'protected', nodeKey: 'sym:ui#LoginForm' },
        ],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; status: string };
    expect(created.status).toBe('draft');

    // Cross-user 404
    const cross = await fetch(`${baseUrl}/api/v1/contracts/${created.id}`, {
      headers: { 'x-test-user': 'user-b' },
    });
    expect(cross.status).toBe(404);

    // Freeze contract -> warns that protected LoginForm is in predicted list
    const freezeRes = await fetch(`${baseUrl}/api/v1/contracts/${created.id}/freeze`, {
      method: 'POST',
      headers: { 'x-test-user': 'user-a' },
    });
    expect(freezeRes.status).toBe(200);
    const frozen = (await freezeRes.json()) as {
      status: string;
      protectedWarnings: string[];
    };
    expect(frozen.status).toBe('frozen');
    expect(frozen.protectedWarnings.length).toBeGreaterThan(0);

    // Immutability check: editing frozen contract returns 409
    const editRes = await fetch(`${baseUrl}/api/v1/contracts/${created.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({ title: 'Sneaky edit' }),
    });
    expect(editRes.status).toBe(409);

    // Versioning creates v2 draft keeping v1 frozen
    const verRes = await fetch(`${baseUrl}/api/v1/contracts/${created.id}/version`, {
      method: 'POST',
      headers: { 'x-test-user': 'user-a' },
    });
    expect(verRes.status).toBe(201);
    const v2 = (await verRes.json()) as { version: number; status: string; parentId: string };
    expect(v2.version).toBe(2);
    expect(v2.status).toBe('draft');
    expect(v2.parentId).toBe(created.id);

    // Reconcile frozen v1 against head snapshot
    const recRes = await fetch(`${baseUrl}/api/v1/contracts/${created.id}/reconcile`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({ headSnapshotId: HEAD_SNAP }),
    });
    expect(recRes.status).toBe(200);
    const recBody = (await recRes.json()) as {
      results: Array<{ id: string; nodeKey: string; status: string }>;
    };
    const missed = recBody.results.find((r) => r.status === 'possibly_missed');
    expect(missed).toBeTruthy();

    // Mark possibly_missed as reviewed with note (preserves original status)
    const revRes = await fetch(`${baseUrl}/api/v1/contract-results/${missed!.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({ reviewNote: 'Verified manually no UI change needed' }),
    });
    expect(revRes.status).toBe(200);
    const revBody = (await revRes.json()) as { status: string; reviewNote: string };
    expect(revBody.status).toBe('possibly_missed');
    expect(revBody.reviewNote).toBe('Verified manually no UI change needed');

    // Export Markdown
    const expRes = await fetch(`${baseUrl}/api/v1/contracts/${created.id}/export`, {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(expRes.status).toBe(200);
    const md = await expRes.text();
    expect(md).toContain('Refactor auth');
    expect(md).toContain('Verified manually no UI change needed');
  });
});
