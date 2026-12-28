import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { redactSecrets } from '@ripplecite/analyzer';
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

async function start(options?: Parameters<typeof createApp>[0]) {
  const app = createApp(options ?? { logger: createLogger('silent') });
  const server = createServer(app);
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return `http://127.0.0.1:${addr.port}`;
}

describe('security headers, origin CSRF guard, readiness, and env validation', () => {
  it('sets CSP/security headers and removes x-powered-by', async () => {
    const baseUrl = await start({
      logger: createLogger('silent'),
      appUrl: 'http://localhost:5173',
    });
    const res = await fetch(`${baseUrl}/health`);
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('blocks cross-origin and missing-origin cookie mutations on /api/v1', async () => {
    const baseUrl = await start({
      logger: createLogger('silent'),
      appUrl: 'http://localhost:5173',
      sessionResolver: async () => ({ id: 'u1', email: 'a@example.com', name: 'Alice' }),
    });

    const crossOrigin = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'PATCH',
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
        Cookie: 'better-auth.session_token=abc',
      },
      body: JSON.stringify({ name: 'Mallory' }),
    });
    expect(crossOrigin.status).toBe(403);
    expect((await crossOrigin.json()).error.code).toBe('FORBIDDEN_ORIGIN');

    const missingOriginWithCookie = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'DELETE',
      headers: {
        Cookie: 'better-auth.session_token=abc',
      },
    });
    expect(missingOriginWithCookie.status).toBe(403);
    expect((await missingOriginWithCookie.json()).error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('reports /ready based on database connectivity', async () => {
    const downUrl = await start({
      logger: createLogger('silent'),
      checkDatabase: async () => false,
    });
    const downRes = await fetch(`${downUrl}/ready`);
    expect(downRes.status).toBe(503);
    expect(await downRes.json()).toEqual({
      status: 'not_ready',
      service: 'api',
      checks: { database: 'error' },
    });

    const upUrl = await start({
      logger: createLogger('silent'),
      checkDatabase: async () => true,
    });
    const upRes = await fetch(`${upUrl}/ready`);
    expect(upRes.status).toBe(200);
    expect(await upRes.json()).toEqual({
      status: 'ready',
      service: 'api',
      checks: { database: 'ok' },
    });
  });

  it('enforces required secrets in production env validation', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost/db',
        BETTER_AUTH_SECRET: 'short',
        TOKEN_ENCRYPTION_KEY: 'abc',
      }),
    ).toThrow(/BETTER_AUTH_SECRET/);
  });

  it('redacts AWS, GitHub, and private key secrets before persistence', () => {
    const sample = [
      'AWS_KEY=AKIAIOSFODNN7EXAMPLE',
      'GH_TOKEN=ghp_1234567890abcdefghijklmnopqrstuvwxyzABCD',
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIBOgIBAAJBALeFakeKeyMaterial',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');
    const redacted = redactSecrets(sample);
    expect(redacted.content).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(redacted.content).not.toContain('ghp_1234567890');
    expect(redacted.content).not.toContain('MIIBOgIBAAJBALeFakeKeyMaterial');
    expect(redacted.redactions.length).toBeGreaterThanOrEqual(2);
  });
});
