import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { toNodeHandler } from 'better-auth/node';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  healthResponseSchema,
  readinessResponseSchema,
  type ApiErrorResponse,
} from '@ripplecite/shared';
import type { Logger } from './logger.js';
import { createOriginGuard, createRateLimiter, createSecurityHeaders } from './lib/security.js';
import type { AuthRuntime } from './modules/auth/auth.js';
import {
  createBetterAuthSessionResolver,
  createRequireAuth,
  type AuthenticatedUser,
  type SessionResolver,
} from './modules/auth/middleware.js';
import { createAuthRoutes } from './modules/auth/routes.js';
import type { AuthService } from './modules/auth/service.js';
import { createDashboardRoutes } from './modules/dashboard/routes.js';
import type { DashboardService } from './modules/dashboard/service.js';
import { createGitHubRoutes, createGitHubWebhookHandler } from './modules/github/routes.js';
import type { GitHubService } from './modules/github/service.js';
import { createRepositoriesRoutes } from './modules/repositories/routes.js';
import type { RepositoriesService } from './modules/repositories/service.js';
import { createIndexingRoutes } from './modules/indexing/routes.js';
import type { IndexingService } from './modules/indexing/service.js';
import { createGraphRoutes } from './modules/graph/routes.js';
import type { GraphService } from './modules/graph/service.js';
import { createImpactRoutes } from './modules/impact/routes.js';
import type { ImpactService } from './modules/impact/service.js';
import { createContractsRoutes } from './modules/contracts/routes.js';
import type { ContractsService } from './modules/contracts/service.js';
import { createTrustRoutes } from './modules/trust/routes.js';
import type { TrustService } from './modules/trust/service.js';
import {
  createAssistantRoutes,
  type AiConfig,
  type AssistantService,
} from './modules/assistant/routes.js';
import { createWorkspaceRoutes, type WorkspaceService } from './modules/workspace/routes.js';

export const APP_VERSION = '0.1.0';

export interface AppOptions {
  logger: Logger;
  appUrl?: string | undefined;
  isProduction?: boolean | undefined;
  staticDir?: string | undefined;
  maxRepoBytes?: number | undefined;
  githubWebhookSecret?: string | undefined;
  checkDatabase?: (() => Promise<boolean>) | undefined;
  authRuntime?: AuthRuntime | undefined;
  authService?: AuthService | undefined;
  sessionResolver?: SessionResolver | undefined;
  dashboardService?: DashboardService | undefined;
  githubService?: GitHubService | undefined;
  repositoriesService?: RepositoriesService | undefined;
  indexingService?: IndexingService | undefined;
  graphService?: GraphService | undefined;
  impactService?: ImpactService | undefined;
  contractsService?: ContractsService | undefined;
  trustService?: TrustService | undefined;
  assistantService?: AssistantService | undefined;
  workspaceService?: WorkspaceService | undefined;
  aiConfig?: AiConfig | undefined;
  providers?:
    | {
        github: boolean;
        google: boolean;
        smtpConfigured: boolean;
        emailVerificationRequired: boolean;
      }
    | undefined;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      authUser?: AuthenticatedUser;
    }
  }
}

