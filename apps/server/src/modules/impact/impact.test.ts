import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { ImpactGraphSnapshot } from '@ripplecite/analyzer';
import { createApp } from '../../app.js';
import { createLogger } from '../../logger.js';
import type { ImpactRepository, StoredComparisonRow, StoredReportRow } from './repository.js';
import { createImpactService } from './service.js';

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

async function startTestApp(impactService: ReturnType<typeof createImpactService>) {
  const app = createApp({
    logger: createLogger('silent'),
    impactService,
    sessionResolver: async (req) => {
      const userId = req.header('x-test-user');
      if (!userId) return null;
      return {
        id: userId,
        email: `${userId}@example.com`,
        name: userId,
        emailVerified: true,
      };
    },
  });
  const server = createServer(app);
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return `http://127.0.0.1:${port}`;
}

function createMemoryImpactRepo(): ImpactRepository {
  const repos = new Map<
    string,
    { id: string; userId: string; currentSnapshotId: string | null; fullName: string }
  >([
    [
      'repo-1',
      {
        id: 'repo-1',
        userId: 'user-a',
        currentSnapshotId: '11111111-1111-4111-8111-111111111111',
        fullName: 'acme/app',
      },
    ],
  ]);

  const snapBase: ImpactGraphSnapshot = {
    nodes: [
      {
        stableKey: 'sym:auth#login',
        kind: 'symbol',
        label: 'login',
        layer: 'service',
        filePath: 'src/auth.ts',
        symbolName: 'login',
        signature: '(email: string)',
        bodyText: 'return true;',
      },
      {
        stableKey: 'sym:api#handleLogin',
        kind: 'route',
        label: 'POST /login',
        layer: 'api',
        filePath: 'src/routes.ts',
        symbolName: 'handleLogin',
      },
    ],
    edges: [
      {
        sourceKey: 'sym:api#handleLogin',
        targetKey: 'sym:auth#login',
        kind: 'calls',
        confidence: 'resolved',
        evidenceFilePath: 'src/routes.ts',
        startLine: 12,
        endLine: 12,
      },
    ],
  };

  const snapHead: ImpactGraphSnapshot = {
    nodes: [
      {
        ...snapBase.nodes[0]!,
        signature: '(email: string, mfaCode: string)',
      },
      snapBase.nodes[1]!,
    ],
    edges: snapBase.edges,
  };

  const snapMap = new Map<string, ImpactGraphSnapshot>([
    ['11111111-1111-4111-8111-111111111111', snapBase],
    ['22222222-2222-4222-8222-222222222222', snapHead],
  ]);

  const comparisons = new Map<string, StoredComparisonRow>();
  const reports = new Map<string, StoredReportRow>();
  const changedByReport = new Map<
    string,
    Parameters<ImpactRepository['createImpactReport']>[0]['changed']
  >();
  const impactsByReport = new Map<
    string,
    Parameters<ImpactRepository['createImpactReport']>[0]['impacts']
  >();

  return {
    async getRepositoryForUser(userId, repositoryId) {
      const r = repos.get(repositoryId);
      if (!r || r.userId !== userId) return null;
      return { id: r.id, currentSnapshotId: r.currentSnapshotId, fullName: r.fullName };
    },
    async listSnapshots(repositoryId) {
      if (repositoryId !== 'repo-1') return [];
      return [
        {
          id: '11111111-1111-4111-8111-111111111111',
          commitSha: 'aaaaaaa1111111',
          analyzerVersion: '1.0.0',
          status: 'published',
          publishedAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          commitSha: 'bbbbbbb2222222',
          analyzerVersion: '1.0.0',
          status: 'published',
          publishedAt: '2026-12-02T00:00:00.000Z',
        },
      ];
    },
    async getSnapshotMeta(repositoryId, snapshotId) {
      if (repositoryId !== 'repo-1' || !snapMap.has(snapshotId)) return null;
      return {
        id: snapshotId,
        commitSha: snapshotId.startsWith('1111') ? 'aaaaaaa1111111' : 'bbbbbbb2222222',
      };
    },
    async loadSnapshotGraph(snapshotId) {
      return snapMap.get(snapshotId) ?? { nodes: [], edges: [] };
    },
    async getCiResultsForCommit(_repositoryId, commitSha) {
      if (commitSha === 'bbbbbbb2222222') {
        return [
          {
            id: 'ci-1',
            commitSha,
            checkName: 'vitest',
            conclusion: 'failure',
            annotations: [],
          },
        ];
      }
      return [];
    },
    async createComparison(input) {
      const row: StoredComparisonRow = { id: randomUUID(), ...input };
      comparisons.set(row.id, row);
      return row;
    },
    async getComparison(comparisonId) {
      return comparisons.get(comparisonId) ?? null;
    },
    async createImpactReport(input) {
      const id = randomUUID();
      const row: StoredReportRow = {
        id,
        repositoryId: input.repositoryId,
        comparisonId: input.comparisonId,
        whatIfInput: input.whatIfInput,
        summary: input.summary,
        limits: input.limits,
        priority: input.priority,
        createdAt: new Date(),
      };
      reports.set(id, row);
      changedByReport.set(id, input.changed);
      impactsByReport.set(id, input.impacts);
      return row;
    },
    async listImpactReports(repositoryId) {
      return Array.from(reports.values()).filter((r) => r.repositoryId === repositoryId);
    },
    async getImpactReportForUser(userId, reportId) {
      const row = reports.get(reportId);
      if (!row) return null;
      const repo = repos.get(row.repositoryId);
      if (!repo || repo.userId !== userId) return null;
      return row;
    },
    async getReportChangedItems(reportId) {
      return changedByReport.get(reportId) ?? [];
    },
    async getReportImpactItems(reportId) {
      return impactsByReport.get(reportId) ?? [];
    },
  };
}

