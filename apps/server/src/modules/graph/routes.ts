import express, { type RequestHandler } from 'express';
import { graphViewSchema, type ApiErrorResponse } from '@ripplecite/shared';
import type { GraphService } from './service.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createGraphRoutes(options: {
  graphService: GraphService | null;
  requireAuth: RequestHandler;
}) {
  const router = express.Router();

  const getService = (res: express.Response, requestId: string): GraphService | null => {
    if (!options.graphService) {
      res.status(503).json({
        error: {
          code: 'DATABASE_NOT_CONFIGURED',
          message: 'Graph service is not configured.',
          requestId,
        },
      } satisfies ApiErrorResponse);
      return null;
    }
    return options.graphService;
  };

  router.get('/repositories/:id/tree', options.requireAuth, async (req, res, next) => {
    try {
      const svc = getService(res, req.requestId);
      if (!svc || !req.authUser) return;
      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      const tree = await svc.getFileTree(req.authUser.id, id);
      if (!tree) {
        res.status(404).json({
          error: {
            code: 'NOT_FOUND',
            message: 'No published snapshot found.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json(tree);
    } catch (err) {
      next(err);
    }
  });

  router.get('/repositories/:id/files/:fileId', options.requireAuth, async (req, res, next) => {
    try {
      const svc = getService(res, req.requestId);
      if (!svc || !req.authUser) return;
      const id = String(req.params.id ?? '');
      const fileId = String(req.params.fileId ?? '');
      if (!UUID_REGEX.test(id) || !UUID_REGEX.test(fileId)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'File not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      const detail = await svc.getFileDetail(req.authUser.id, id, fileId);
      if (!detail) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'File not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.get('/repositories/:id/symbols', options.requireAuth, async (req, res, next) => {
    try {
      const svc = getService(res, req.requestId);
      if (!svc || !req.authUser) return;
      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const items = await svc.listSymbols(req.authUser.id, id, q);
      if (!items) {
        res.status(404).json({
          error: {
            code: 'NOT_FOUND',
            message: 'No published snapshot found.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/repositories/:id/search', options.requireAuth, async (req, res, next) => {
    try {
      const svc = getService(res, req.requestId);
      if (!svc || !req.authUser) return;
      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const result = await svc.search(req.authUser.id, id, q);
      if (!result) {
        res.status(404).json({
          error: {
            code: 'NOT_FOUND',
            message: 'No published snapshot found.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/repositories/:id/graph', options.requireAuth, async (req, res, next) => {
    try {
      const svc = getService(res, req.requestId);
      if (!svc || !req.authUser) return;
      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      const parsedView = graphViewSchema.safeParse(req.query.view ?? 'overview');
      const view = parsedView.success ? parsedView.data : 'overview';

      const graph = await svc.getGraph(req.authUser.id, id, {
        view,
        focus: typeof req.query.focus === 'string' ? req.query.focus : undefined,
        depth: req.query.depth ? Number(req.query.depth) : undefined,
        edgeKind: typeof req.query.edgeKind === 'string' ? req.query.edgeKind : undefined,
        layer: typeof req.query.layer === 'string' ? req.query.layer : undefined,
        confidence: typeof req.query.confidence === 'string' ? req.query.confidence : undefined,
        budgetNodes: req.query.budgetNodes ? Number(req.query.budgetNodes) : undefined,
        budgetEdges: req.query.budgetEdges ? Number(req.query.budgetEdges) : undefined,
      });
      if (!graph) {
        res.status(404).json({
          error: {
            code: 'NOT_FOUND',
            message: 'No published snapshot found.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json(graph);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/repositories/:id/graph/nodes/:nodeId',
    options.requireAuth,
    async (req, res, next) => {
      try {
        const svc = getService(res, req.requestId);
        if (!svc || !req.authUser) return;
        const id = String(req.params.id ?? '');
        const nodeId = String(req.params.nodeId ?? '');
        if (!UUID_REGEX.test(id) || !UUID_REGEX.test(nodeId)) {
          res.status(404).json({
            error: { code: 'NOT_FOUND', message: 'Node not found.', requestId: req.requestId },
          } satisfies ApiErrorResponse);
          return;
        }
        const detail = await svc.getNodeDetail(req.authUser.id, id, nodeId);
        if (!detail) {
          res.status(404).json({
            error: { code: 'NOT_FOUND', message: 'Node not found.', requestId: req.requestId },
          } satisfies ApiErrorResponse);
          return;
        }
        res.status(200).json(detail);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/repositories/:id/graph/path', options.requireAuth, async (req, res, next) => {
    try {
      const svc = getService(res, req.requestId);
      if (!svc || !req.authUser) return;
      const id = String(req.params.id ?? '');
      const from = typeof req.query.from === 'string' ? req.query.from : '';
      const to = typeof req.query.to === 'string' ? req.query.to : '';
      if (!UUID_REGEX.test(id) || !from || !to) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Provide valid from and to node IDs.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      const result = await svc.getShortestPath(req.authUser.id, id, from, to);
      if (!result) {
        res.status(404).json({
          error: {
            code: 'NOT_FOUND',
            message: 'No published snapshot found.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