export function createApp({
  logger,
  appUrl = 'http://localhost:5173',
  isProduction = false,
  staticDir,
  maxRepoBytes = 209_715_200,
  githubWebhookSecret,
  checkDatabase,
  authRuntime,
  authService,
  sessionResolver,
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
  providers,
}: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  if (isProduction) {
    app.set('trust proxy', 1);
  }

  app.use(createSecurityHeaders(isProduction));

  app.use((req: Request, res: Response, next: NextFunction) => {
    const headerId = req.header('x-request-id');
    const requestId = headerId && headerId.length <= 128 ? headerId : randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);
    next();
  });

  const authRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    code: 'AUTH_RATE_LIMITED',
  });

  // Mount Better Auth before express.json() so it reads the raw request body.
  if (authRuntime) {
    const handler = toNodeHandler(authRuntime.auth);
    app.all(
      '/api/auth/{*splat}',
      authRateLimit,
      (req: Request, res: Response, next: NextFunction) => {
        void handler(req, res).catch(next);
      },
    );
  } else {
    app.all('/api/auth/{*splat}', (req: Request, res: Response) => {
      const body: ApiErrorResponse = {
        error: {
          code: 'AUTH_NOT_CONFIGURED',
          message: 'Authentication service is not configured (DATABASE_URL is unset).',
          requestId: req.requestId,
        },
      };
      res.status(503).json(body);
    });
  }

  // GitHub webhooks require the raw request bytes for HMAC-SHA256 verification.
  app.post(
    '/api/v1/webhooks/github',
    express.raw({ type: '*/*', limit: '2mb' }),
    createGitHubWebhookHandler({
      githubService: githubService ?? null,
      webhookSecret: githubWebhookSecret,
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req: Request, res: Response) => {
    const payload = healthResponseSchema.parse({
      status: 'ok',
      service: 'api',
      version: APP_VERSION,
    });
    res.status(200).json(payload);
  });

  app.get('/ready', async (_req: Request, res: Response) => {
    if (!checkDatabase) {
      const payload = readinessResponseSchema.parse({
        status: 'ready',
        service: 'api',
        checks: { database: 'skipped' },
      });
      res.status(200).json(payload);
      return;
    }

    const ok = await checkDatabase();
    const payload = readinessResponseSchema.parse({
      status: ok ? 'ready' : 'not_ready',
      service: 'api',
      checks: { database: ok ? 'ok' : 'error' },
    });
    res.status(ok ? 200 : 503).json(payload);
  });

  const resolvedProviders = providers ??
    authRuntime?.providers ?? {
      github: false,
      google: false,
      smtpConfigured: false,
      emailVerificationRequired: false,
    };

  const effectiveResolver =
    sessionResolver ?? (authRuntime ? createBetterAuthSessionResolver(authRuntime) : null);
  const requireAuth = createRequireAuth(effectiveResolver);

  const apiV1 = express.Router();
  apiV1.use(createOriginGuard([appUrl]));
  apiV1.use(
    createAuthRoutes({
      authService: authService ?? null,
      requireAuth,
      providers: resolvedProviders,
    }),
  );
  apiV1.use(
    createDashboardRoutes({
      dashboardService: dashboardService ?? null,
      requireAuth,
    }),
  );
  apiV1.use(
    createGitHubRoutes({
      githubService: githubService ?? null,
      requireAuth,
    }),
  );
  const importRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    code: 'IMPORT_RATE_LIMITED',
  });
  apiV1.post('/repositories', importRateLimit);
  apiV1.use(
    createRepositoriesRoutes({
      repositoriesService: repositoriesService ?? null,
      githubService: githubService ?? null,
      requireAuth,
      maxRepoBytes,
    }),
  );
  apiV1.use(
    createIndexingRoutes({
      indexingService: indexingService ?? null,
      requireAuth,
    }),
  );
  apiV1.use(
    createGraphRoutes({
      graphService: graphService ?? null,
      requireAuth,
    }),
  );
  apiV1.use(
    createImpactRoutes({
      impactService: impactService ?? null,
      requireAuth,
    }),
  );
  apiV1.use(
    createContractsRoutes({
      contractsService: contractsService ?? null,
      requireAuth,
    }),
  );
  apiV1.use(
    createTrustRoutes({
      trustService: trustService ?? null,
      requireAuth,
    }),
  );
  apiV1.use(
    createAssistantRoutes({
      assistantService: assistantService ?? null,
      aiConfig: aiConfig ?? {
        configured: false,
        dataPolicy: 'free',
        chatModel: null,
        embeddingModel: null,
        embeddingDimensions: 768,
        tokenCapPerUser: 100_000,
      },
      requireAuth,
    }),
  );
  apiV1.use(
    createWorkspaceRoutes({
      workspaceService: workspaceService ?? null,
      requireAuth,
    }),
  );
  apiV1.use((req: Request, res: Response) => {
    const body: ApiErrorResponse = {
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
        requestId: req.requestId,
      },
    };
    res.status(404).json(body);
  });
  app.use('/api/v1', apiV1);

  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('/{*splat}', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  app.use((req: Request, res: Response) => {
    const body: ApiErrorResponse = {
      error: {
        code: 'NOT_FOUND',
        message: 'Not found',
        requestId: req.requestId,
      },
    };
    res.status(404).json(body);
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err, requestId: req.requestId }, 'Unhandled request error');
    const body: ApiErrorResponse = {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred',
        requestId: req.requestId,
      },
    };
    res.status(500).json(body);
  });

  return app;
}
