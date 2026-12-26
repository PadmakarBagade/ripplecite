import express, { type RequestHandler, type Response } from 'express';
import {
  githubInstallUrlSchema,
  githubStatusSchema,
  type ApiErrorResponse,
} from '@ripplecite/shared';
import { GitHubApiError } from './client.js';
import type { GitHubService } from './service.js';
import { verifyGitHubWebhookSignature } from './webhook.js';

function handleGitHubError(err: unknown, res: Response, requestId: string): boolean {
  if (err instanceof GitHubApiError) {
    const body: ApiErrorResponse = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.resetAt ? { details: { resetAt: err.resetAt } } : {}),
        requestId,
      },
    };
    res.status(err.status).json(body);
    return true;
  }
  return false;
}

export function createGitHubWebhookHandler(options: {
  githubService: GitHubService | null;
  webhookSecret: string | undefined;
}): RequestHandler {
  return async (req, res, next) => {
    try {
      if (!options.webhookSecret) {
        const body: ApiErrorResponse = {
          error: {
            code: 'WEBHOOK_NOT_CONFIGURED',
            message: 'GITHUB_WEBHOOK_SECRET is not configured.',
            requestId: req.requestId,
          },
        };
        res.status(503).json(body);
        return;
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
      const signature = req.header('x-hub-signature-256');
      if (!verifyGitHubWebhookSignature(rawBody, signature, options.webhookSecret)) {
        const body: ApiErrorResponse = {
          error: {
            code: 'INVALID_WEBHOOK_SIGNATURE',
            message: 'Webhook signature verification failed.',
            requestId: req.requestId,
          },
        };
        res.status(401).json(body);
        return;
      }

      const deliveryId = req.header('x-github-delivery');
      const event = req.header('x-github-event') ?? 'unknown';
      if (!deliveryId) {
        const body: ApiErrorResponse = {
          error: {
            code: 'MISSING_DELIVERY_ID',
            message: 'Missing X-GitHub-Delivery header.',
            requestId: req.requestId,
          },
        };
        res.status(400).json(body);
        return;
      }

      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
      } catch {
        const body: ApiErrorResponse = {
          error: {
            code: 'INVALID_JSON',
            message: 'Webhook payload must be valid JSON.',
            requestId: req.requestId,
          },
        };
        res.status(400).json(body);
        return;
      }

      if (!options.githubService) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Database is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const result = await options.githubService.handleWebhookEvent({
        deliveryId,
        event,
        payload,
        requestId: req.requestId,
      });

      res.status(200).json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  };
}

export function createGitHubRoutes(options: {
  githubService: GitHubService | null;
  requireAuth: RequestHandler;
}) {
  const router = express.Router();

  router.get('/github/status', (_req, res) => {
    const status = options.githubService
      ? options.githubService.getStatus()
      : {
          appConfigured: false,
          oauthConfigured: false,
          webhookConfigured: false,
          appSlug: null,
          publicImportAvailable: true as const,
        };
    res.status(200).json(githubStatusSchema.parse(status));
  });

  router.get('/github/install-url', options.requireAuth, (req, res) => {
    if (!options.githubService) {
      res.status(503).json({
        error: {
          code: 'GITHUB_APP_NOT_CONFIGURED',
          message: 'GitHub App is not configured.',
          requestId: req.requestId,
        },
      } satisfies ApiErrorResponse);
      return;
    }
    try {
      const url = options.githubService.getInstallUrl();
      res.status(200).json(githubInstallUrlSchema.parse({ url }));
    } catch (err) {
      if (!handleGitHubError(err, res, req.requestId)) throw err;
    }
  });

  router.get('/github/setup', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.githubService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'GITHUB_APP_NOT_CONFIGURED',
            message: 'GitHub App is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const rawId = typeof req.query.installation_id === 'string' ? req.query.installation_id : '';
      if (!/^\d+$/.test(rawId)) {
        res.status(400).json({
          error: {
            code: 'INVALID_INSTALLATION_ID',
            message: 'installation_id must be a positive integer.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const linked = await options.githubService.verifyAndLinkInstallation(
        req.authUser.id,
        Number(rawId),
        req.requestId,
      );
      res.status(200).json(linked);
    } catch (err) {
      if (!handleGitHubError(err, res, req.requestId)) next(err);
    }
  });

  router.get('/github/installations', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.githubService || !req.authUser) {
        res.status(200).json({ items: [] });
        return;
      }
      const items = await options.githubService.listInstallations(req.authUser.id);
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/github/repositories', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.githubService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'GITHUB_APP_NOT_CONFIGURED',
            message: 'GitHub integration is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const page = Math.max(1, Number(req.query.page) || 1);
      const perPage = Math.min(100, Math.max(1, Number(req.query.perPage) || 30));
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const installationRecordId =
        typeof req.query.installationId === 'string' && req.query.installationId.length > 0
          ? req.query.installationId
          : undefined;

      const result = await options.githubService.discoverRepositories(req.authUser.id, {
        installationRecordId,
        search,
        page,
        perPage,
      });
      res.status(200).json(result);
    } catch (err) {
      if (!handleGitHubError(err, res, req.requestId)) next(err);
    }
  });

  return router;
}
