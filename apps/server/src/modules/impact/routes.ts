import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  createComparisonRequestSchema,
  whatIfRequestSchema,
  type ApiErrorResponse,
} from '@ripplecite/shared';
import type { ImpactService } from './service.js';

function getService(
  service: ImpactService | null,
  req: Request,
  res: Response,
): ImpactService | null {
  if (!service) {
    const body: ApiErrorResponse = {
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured; impact analysis is unavailable.',
        requestId: req.requestId,
      },
    };
    res.status(503).json(body);
    return null;
  }
  return service;
}

function sendError(res: Response, req: Request, status: number, code: string, message: string) {
  const body: ApiErrorResponse = {
    error: { code, message, requestId: req.requestId },
  };
  res.status(status).json(body);
}

export function createImpactRoutes({
  impactService,
  requireAuth,
}: {
  impactService: ImpactService | null;
  requireAuth: RequestHandler;
}) {
  const router = Router();

  router.get('/repositories/:id/snapshots', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(impactService, req, res);
      if (!svc) return;
      const list = await svc.listSnapshots(req.authUser!.id, String(req.params.id));
      if (!list) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(200).json({ snapshots: list });
    } catch (err) {
      next(err);
    }
  });

  router.post('/repositories/:id/impact/what-if', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(impactService, req, res);
      if (!svc) return;
      const parsed = whatIfRequestSchema.safeParse(req.body);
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
      const result = await svc.runWhatIf(req.authUser!.id, String(req.params.id), parsed.data);
      if ('error' in result) {
        if (result.error === 'NOT_FOUND') {
          sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
          return;
        }
        if (result.error === 'NO_SNAPSHOT') {
          sendError(res, req, 409, 'NO_SNAPSHOT', 'Repository has no published snapshot yet.');
          return;
        }
        sendError(res, req, 404, 'NODE_NOT_FOUND', 'Selected node was not found in snapshot.');
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/repositories/:id/comparisons', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(impactService, req, res);
      if (!svc) return;
      const parsed = createComparisonRequestSchema.safeParse(req.body);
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
      const result = await svc.createComparison(
        req.authUser!.id,
        String(req.params.id),
        parsed.data,
      );
      if ('error' in result) {
        if (result.error === 'NOT_FOUND') {
          sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
          return;
        }
        sendError(res, req, 404, 'SNAPSHOT_NOT_FOUND', 'Base or head snapshot not found.');
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/repositories/:id/impact-reports', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(impactService, req, res);
      if (!svc) return;
      const reports = await svc.listReports(req.authUser!.id, String(req.params.id));
      if (!reports) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(200).json({ reports });
    } catch (err) {
      next(err);
    }
  });

  router.get('/impact-reports/:id', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(impactService, req, res);
      if (!svc) return;
      const report = await svc.getReport(req.authUser!.id, String(req.params.id));
      if (!report) {
        sendError(res, req, 404, 'NOT_FOUND', 'Impact report not found');
        return;
      }
      res.status(200).json(report);
    } catch (err) {
      next(err);
    }
  });

  router.get('/impact-reports/:id/graph-diff', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(impactService, req, res);
      if (!svc) return;
      const diff = await svc.getGraphDiff(req.authUser!.id, String(req.params.id));
      if (!diff) {
        sendError(res, req, 404, 'NOT_FOUND', 'Impact report not found');
        return;
      }
      res.status(200).json(diff);
    } catch (err) {
      next(err);
    }
  });

  router.get('/impact-reports/:id/export', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(impactService, req, res);
      if (!svc) return;
      const md = await svc.exportReportMarkdown(req.authUser!.id, String(req.params.id));
      if (!md) {
        sendError(res, req, 404, 'NOT_FOUND', 'Impact report not found');
        return;
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="ripplecite-impact-${String(req.params.id).slice(0, 8)}.md"`,
      );
      res.status(200).send(md);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
