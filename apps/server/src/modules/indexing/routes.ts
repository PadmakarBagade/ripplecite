import express, { type RequestHandler, type Response } from 'express';
import type { ApiErrorResponse } from '@ripplecite/shared';
import { IndexingError, type IndexingService } from './service.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function handleIndexingError(err: unknown, res: Response, requestId: string): boolean {
  if (err instanceof IndexingError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        requestId,
      },
    } satisfies ApiErrorResponse);
    return true;
  }
  return false;
}

export function createIndexingRoutes(options: {
  indexingService: IndexingService | null;
  requireAuth: RequestHandler;
}) {
  const router = express.Router();

  router.post('/repositories/:id/sync', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.indexingService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Indexing service is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }

      const job = await options.indexingService.triggerSync(req.authUser.id, id, 'manual');
      res.status(202).json({ job });
    } catch (err) {
      if (!handleIndexingError(err, res, req.requestId)) next(err);
    }
  });

  router.get('/repositories/:id/jobs', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.indexingService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Indexing service is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }

      const items = await options.indexingService.listJobs(req.authUser.id, id);
      res.status(200).json({ items });
    } catch (err) {
      if (!handleIndexingError(err, res, req.requestId)) next(err);
    }
  });

  router.get('/repositories/:id/coverage', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.indexingService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Indexing service is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }

      const coverage = await options.indexingService.getCoverage(req.authUser.id, id);
      if (!coverage) {
        res.status(404).json({
          error: {
            code: 'NO_SNAPSHOT',
            message: 'Repository has no published snapshot yet.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json(coverage);
    } catch (err) {
      if (!handleIndexingError(err, res, req.requestId)) next(err);
    }
  });

  router.post('/jobs/:id/cancel', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.indexingService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Indexing service is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Job not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }

      const job = await options.indexingService.cancelJob(req.authUser.id, id);
      if (!job) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Job not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json({ job });
    } catch (err) {
      if (!handleIndexingError(err, res, req.requestId)) next(err);
    }
  });

  // Server-Sent Events stream for real-time job stage and progress updates (SPEC §6 & §14).
  router.get('/jobs/:id/events', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.indexingService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Indexing service is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Job not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }

      const initial = await options.indexingService.getJob(req.authUser.id, id);
      if (!initial) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Job not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const writeEvent = (job: unknown) => {
        res.write(`event: progress\ndata: ${JSON.stringify(job)}\n\n`);
      };

      writeEvent(initial);

      const isTerminal = (status: string) =>
        status === 'completed' || status === 'failed' || status === 'cancelled';

      if (isTerminal(initial.status)) {
        res.end();
        return;
      }

      const unsubscribe = options.indexingService.subscribeJobEvents(id, (updated) => {
        writeEvent(updated);
        if (isTerminal(updated.status)) {
          cleanup();
          res.end();
        }
      });

      const pollTimer = setInterval(() => {
        void options.indexingService?.getJob(req.authUser!.id, id).then((latest) => {
          if (!latest) return;
          writeEvent(latest);
          if (isTerminal(latest.status)) {
            cleanup();
            res.end();
          }
        });
      }, 2000);

      const cleanup = () => {
        unsubscribe();
        clearInterval(pollTimer);
      };

      req.on('close', cleanup);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
