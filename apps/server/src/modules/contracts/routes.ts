import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  createContractRequestSchema,
  reconcileContractRequestSchema,
  reviewContractResultRequestSchema,
  updateContractRequestSchema,
  type ApiErrorResponse,
} from '@ripplecite/shared';
import type { ContractsService } from './service.js';

function getService(
  service: ContractsService | null,
  req: Request,
  res: Response,
): ContractsService | null {
  if (!service) {
    const body: ApiErrorResponse = {
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured; Change Contracts are unavailable.',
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

export function createContractsRoutes({
  contractsService,
  requireAuth,
}: {
  contractsService: ContractsService | null;
  requireAuth: RequestHandler;
}) {
  const router = Router();

  router.get('/repositories/:id/contracts', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const list = await svc.listContracts(req.authUser!.id, String(req.params.id));
      if (!list) {
        sendError(res, req, 404, 'NOT_FOUND', 'Repository not found');
        return;
      }
      res.status(200).json({ contracts: list });
    } catch (err) {
      next(err);
    }
  });

  router.post('/repositories/:id/contracts', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const parsed = createContractRequestSchema.safeParse(req.body);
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
      const result = await svc.createContract(req.authUser!.id, String(req.params.id), parsed.data);
      if ('error' in result) {
        sendError(res, req, 404, result.error, 'Repository or snapshot not found');
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/contracts/:id', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const contract = await svc.getContract(req.authUser!.id, String(req.params.id));
      if (!contract) {
        sendError(res, req, 404, 'NOT_FOUND', 'Contract not found');
        return;
      }
      res.status(200).json(contract);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/contracts/:id', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const parsed = updateContractRequestSchema.safeParse(req.body);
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
      const result = await svc.updateContract(req.authUser!.id, String(req.params.id), parsed.data);
      if ('error' in result) {
        if (result.error === 'CONTRACT_FROZEN') {
          sendError(
            res,
            req,
            409,
            'CONTRACT_FROZEN',
            'Frozen contracts are immutable. Create a new version to edit.',
          );
          return;
        }
        sendError(res, req, 404, 'NOT_FOUND', 'Contract not found');
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/contracts/:id', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const ok = await svc.deleteContract(req.authUser!.id, String(req.params.id));
      if (!ok) {
        sendError(res, req, 404, 'NOT_FOUND', 'Contract not found');
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.post('/contracts/:id/freeze', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const result = await svc.freezeContract(req.authUser!.id, String(req.params.id));
      if ('error' in result) {
        if (result.error === 'ALREADY_FROZEN') {
          sendError(res, req, 409, 'ALREADY_FROZEN', 'Contract is already frozen.');
          return;
        }
        sendError(res, req, 404, 'NOT_FOUND', 'Contract not found');
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/contracts/:id/version', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const nextVer = await svc.createNewVersion(req.authUser!.id, String(req.params.id));
      if (!nextVer) {
        sendError(res, req, 404, 'NOT_FOUND', 'Contract not found');
        return;
      }
      res.status(201).json(nextVer);
    } catch (err) {
      next(err);
    }
  });

  router.post('/contracts/:id/reconcile', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const parsed = reconcileContractRequestSchema.safeParse(req.body);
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
      const result = await svc.reconcileContract(
        req.authUser!.id,
        String(req.params.id),
        parsed.data.headSnapshotId,
      );
      if ('error' in result) {
        if (result.error === 'NOT_FROZEN') {
          sendError(res, req, 409, 'NOT_FROZEN', 'Freeze the contract before reconciling.');
          return;
        }
        sendError(res, req, 404, result.error, 'Contract or head snapshot not found');
        return;
      }
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/contract-results/:id', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const parsed = reviewContractResultRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          req,
          400,
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Review note is required.',
        );
        return;
      }
      const updated = await svc.reviewResult(
        req.authUser!.id,
        String(req.params.id),
        parsed.data.reviewNote,
      );
      if (!updated) {
        sendError(res, req, 404, 'NOT_FOUND', 'Contract result not found');
        return;
      }
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.get('/contracts/:id/export', requireAuth, async (req, res, next) => {
    try {
      const svc = getService(contractsService, req, res);
      if (!svc) return;
      const md = await svc.exportContractMarkdown(req.authUser!.id, String(req.params.id));
      if (!md) {
        sendError(res, req, 404, 'NOT_FOUND', 'Contract not found');
        return;
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="ripplecite-contract-${String(req.params.id).slice(0, 8)}.md"`,
      );
      res.status(200).send(md);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
