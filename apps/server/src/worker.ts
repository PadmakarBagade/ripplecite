import './load-dotenv.js';
import { pathToFileURL } from 'node:url';
import { ANALYZER_VERSION } from '@ripplecite/analyzer';
import { PgBoss } from 'pg-boss';
import { createDb, type DbHandle } from './db/client.js';
import { loadEnv, type Env } from './env.js';
import { createEmailSender } from './lib/email.js';
import { createLogger, type Logger } from './logger.js';
import { createAuthRuntime } from './modules/auth/auth.js';
import { createDrizzleAuthRepository } from './modules/auth/repository.js';
import { createAuthService } from './modules/auth/service.js';
import { createGitHubClient } from './modules/github/client.js';
import { createDrizzleGitHubRepository } from './modules/github/repository.js';
import { createGitHubService } from './modules/github/service.js';
import { createDrizzleIndexingRepository } from './modules/indexing/repository.js';
import {
  createIndexingService,
  INDEX_QUEUE_NAME,
  type IndexJobPayload,
  type IndexingService,
} from './modules/indexing/service.js';
import { createDrizzleRepositoriesRepository } from './modules/repositories/repository.js';
import { createRepositoriesService } from './modules/repositories/service.js';

export interface WorkerHandle {
  boss?: PgBoss | undefined;
  stop(): Promise<void>;
}

export async function startWorker(options: {
  logger: Logger;
  env?: Env | undefined;
  indexingService?: IndexingService | undefined;
  databaseUrl?: string | undefined;
}): Promise<WorkerHandle> {
  const { logger } = options;
  const dbUrl = options.databaseUrl ?? options.env?.DATABASE_URL;

  if (!dbUrl) {
    logger.warn(
      { analyzerVersion: ANALYZER_VERSION },
      'Worker started without DATABASE_URL; background job queue is inactive',
    );
    return {
      async stop() {
        logger.info('Worker stopped');
      },
    };
  }

  let ownedDbHandle: DbHandle | undefined;
  let indexingService = options.indexingService;
  if (!indexingService) {
    const env = options.env ?? loadEnv();
    ownedDbHandle = createDb(dbUrl);
    const emailSender = createEmailSender({
      smtpUrl: env.SMTP_URL,
      from: env.EMAIL_FROM,
      nodeEnv: env.NODE_ENV,
      logger,
    });
    const authRuntime = createAuthRuntime({ db: ownedDbHandle.db, env, emailSender });
    void authRuntime;
    const authService = createAuthService(createDrizzleAuthRepository(ownedDbHandle.db));
    const repositoriesService = createRepositoriesService(
      createDrizzleRepositoriesRepository(ownedDbHandle.db),
    );
    const githubService = createGitHubService({
      repo: createDrizzleGitHubRepository(ownedDbHandle.db),
      client: createGitHubClient({
        appId: env.GITHUB_APP_ID,
        privateKey: env.GITHUB_APP_PRIVATE_KEY,
      }),
      authService,
      repositoriesService,
      flags: {
        appSlug: env.GITHUB_APP_SLUG,
        oauthConfigured: Boolean(env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET),
        webhookSecret: env.GITHUB_WEBHOOK_SECRET,
        maxRepoBytes: env.INDEX_MAX_REPO_BYTES,
      },
    });
    indexingService = createIndexingService({
      repo: createDrizzleIndexingRepository(ownedDbHandle.db),
      githubService,
      limits: {
        maxFiles: env.INDEX_MAX_FILES,
        maxFileBytes: env.INDEX_MAX_FILE_BYTES,
        maxRepoBytes: env.INDEX_MAX_REPO_BYTES,
        fileParseTimeoutMs: env.INDEX_FILE_PARSE_TIMEOUT_MS,
      },
      logger,
    });
  }

  const boss = new PgBoss(dbUrl);
  boss.on('error', (err) => {
    logger.error({ err }, 'pg-boss error');
  });

  await boss.start();
  await boss.createQueue(INDEX_QUEUE_NAME, {
    retryLimit: 2,
    retryDelay: 15,
    expireInSeconds: 1800,
  });

  await boss.work<IndexJobPayload>(INDEX_QUEUE_NAME, async (jobs) => {
    for (const job of jobs) {
      await indexingService.runJob(job.data);
    }
  });

  // Periodic stalled-job sweep every 5 minutes (SPEC §15).
  const sweepTimer = setInterval(
    () => {
      void indexingService
        .sweepStaleJobs(30 * 60 * 1000)
        .then((count) => {
          if (count > 0) logger.warn({ count }, 'Marked stalled indexing jobs as failed');
        })
        .catch((err) => {
          logger.error({ err }, 'Stalled-job sweep failed');
        });
    },
    5 * 60 * 1000,
  );

  logger.info({ analyzerVersion: ANALYZER_VERSION }, 'pg-boss worker listening');

  return {
    boss,
    async stop() {
      clearInterval(sweepTimer);
      await boss.stop({ graceful: true, timeout: 10_000 });
      if (ownedDbHandle) {
        await ownedDbHandle.close();
      }
      logger.info('Worker stopped');
    },
  };
}

async function main() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const worker = await startWorker({ logger, env });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down worker');
    await worker.stop();
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

const isEntryPoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  void main();
}
