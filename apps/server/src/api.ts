import './load-dotenv.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createDb, type DbHandle } from './db/client.js';
import { loadEnv } from './env.js';
import { createEmailSender } from './lib/email.js';
import { createLogger } from './logger.js';
import { createAuthRuntime } from './modules/auth/auth.js';
import { createDrizzleAuthRepository } from './modules/auth/repository.js';
import { createAuthService } from './modules/auth/service.js';
import { createDrizzleDashboardRepository } from './modules/dashboard/repository.js';
import { createDashboardService } from './modules/dashboard/service.js';
import { startWorker, type WorkerHandle } from './worker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultStaticDir = path.resolve(__dirname, '../../web/dist');

async function main() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  let dbHandle: DbHandle | undefined;
  let authRuntime;
  let authService;
  let dashboardService;

  if (env.DATABASE_URL) {
    dbHandle = createDb(env.DATABASE_URL);
    const emailSender = createEmailSender({
      smtpUrl: env.SMTP_URL,
      from: env.EMAIL_FROM,
      nodeEnv: env.NODE_ENV,
      logger,
    });
    authRuntime = createAuthRuntime({ db: dbHandle.db, env, emailSender });
    authService = createAuthService(createDrizzleAuthRepository(dbHandle.db));
    dashboardService = createDashboardService(createDrizzleDashboardRepository(dbHandle.db));
  } else {
    logger.warn(
      'DATABASE_URL is not set — auth and database-backed endpoints will return 503 until configured',
    );
  }

  const serveStatic = env.NODE_ENV === 'production' || process.env.SERVE_STATIC === 'true';

  const app = createApp({
    logger,
    appUrl: env.APP_URL,
    isProduction: env.NODE_ENV === 'production',
    staticDir: serveStatic ? defaultStaticDir : undefined,
    checkDatabase: dbHandle ? () => dbHandle.ping() : undefined,
    authRuntime,
    authService,
    dashboardService,
  });

  let worker: WorkerHandle | undefined;
  if (env.RUN_WORKER_IN_API) {
    worker = await startWorker(logger);
  }

  const server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        env: env.NODE_ENV,
        runWorkerInApi: env.RUN_WORKER_IN_API,
        databaseConfigured: Boolean(dbHandle),
      },
      'API server listening',
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down API server');
    server.close(async () => {
      if (worker) {
        await worker.stop();
      }
      if (dbHandle) {
        await dbHandle.close();
      }
      process.exit(0);
    });
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

void main();
