import express, { type RequestHandler } from 'express';
import { authStatusSchema, updateMeRequestSchema, type ApiErrorResponse } from '@ripplecite/shared';
import type { AuthService } from './service.js';

export function createAuthRoutes(options: {
  authService: AuthService | null;
  requireAuth: RequestHandler;
  providers: {
    github: boolean;
    google: boolean;
    smtpConfigured: boolean;
    emailVerificationRequired: boolean;
  };
}) {
  const router = express.Router();

  router.get('/auth/status', (_req, res) => {
    res.status(200).json(
      authStatusSchema.parse({
        emailPassword: options.authService !== null,
        emailVerificationRequired: options.providers.emailVerificationRequired,
        github: options.providers.github,
        google: options.providers.google,
        smtpConfigured: options.providers.smtpConfigured,
      }),
    );
  });

  router.get('/me', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.authService || !req.authUser) {
        const body: ApiErrorResponse = {
          error: {
            code: 'AUTH_NOT_CONFIGURED',
            message: 'Authentication service is not configured.',
            requestId: req.requestId,
          },
        };
        res.status(503).json(body);
        return;
      }

      const profile = await options.authService.getProfile(req.authUser.id);
      if (!profile) {
        const body: ApiErrorResponse = {
          error: {
            code: 'NOT_FOUND',
            message: 'User not found.',
            requestId: req.requestId,
          },
        };
        res.status(404).json(body);
        return;
      }
      res.status(200).json(profile);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/me', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.authService || !req.authUser) {
        const body: ApiErrorResponse = {
          error: {
            code: 'AUTH_NOT_CONFIGURED',
            message: 'Authentication service is not configured.',
            requestId: req.requestId,
          },
        };
        res.status(503).json(body);
        return;
      }

      const parsed = updateMeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        const body: ApiErrorResponse = {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid profile update payload.',
            details: parsed.error.issues,
            requestId: req.requestId,
          },
        };
        res.status(400).json(body);
        return;
      }

      const updated = await options.authService.updateProfile(
        req.authUser.id,
        parsed.data,
        req.requestId,
      );
      if (!updated) {
        const body: ApiErrorResponse = {
          error: {
            code: 'NOT_FOUND',
            message: 'User not found.',
            requestId: req.requestId,
          },
        };
        res.status(404).json(body);
        return;
      }
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/me', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.authService || !req.authUser) {
        const body: ApiErrorResponse = {
          error: {
            code: 'AUTH_NOT_CONFIGURED',
            message: 'Authentication service is not configured.',
            requestId: req.requestId,
          },
        };
        res.status(503).json(body);
        return;
      }

      const deleted = await options.authService.deleteAccount(req.authUser.id, req.requestId);
      if (!deleted) {
        const body: ApiErrorResponse = {
          error: {
            code: 'NOT_FOUND',
            message: 'User not found.',
            requestId: req.requestId,
          },
        };
        res.status(404).json(body);
        return;
      }
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
