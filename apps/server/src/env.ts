import { z } from 'zod';

const envBoolean = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const optionalNonEmpty = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    APP_URL: z.string().url().default('http://localhost:5173'),
    RUN_WORKER_IN_API: envBoolean,

    // Database (required for full API/worker operation starting Phase 2)
    DATABASE_URL: optionalNonEmpty,

    // Authentication & encryption
    BETTER_AUTH_SECRET: optionalNonEmpty,
    TOKEN_ENCRYPTION_KEY: optionalNonEmpty,

    // OAuth providers (optional; hidden in UI if either value is unset)
    GOOGLE_CLIENT_ID: optionalNonEmpty,
    GOOGLE_CLIENT_SECRET: optionalNonEmpty,
    GITHUB_APP_ID: optionalNonEmpty,
    GITHUB_APP_SLUG: optionalNonEmpty,
    GITHUB_APP_CLIENT_ID: optionalNonEmpty,
    GITHUB_APP_CLIENT_SECRET: optionalNonEmpty,
    GITHUB_APP_PRIVATE_KEY: optionalNonEmpty,
    GITHUB_WEBHOOK_SECRET: optionalNonEmpty,

    // Email (optional in dev; logs links to server output when SMTP_URL is unset)
    SMTP_URL: optionalNonEmpty,
    EMAIL_FROM: z.string().email().default('noreply@example.com'),

    // AI config invariants (optional until Phase 8)
    GEMINI_API_KEY: optionalNonEmpty,
    GEMINI_CHAT_MODEL: optionalNonEmpty,
    GEMINI_EMBEDDING_MODEL: optionalNonEmpty,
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
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.DATABASE_URL) {
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in production.',
        });
      }
      if (!data.BETTER_AUTH_SECRET || data.BETTER_AUTH_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['BETTER_AUTH_SECRET'],
          message: 'BETTER_AUTH_SECRET must be at least 32 characters in production.',
        });
      }
      if (!data.TOKEN_ENCRYPTION_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['TOKEN_ENCRYPTION_KEY'],
          message: 'TOKEN_ENCRYPTION_KEY is required in production.',
        });
      }
    }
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
