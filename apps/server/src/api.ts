import './load-dotenv.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PgBoss } from 'pg-boss';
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
import { createGitHubClient } from './modules/github/client.js';
import { createDrizzleGitHubRepository } from './modules/github/repository.js';
import { createGitHubService, type GitHubService } from './modules/github/service.js';
import { createDrizzleIndexingRepository } from './modules/indexing/repository.js';
import {
  createIndexingService,
  INDEX_QUEUE_NAME,
  type IndexingService,
} from './modules/indexing/service.js';
import { createDrizzleGraphRepository } from './modules/graph/repository.js';
import { createGraphService, type GraphService } from './modules/graph/service.js';
import { createDrizzleImpactRepository } from './modules/impact/repository.js';
import { createImpactService, type ImpactService } from './modules/impact/service.js';
import { createDrizzleContractsRepository } from './modules/contracts/repository.js';
import { createContractsService, type ContractsService } from './modules/contracts/service.js';
import { createDrizzleTrustRepository } from './modules/trust/repository.js';
import { createTrustService, type TrustService } from './modules/trust/service.js';
import {
  createDrizzleAssistantService,
  type AiConfig,
  type AssistantService,
} from './modules/assistant/routes.js';
import {
  createDrizzleWorkspaceService,
  type WorkspaceService,
} from './modules/workspace/routes.js';
import { createDrizzleRepositoriesRepository } from './modules/repositories/repository.js';
import {
  createRepositoriesService,
  type RepositoriesService,
} from './modules/repositories/service.js';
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
  let githubService: GitHubService | undefined;
  let repositoriesService: RepositoriesService | undefined;
  let indexingService: IndexingService | undefined;
  let graphService: GraphService | undefined;
  let impactService: ImpactService | undefined;
  let contractsService: ContractsService | undefined;
  let trustService: TrustService | undefined;
  let assistantService: AssistantService | undefined;
  let workspaceService: WorkspaceService | undefined;

  const aiConfig: AiConfig = {
    configured: Boolean(env.GEMINI_API_KEY && env.GEMINI_CHAT_MODEL && env.GEMINI_EMBEDDING_MODEL),
    dataPolicy: env.AI_DATA_POLICY,
    chatModel: env.GEMINI_CHAT_MODEL ?? null,
    embeddingModel: env.GEMINI_EMBEDDING_MODEL ?? null,
    embeddingDimensions: env.EMBEDDING_DIMENSIONS,
    tokenCapPerUser: 100_000,
  };
  let apiBoss: PgBoss | undefined;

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
    repositoriesService = createRepositoriesService(
      createDrizzleRepositoriesRepository(dbHandle.db),
    );
    const githubClient = createGitHubClient({
      appId: env.GITHUB_APP_ID,
      privateKey: env.GITHUB_APP_PRIVATE_KEY,
    });
    githubService = createGitHubService({
      repo: createDrizzleGitHubRepository(dbHandle.db),
      client: githubClient,
      authService,
      repositoriesService,
      flags: {
        appSlug: env.GITHUB_APP_SLUG,
        oauthConfigured: Boolean(env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET),
        webhookSecret: env.GITHUB_WEBHOOK_SECRET,
        maxRepoBytes: env.INDEX_MAX_REPO_BYTES,
      },
    });

    apiBoss = new PgBoss(env.DATABASE_URL);
    apiBoss.on('error', (err) => {
      logger.error({ err }, 'pg-boss producer error');
    });
    try {
      await apiBoss.start();
      await apiBoss.createQueue(INDEX_QUEUE_NAME, {
        retryLimit: 2,
        retryDelay: 15,
        expireInSeconds: 1800,
      });
    } catch (err) {
      if (env.NODE_ENV === 'production') throw err;
      logger.warn(
        { err },
        'pg-boss could not connect to PostgreSQL; background job enqueueing disabled',
      );
      apiBoss = undefined;
    }

    indexingService = createIndexingService({
      repo: createDrizzleIndexingRepository(dbHandle.db),
      githubService,
      limits: {
        maxFiles: env.INDEX_MAX_FILES,
        maxFileBytes: env.INDEX_MAX_FILE_BYTES,
        maxRepoBytes: env.INDEX_MAX_REPO_BYTES,
        fileParseTimeoutMs: env.INDEX_FILE_PARSE_TIMEOUT_MS,
      },
      logger,
      enqueueJob: apiBoss
        ? async (payload) => {
            await apiBoss!.send(INDEX_QUEUE_NAME, payload, { singletonKey: payload.jobId });
          }
        : undefined,
    });
    graphService = createGraphService(createDrizzleGraphRepository(dbHandle.db));
    impactService = createImpactService(createDrizzleImpactRepository(dbHandle.db));
    contractsService = createContractsService(createDrizzleContractsRepository(dbHandle.db));
    trustService = createTrustService(createDrizzleTrustRepository(dbHandle.db));
    assistantService = createDrizzleAssistantService(dbHandle.db, aiConfig);
    workspaceService = createDrizzleWorkspaceService(dbHandle.db);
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
    maxRepoBytes: env.INDEX_MAX_REPO_BYTES,
    githubWebhookSecret: env.GITHUB_WEBHOOK_SECRET,
    checkDatabase: dbHandle ? () => dbHandle.ping() : undefined,
    authRuntime,
    authService,
    dashboardService,
    githubService,
    repositoriesService,
    indexingService,
    graphService,
    impactService,
    contractsService,
    trustService,
    assistantService,
    workspaceService,
    aiConfig,
  });

  let worker: WorkerHandle | undefined;
  if (env.RUN_WORKER_IN_API) {
    worker = await startWorker({
      logger,
      env,
      indexingService,
      databaseUrl: env.DATABASE_URL,
    });
  }

  const server = app.listen(env.PORT, () => {
    logger.info(
      {
        port: env.PORT,
        env: env.NODE_ENV,
        runWorkerInApi: env.RUN_WORKER_IN_API,
        databaseConfigured: Boolean(dbHandle),
        githubAppConfigured: Boolean(githubService?.client.appConfigured),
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
      if (apiBoss) {
        await apiBoss.stop({ graceful: true, timeout: 5_000 });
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
