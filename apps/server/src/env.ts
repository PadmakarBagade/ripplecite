import { z } from 'zod';

const envBoolean = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  RUN_WORKER_IN_API: envBoolean,

  // Database (required starting Phase 2)
  DATABASE_URL: z.string().min(1).optional(),

  // AI config invariants (optional until Phase 8)
  AI_DATA_POLICY: z.enum(['free', 'paid']).default('free'),
  EMBEDDING_DIMENSIONS: z.coerce
    .number()
    .int()
    .refine((value) => value === 768, {
      message: 'EMBEDDING_DIMENSIONS must be 768 to match the halfvec(768) schema column.',
    })
    .default(768),

  // Indexing limits
  INDEX_MAX_FILES: z.coerce.number().int().positive().default(5000),
  INDEX_MAX_FILE_BYTES: z.coerce.number().int().positive().default(512_000),
  INDEX_MAX_REPO_BYTES: z.coerce.number().int().positive().default(209_715_200),
  INDEX_FILE_PARSE_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${issues.join('\n')}`);
  }
  return result.data;
}