describe('Impact API routes & cross-user isolation', () => {
  it('runs what-if, snapshot comparison with CI failure, graph-diff, markdown export, and returns 404 cross-user', async () => {
    const baseUrl = await startTestApp(createImpactService(createMemoryImpactRepo()));

    // Cross-user isolation on snapshots & what-if
    const crossSnap = await fetch(`${baseUrl}/api/v1/repositories/repo-1/snapshots`, {
      headers: { 'x-test-user': 'user-b' },
    });
    expect(crossSnap.status).toBe(404);

    const crossWhatIf = await fetch(`${baseUrl}/api/v1/repositories/repo-1/impact/what-if`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-b' },
      body: JSON.stringify({ nodeKey: 'sym:auth#login', changeType: 'signature' }),
    });
    expect(crossWhatIf.status).toBe(404);

    // Owner runs what-if
    const whatIfRes = await fetch(`${baseUrl}/api/v1/repositories/repo-1/impact/what-if`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({
        nodeKey: 'sym:auth#login',
        changeType: 'signature',
        maxDepth: 4,
        signatureDelta: { requiredParamDelta: 1 },
      }),
    });
    expect(whatIfRes.status).toBe(201);
    const whatIfBody = (await whatIfRes.json()) as {
      id: string;
      impactItems: Array<{ findingType: string }>;
    };
    expect(whatIfBody.impactItems[0]?.findingType).toBe('potential_behavioral');

    // Cross-user 404 on report read & export
    const crossReport = await fetch(`${baseUrl}/api/v1/impact-reports/${whatIfBody.id}`, {
      headers: { 'x-test-user': 'user-b' },
    });
    expect(crossReport.status).toBe(404);
    const crossExport = await fetch(`${baseUrl}/api/v1/impact-reports/${whatIfBody.id}/export`, {
      headers: { 'x-test-user': 'user-b' },
    });
    expect(crossExport.status).toBe(404);

    // Owner runs comparison with CI check failure attached
    const cmpRes = await fetch(`${baseUrl}/api/v1/repositories/repo-1/comparisons`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': 'user-a' },
      body: JSON.stringify({
        baseSnapshotId: '11111111-1111-4111-8111-111111111111',
        headSnapshotId: '22222222-2222-4222-8222-222222222222',
        maxDepth: 4,
        trigger: 'manual',
      }),
    });
    expect(cmpRes.status).toBe(201);
    const cmpBody = (await cmpRes.json()) as {
      id: string;
      priority: string;
      limits: { ciStatus: string };
      impactItems: Array<{ findingType: string }>;
    };
    expect(cmpBody.priority).toBe('high');
    expect(cmpBody.limits.ciStatus).toBe('verified');
    expect(cmpBody.impactItems.some((i) => i.findingType === 'verified_failing_test')).toBe(true);

    // Graph diff endpoint
    const diffRes = await fetch(`${baseUrl}/api/v1/impact-reports/${cmpBody.id}/graph-diff`, {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(diffRes.status).toBe(200);
    const diffBody = (await diffRes.json()) as { baseSnapshotId: string };
    expect(diffBody.baseSnapshotId).toBe('11111111-1111-4111-8111-111111111111');

    // Markdown export endpoint
    const mdRes = await fetch(`${baseUrl}/api/v1/impact-reports/${cmpBody.id}/export`, {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(mdRes.status).toBe(200);
    const mdText = await mdRes.text();
    expect(mdText).toContain('Impact Comparison Report');
    expect(mdText).toContain('does not prove the change caused it');
  });
});
