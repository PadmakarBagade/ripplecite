import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { GraphEdgeDto, GraphNodeDto } from '@ripplecite/shared';
import { createApp } from '../../app.js';
import { createLogger } from '../../logger.js';
import type { GraphRepository } from './repository.js';
import { createGraphService } from './service.js';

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

const repoId = '00000000-0000-4000-8000-000000000010';
const snapId = '00000000-0000-4000-8000-000000000020';
const fileA = '00000000-0000-4000-8000-000000000031';
const fileB = '00000000-0000-4000-8000-000000000032';
const nodeA = '00000000-0000-4000-8000-000000000041';
const nodeB = '00000000-0000-4000-8000-000000000042';
const nodeRoute = '00000000-0000-4000-8000-000000000043';

function makeTestGraphRepo(): GraphRepository {
  const nodes: GraphNodeDto[] = [
    {
      id: nodeA,
      stableKey: 'file:src/a.ts:src/a.ts',
      kind: 'file',
      label: 'a.ts',
      layer: 'ui',
      layerConfidence: 'resolved',
      fileId: fileA,
      filePath: 'src/a.ts',
      symbolId: null,
    },
    {
      id: nodeB,
      stableKey: 'file:src/b.ts:src/b.ts',
      kind: 'file',
      label: 'b.ts',
      layer: 'service',
      layerConfidence: 'resolved',
      fileId: fileB,
      filePath: 'src/b.ts',
      symbolId: null,
    },
    {
      id: nodeRoute,
      stableKey: 'route:__routes__:GET /api/users',
      kind: 'route',
      label: 'GET /api/users',
      layer: 'api',
      layerConfidence: 'resolved',
      fileId: fileB,
      filePath: 'src/b.ts',
      symbolId: null,
    },
  ];
  const edges: GraphEdgeDto[] = [
    {
      id: '00000000-0000-4000-8000-000000000051',
      sourceId: nodeA,
      targetId: nodeB,
      kind: 'imports',
      confidence: 'resolved',
      extractor: 'ts-morph',
      evidenceFilePath: 'src/a.ts',
      startLine: 1,
      endLine: 1,
      reason: 'Imports b.ts',
    },
    {
      id: '00000000-0000-4000-8000-000000000052',
      sourceId: nodeB,
      targetId: nodeRoute,
      kind: 'handles_route',
      confidence: 'resolved',
      extractor: 'express-routes',
      evidenceFilePath: 'src/b.ts',
      startLine: 5,
      endLine: 5,
      reason: 'Express handler',
    },
  ];

  return {
    async getCurrentSnapshotIdForUser(userId, id) {
      return userId === 'user-a' && id === repoId ? snapId : null;
    },
    async getSnapshotGraph() {
      return { snapshotId: snapId, nodes, edges };
    },
    async listFiles() {
      return [
        { id: fileA, path: 'src/a.ts', language: 'typescript', lines: 10, supportLevel: 'deep' },
        { id: fileB, path: 'src/b.ts', language: 'typescript', lines: 20, supportLevel: 'deep' },
      ];
    },
    async getFileWithContent(_snap, fId) {
      if (fId === fileA) {
        return {
          file: {
            id: fileA,
            path: 'src/a.ts',
            language: 'typescript',
            lines: 10,
            supportLevel: 'deep',
          },
          content: "import { getUsers } from './b';\nexport const run = () => getUsers();\n",
        };
      }
      return null;
    },
    async listSymbols(_snap, fId) {
      const all = [
        {
          id: 'sym-1',
          fileId: fileA,
          filePath: 'src/a.ts',
          stableKey: 'function:src/a.ts:run',
          kind: 'function',
          name: 'run',
          signature: 'function run()',
          startLine: 2,
          endLine: 2,
          exported: true,
        },
      ];
      return fId ? all.filter((s) => s.fileId === fId) : all;
    },
  };
}

describe('Graph & Explorer API routes and user isolation', () => {
  it('serves bounded views, shortest path, file detail, search, and enforces cross-user 404', async () => {
    const graphService = createGraphService(makeTestGraphRepo());
    const app = createApp({
      logger: createLogger('silent'),
      graphService,
      sessionResolver: async (req) => {
        const u = req.header('x-test-user');
        if (u === 'user-a') return { id: 'user-a', email: 'a@example.com', name: 'Alice' };
        if (u === 'user-b') return { id: 'user-b', email: 'b@example.com', name: 'Bob' };
        return null;
      },
    });
    const server = createServer(app);
    openServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // Cross-user isolation
    expect(
      (
        await fetch(`${baseUrl}/api/v1/repositories/${repoId}/graph?view=files`, {
          headers: { 'x-test-user': 'user-b' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/v1/repositories/${repoId}/tree`, {
          headers: { 'x-test-user': 'user-b' },
        })
      ).status,
    ).toBe(404);

    // Owner graph files view
    const filesGraph = await (
      await fetch(`${baseUrl}/api/v1/repositories/${repoId}/graph?view=files`, {
        headers: { 'x-test-user': 'user-a' },
      })
    ).json();
    expect(filesGraph.nodes).toHaveLength(2);
    expect(filesGraph.edges).toHaveLength(1);

    // Empty data_models view explains why honestly
    const dmGraph = await (
      await fetch(`${baseUrl}/api/v1/repositories/${repoId}/graph?view=data_models`, {
        headers: { 'x-test-user': 'user-a' },
      })
    ).json();
    expect(dmGraph.nodes).toHaveLength(0);
    expect(dmGraph.emptyReason).toMatch(/No data models/i);

    // Shortest path BFS
    const pathRes = await (
      await fetch(
        `${baseUrl}/api/v1/repositories/${repoId}/graph/path?from=${nodeA}&to=${nodeRoute}`,
        { headers: { 'x-test-user': 'user-a' } },
      )
    ).json();
    expect(pathRes.found).toBe(true);
    expect(pathRes.nodes.map((n: GraphNodeDto) => n.id)).toEqual([nodeA, nodeB, nodeRoute]);

    // Explorer file detail & search
    const detail = await (
      await fetch(`${baseUrl}/api/v1/repositories/${repoId}/files/${fileA}`, {
        headers: { 'x-test-user': 'user-a' },
      })
    ).json();
    expect(detail.file.path).toBe('src/a.ts');
    expect(detail.symbols).toHaveLength(1);
    expect(detail.outgoing).toHaveLength(1);

    const search = await (
      await fetch(`${baseUrl}/api/v1/repositories/${repoId}/search?q=run`, {
        headers: { 'x-test-user': 'user-a' },
      })
    ).json();
    expect(search.symbols[0].name).toBe('run');
  });
});
