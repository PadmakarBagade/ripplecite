import type { NextFunction, Request, Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { ApiErrorResponse } from '@ripplecite/shared';

export function createSecurityHeaders(isProduction: boolean) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https://avatars.githubusercontent.com'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        upgradeInsecureRequests: isProduction ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: isProduction ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });
}

/**
 * Verifies Origin/Referer on state-changing cookie-authenticated requests
 * to defend against CSRF (SPEC §15).
 */
export function createOriginGuard(allowedOrigins: readonly string[]) {
  const allowed = new Set(allowedOrigins.map((origin) => origin.replace(/\/+$/, '')));

  return (req: Request, res: Response, next: NextFunction) => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }

    const originHeader = req.header('origin');
    const refererHeader = req.header('referer');
    let requestOrigin: string | undefined;

    if (originHeader) {
      requestOrigin = originHeader.replace(/\/+$/, '');
    } else if (refererHeader) {
      try {
        requestOrigin = new URL(refererHeader).origin;
      } catch {
        requestOrigin = undefined;
      }
    }

    // If neither Origin nor Referer is present (e.g. non-browser API client without cookies),
    // allow only when no Cookie header is sent.
    if (!requestOrigin) {
      if (!req.header('cookie')) {
        next();
        return;
      }
      const body: ApiErrorResponse = {
        error: {
          code: 'FORBIDDEN_ORIGIN',
          message: 'Missing Origin header on cookie-authenticated request.',
          requestId: req.requestId,
        },
      };
      res.status(403).json(body);
      return;
    }

    if (!allowed.has(requestOrigin)) {
      const body: ApiErrorResponse = {
        error: {
          code: 'FORBIDDEN_ORIGIN',
          message: 'Request origin is not allowed.',
          requestId: req.requestId,
        },
      };
      res.status(403).json(body);
      return;
    }

    next();
  };
}

export function createRateLimiter(options: { windowMs: number; max: number; code: string }) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req: Request, res: Response) => {
      const body: ApiErrorResponse = {
        error: {
          code: options.code,
          message: 'Too many requests. Please wait and try again.',
          requestId: req.requestId,
        },
      };
      res.status(429).json(body);
    },
  });
}
