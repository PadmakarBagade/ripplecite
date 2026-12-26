import { z } from 'zod';

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string(),
  }),
});

export type ApiErrorResponse = z.infer<typeof apiErrorSchema>;

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.enum(['api', 'worker']),
  version: z.string(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const readinessResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  service: z.literal('api'),
  checks: z.record(z.string(), z.enum(['ok', 'skipped', 'error'])),
});

export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;

export const APP_TAGLINE = 'See the Ripple. Cite the Evidence. Close the Loop.';
