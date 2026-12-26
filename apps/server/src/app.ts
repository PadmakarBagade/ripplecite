import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  healthResponseSchema,
  readinessResponseSchema,
  type ApiErrorResponse,
} from '@ripplecite/shared';
import type { Logger } from './logger.js';

export const APP_VERSION = '0.1.0';

export interface AppOptions {
  logger: Logger;
  staticDir?: string | undefined;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
    }
  }
}

export function createApp({ logger, staticDir }: AppOptions) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req: Request, res: Response, next: NextFunction) => {
    const headerId = req.header('x-request-id');
    const requestId = headerId && headerId.length <= 128 ? headerId : randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req: Request, res: Response) => {
    const payload = healthResponseSchema.parse({
      status: 'ok',
      service: 'api',
      version: APP_VERSION,
    });
    res.status(200).json(payload);
  });

  app.get('/ready', (_req: Request, res: Response) => {
    // Database readiness probe will be wired in Phase 2.
    const payload = readinessResponseSchema.parse({
      status: 'ready',
      service: 'api',
      checks: {
        database: 'skipped',
      },
    });
    res.status(200).json(payload);
  });

  const apiV1 = express.Router();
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
