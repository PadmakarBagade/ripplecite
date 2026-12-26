import { z } from 'zod';

export const meResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  emailVerified: z.boolean(),
  image: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  providers: z.array(z.string()),
});

export type MeResponse = z.infer<typeof meResponseSchema>;

export const updateMeRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    image: z.string().url().max(2048).nullable().optional(),
  })
  .refine((data) => data.name !== undefined || data.image !== undefined, {
    message: 'Provide at least one field to update.',
  });

export type UpdateMeRequest = z.infer<typeof updateMeRequestSchema>;

export const authStatusSchema = z.object({
  emailPassword: z.boolean(),
  emailVerificationRequired: z.boolean(),
  github: z.boolean(),
  google: z.boolean(),
  smtpConfigured: z.boolean(),
});

export type AuthStatusResponse = z.infer<typeof authStatusSchema>;

export const dashboardResponseSchema = z.object({
  counts: z.object({
    repositories: z.number().int().nonnegative(),
    indexedFiles: z.number().int().nonnegative(),
    linesAnalyzed: z.number().int().nonnegative(),
    lastIndexedAt: z.string().nullable(),
  }),
  recentRepositories: z.array(
    z.object({
      id: z.string().uuid(),
      fullName: z.string(),
      trackedBranch: z.string(),
      isPrivate: z.boolean(),
      status: z.string(),
      updatedAt: z.string(),
    }),
  ),
  recentConversations: z.array(
    z.object({
      id: z.string().uuid(),
      repositoryId: z.string().uuid(),
      title: z.string(),
      updatedAt: z.string(),
    }),
  ),
  recentImpactReports: z.array(
    z.object({
      id: z.string().uuid(),
      repositoryId: z.string().uuid(),
      priority: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  languageDistribution: z.array(
    z.object({
      language: z.string(),
      files: z.number().int().nonnegative(),
      lines: z.number().int().nonnegative(),
    }),
  ),
  recentActivity: z.array(
    z.object({
      id: z.string().uuid(),
      repositoryId: z.string().uuid(),
      type: z.string(),
      status: z.string(),
      stage: z.string().nullable(),
      progress: z.number().int().min(0).max(100),
      updatedAt: z.string(),
    }),
  ),
});

export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;
