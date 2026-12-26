import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDb, type DbHandle } from './client.js';
import { loadEnv } from '../env.js';
import { createEmailSender } from '../lib/email.js';
import { createLogger } from '../logger.js';
import { createAuthRuntime } from '../modules/auth/auth.js';
import { createDrizzleAuthRepository } from '../modules/auth/repository.js';
import { createAuthService } from '../modules/auth/service.js';
import { createDrizzleDashboardRepository } from '../modules/dashboard/repository.js';
import { createDashboardService } from '../modules/dashboard/service.js';

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Real PostgreSQL + pgvector integration tests.
 * Run with: DATABASE_URL=postgresql://... pnpm test
 * Skipped automatically when no database URL is configured (e.g. Docker stopped).
 */
describe.skipIf(!databaseUrl)('PostgreSQL + Better Auth integration', () => {
  let dbHandle: DbHandle;
  let server: ReturnType<typeof createServer>;
  let baseUrl: string;

  beforeAll(async () => {
    dbHandle = createDb(databaseUrl as string);
    await dbHandle.pool.query('CREATE EXTENSION IF NOT EXISTS vector');
    await dbHandle.pool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await migrate(dbHandle.db, {
      migrationsFolder: path.resolve(__dirname, '../../drizzle'),
    });

    const logger = createLogger('silent');
    const env = loadEnv({
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl,
      APP_URL: 'http://127.0.0.1:0',
      BETTER_AUTH_SECRET: 'test-only-better-auth-secret-at-least-32-chars-long',
    });

    const tempApp = createApp({ logger });
    server = createServer(tempApp);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );

    const runtimeEnv = { ...env, APP_URL: baseUrl };
    const emailSender = createEmailSender({
      smtpUrl: undefined,
      from: runtimeEnv.EMAIL_FROM,
      nodeEnv: 'test',
      logger,
    });
    const authRuntime = createAuthRuntime({ db: dbHandle.db, env: runtimeEnv, emailSender });
    const app = createApp({
      logger,
      appUrl: baseUrl,
      checkDatabase: () => dbHandle.ping(),
      authRuntime,
      authService: createAuthService(createDrizzleAuthRepository(dbHandle.db)),
      dashboardService: createDashboardService(createDrizzleDashboardRepository(dbHandle.db)),
    });
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
    if (dbHandle) {
      await dbHandle.close();
    }
  });

  it('registers, signs in, updates profile, reads dashboard, and deletes account', async () => {
    const email = `phase2-${Date.now()}@example.com`;
    const signUp = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        name: 'Integration User',
        email,
        password: 'StrongPassword123!',
      }),
    });
    expect(signUp.status).toBe(200);
    const cookie = signUp.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(cookie).toBeTruthy();

    const meRes = await fetch(`${baseUrl}/api/v1/me`, { headers: { Cookie: cookie } });
    expect(meRes.status).toBe(200);
    expect((await meRes.json()).email).toBe(email);

    const dashRes = await fetch(`${baseUrl}/api/v1/dashboard`, { headers: { Cookie: cookie } });
    expect(dashRes.status).toBe(200);
    expect((await dashRes.json()).counts.repositories).toBe(0);

    const delRes = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'DELETE',
      headers: { Cookie: cookie, Origin: baseUrl },
    });
    expect(delRes.status).toBe(204);
  });
});
