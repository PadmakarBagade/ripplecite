import type { NextFunction, Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { ApiErrorResponse } from '@ripplecite/shared';
import type { AuthRuntime } from './auth.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

export type SessionResolver = (req: Request) => Promise<AuthenticatedUser | null>;

export function createBetterAuthSessionResolver(authRuntime: AuthRuntime): SessionResolver {
  return async (req) => {
    const result = await authRuntime.auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    if (!result?.user) return null;
    return {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
    };
  };
}

export function createRequireAuth(resolveSession: SessionResolver | null) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!resolveSession) {
      const body: ApiErrorResponse = {
        error: {
          code: 'AUTH_NOT_CONFIGURED',
          message: 'Authentication service is not configured (DATABASE_URL is unset).',
          requestId: req.requestId,
        },
      };
      res.status(503).json(body);
      return;
    }

    try {
      const authUser = await resolveSession(req);
      if (!authUser) {
        const body: ApiErrorResponse = {
          error: {
            code: 'UNAUTHORIZED',
            message: 'Authentication required.',
            requestId: req.requestId,
          },
        };
        res.status(401).json(body);
        return;
      }
      req.authUser = authUser;
      next();
    } catch (err) {
      next(err);
    }
  };
}
