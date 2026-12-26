import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { loadEnv } from './env.js';
import { createLogger } from './logger.js';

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

async function listenTestApp() {
  const app = createApp({ logger: createLogger('silent') });
  const server = createServer(app);
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

describe('@ripplecite/server', () => {
  it('responds ok on /health and /ready with x-request-id', async () => {
    const baseUrl = await listenTestApp();

    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-request-id')).toBeTruthy();
    expect(await healthRes.json()).toEqual({ status: 'ok', service: 'api', version: '0.1.0' });

    const readyRes = await fetch(`${baseUrl}/ready`);
    expect(readyRes.status).toBe(200);
    expect(await readyRes.json()).toEqual({
      status: 'ready',
      service: 'api',
      checks: { database: 'skipped' },
    });
  });

  it('returns standard error envelope for unknown /api/v1 routes', async () => {
    const baseUrl = await listenTestApp();
    const res = await fetch(`${baseUrl}/api/v1/does-not-exist`, {
      headers: { 'x-request-id': 'test-req-1' },
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
        requestId: 'test-req-1',
      },
    });
  });

  it('validates EMBEDDING_DIMENSIONS invariant', () => {
    expect(() => loadEnv({ EMBEDDING_DIMENSIONS: '1536' })).toThrow(/EMBEDDING_DIMENSIONS/);
    expect(loadEnv({ RUN_WORKER_IN_API: 'true' }).RUN_WORKER_IN_API).toBe(true);
  });
});
