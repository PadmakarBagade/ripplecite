import { z } from 'zod';

export const indexJobStatusSchema = z.enum([
  'pending',
  'processing',
  'completed',
  'failed',
  'cancelled',
]);
export type IndexJobStatus = z.infer<typeof indexJobStatusSchema>;

export const indexJobStageSchema = z.enum([
  'fetch',
  'inventory',
  'filter',
  'secret_scan',
  'parse',
  'resolve',
  'extract_frameworks',
  'chunk',
  'embed',
  'publish_snapshot',
  'insights',
]);
export type IndexJobStage = z.infer<typeof indexJobStageSchema>;

export const indexJobSummarySchema = z.object({
  id: z.string().uuid(),
  repositoryId: z.string().uuid(),
  type: z.string(),
  status: indexJobStatusSchema,
  stage: z.string().nullable(),
  progress: z.number().int().min(0).max(100),
  commitSha: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type IndexJobSummary = z.infer<typeof indexJobSummarySchema>;

export const skippedFileSchema = z.object({
  path: z.string(),
  reason: z.string(),
});

export const redactionLocationSchema = z.object({
  path: z.string(),
  line: z.number().int().positive(),
  rule: z.string(),
});

export const coverageReportSchema = z.object({
  snapshotId: z.string().uuid().optional(),
  commitSha: z.string().optional(),
  analyzerVersion: z.string(),
  filesBySupportLevel: z.object({
    deep: z.number().int().nonnegative(),
    structural: z.number().int().nonnegative(),
    basic: z.number().int().nonnegative(),
  }),
  parsedCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  skippedFiles: z.array(skippedFileSchema),
  redactions: z.array(redactionLocationSchema),
  resolvedImports: z.number().int().nonnegative(),
  unresolvedImports: z.number().int().nonnegative(),
  resolvedCalls: z.number().int().nonnegative(),
  unresolvedCalls: z.number().int().nonnegative(),
  dynamicConstructs: z.number().int().nonnegative(),
  userConfirmedLinks: z.number().int().nonnegative(),
  forcePushFallback: z.boolean(),
  semanticSearchStatus: z.enum(['ready', 'pending', 'disabled']),
});
export type CoverageReport = z.infer<typeof coverageReportSchema>;

export const triggerSyncResponseSchema = z.object({
  job: indexJobSummarySchema,
});
export type TriggerSyncResponse = z.infer<typeof triggerSyncResponseSchema>;

export const jobsListResponseSchema = z.object({
  items: z.array(indexJobSummarySchema),
});
export type JobsListResponse = z.infer<typeof jobsListResponseSchema>;
