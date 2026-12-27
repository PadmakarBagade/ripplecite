import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  deleteEdgeDecisionRequestSchema,
  putEdgeDecisionRequestSchema,
  type ApiErrorResponse,
} from '@ripplecite/shared';
import type { TrustService } from './service.js';

function getService(
  service: TrustService | null,
  req: Request,
  res: Response,
): TrustService | null {
  if (!service) {
    const body: ApiErrorResponse = {
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured; trust and edge decisions are unavailable.',
        requestId: req.requestId,
      },
    };
    res.status(503).json(body);
    return null;
  }
  return service;
}

function sendError(res: Response, req: Request, status: number, code: string, message: string) {
  const body: ApiErrorResponse = { error: { code, message, requestId: req.requestId } };
  res.status(status).json(body);
}

export function createTrustRoutes({
  trustService,
  requireAuth,
}: {
  trustService: TrustService | null;
  requireAuth: RequestHandler;
}) {
  const router = Router();

  router.get('/repositories/:id/unresolved-links', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(trustService, req, res);
      if (!svc) return;
      const links = await svc.listUnresolvedLinks(req.authUser!.id, String(req.params.id));
      if (!links) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(200).json({ links });
    } catch (err) {
      next(err);
    }
  });

  router.put('/repositories/:id/edge-decisions', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(trustService, req, res);
      if (!svc) return;
      const parsed = putEdgeDecisionRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          req,
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid input',
        );
        return;
      }
      const saved = await svc.putEdgeDecision(req.authUser!.id, String(req.params.id), parsed.data);
      if (!saved) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(200).json(saved);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/repositories/:id/edge-decisions', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(trustService, req, res);
      if (!svc) return;
      const parsed = deleteEdgeDecisionRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          req,
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid input',
        );
        return;
      }
      const deleted = await svc.deleteEdgeDecision(
        req.authUser!.id,
        String(req.params.id),
        parsed.data,
      );
      if (deleted === null) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.get('/repositories/:id/backtests', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(trustService, req, res);
      if (!svc) return;
      const runs = await svc.listBacktests(req.authUser!.id, String(req.params.id));
      if (!runs) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(200).json({ runs });
    } catch (err) {
      next(err);
    }
  });

  router.post('/repositories/:id/backtests', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(trustService, req, res);
      if (!svc) return;
      const run = await svc.triggerBacktest(req.authUser!.id, String(req.params.id));
      if ('error' in run) {
        if (run.error === 'NO_SNAPSHOT') {
          sendError(res, req, 409, 'NO_SNAPSHOT', 'Repository has no published snapshot yet.');
          return;
        }
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(201).json(run);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

