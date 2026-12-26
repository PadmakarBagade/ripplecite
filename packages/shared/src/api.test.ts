import { describe, expect, it } from 'vitest';
import { apiErrorSchema, healthResponseSchema, readinessResponseSchema } from './index.js';

describe('@ripplecite/shared api schemas', () => {
  it('validates a standard API error envelope', () => {
    const parsed = apiErrorSchema.parse({
      error: {
        code: 'NOT_FOUND',
        message: 'Resource not found',
        requestId: 'req-123',
      },
    });
    expect(parsed.error.code).toBe('NOT_FOUND');
  });

  it('validates health and readiness responses', () => {
    expect(healthResponseSchema.parse({ status: 'ok', service: 'api', version: '0.1.0' })).toEqual({
      status: 'ok',
      service: 'api',
      version: '0.1.0',
    });

    expect(
      readinessResponseSchema.parse({
        status: 'ready',
        service: 'api',
        checks: { database: 'skipped' },
      }).status,
    ).toBe('ready');
  });
});
