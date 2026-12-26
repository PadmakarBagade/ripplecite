import express, { type RequestHandler } from 'express';
import { dashboardResponseSchema, type ApiErrorResponse } from '@ripplecite/shared';
import type { DashboardService } from './service.js';

export function createDashboardRoutes(options: {
  dashboardService: DashboardService | null;
  requireAuth: RequestHandler;
}) {
  const router = express.Router();

  router.get('/dashboard', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.dashboardService || !req.authUser) {
        const body: ApiErrorResponse = {
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Database is not configured.',
            requestId: req.requestId,
          },
        };
        res.status(503).json(body);
        return;
      }

      const data = await options.dashboardService.getDashboard(req.authUser.id);
      res.status(200).json(dashboardResponseSchema.parse(data));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
