import { z } from 'zod';

/**
 * Strictly validates public GitHub repository URLs to prevent SSRF (SPEC §5).
 * Accepts ONLY https://github.com/{owner}/{repo} (with optional trailing slash or .git).
 */
const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

export function parsePublicGitHubRepoUrl(rawUrl: string): { owner: string; repo: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.hostname.toLowerCase() !== 'github.com') return null;
  if (parsed.port !== '') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  if (parsed.search !== '' || parsed.hash !== '') return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length !== 2) return null;

  const owner = segments[0];
  let repo = segments[1];
  if (!owner || !repo) return null;
  if (repo.endsWith('.git')) {
    repo = repo.slice(0, -4);
  }
  if (!repo || repo === '.' || repo === '..') return null;
  if (!OWNER_PATTERN.test(owner) || !REPO_PATTERN.test(repo)) return null;

  return { owner, repo };
}

export const publicRepoUrlSchema = z
  .string()
  .trim()
  .max(300)
  .refine((val) => parsePublicGitHubRepoUrl(val) !== null, {
    message: 'Only https://github.com/{owner}/{repo} URLs are allowed.',
  });

export const githubStatusSchema = z.object({
  appConfigured: z.boolean(),
  oauthConfigured: z.boolean(),
  webhookConfigured: z.boolean(),
  appSlug: z.string().nullable(),
  publicImportAvailable: z.literal(true),
});

export type GitHubStatusResponse = z.infer<typeof githubStatusSchema>;

export const githubInstallUrlSchema = z.object({
  url: z.string().url(),
});

export const githubInstallationSchema = z.object({
  id: z.string().uuid(),
  installationId: z.number().int().positive(),
  accountLogin: z.string(),
  accountType: z.string(),
  status: z.string(),
  createdAt: z.string(),
});

export type GitHubInstallationResponse = z.infer<typeof githubInstallationSchema>;

export const githubDiscoveredRepoSchema = z.object({
  githubRepoId: z.number().int().positive(),
  fullName: z.string(),
  owner: z.string(),
  name: z.string(),
  isPrivate: z.boolean(),
  defaultBranch: z.string(),
  sizeKb: z.number().int().nonnegative(),
  exceedsLimit: z.boolean(),
  installationId: z.string().uuid().nullable(),
  description: z.string().nullable(),
  language: z.string().nullable(),
  alreadyConnected: z.boolean(),
});

export type GitHubDiscoveredRepo = z.infer<typeof githubDiscoveredRepoSchema>;

export const repositorySummarySchema = z.object({
  id: z.string().uuid(),
  githubRepoId: z.number().int().positive(),
  fullName: z.string(),
  isPrivate: z.boolean(),
  defaultBranch: z.string(),
  trackedBranch: z.string(),
  currentSnapshotId: z.string().uuid().nullable(),
  installationId: z.string().uuid().nullable(),
  status: z.string(),
  excludePatterns: z.array(z.string()),
  aiConsentAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type RepositorySummary = z.infer<typeof repositorySummarySchema>;

export const createRepositoryRequestSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('public_url'),
    url: publicRepoUrlSchema,
    trackedBranch: z.string().trim().min(1).max(255).optional(),
  }),
  z.object({
    source: z.literal('installation'),
    installationRecordId: z.string().uuid(),
    fullName: z
      .string()
      .trim()
      .refine((v) => {
        const parts = v.split('/');
        return parts.length === 2 && Boolean(parts[0]) && Boolean(parts[1]);
      }, 'fullName must be owner/repo'),
    trackedBranch: z.string().trim().min(1).max(255).optional(),
  }),
]);

export type CreateRepositoryRequest = z.infer<typeof createRepositoryRequestSchema>;

export const updateRepositoryRequestSchema = z
  .object({
    trackedBranch: z.string().trim().min(1).max(255).optional(),
    excludePatterns: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
    aiConsent: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.trackedBranch !== undefined ||
      data.excludePatterns !== undefined ||
      data.aiConsent !== undefined,
    { message: 'Provide at least one field to update.' },
  );

export type UpdateRepositoryRequest = z.infer<typeof updateRepositoryRequestSchema>;

export const githubInstallationsListSchema = z.object({
  items: z.array(githubInstallationSchema),
});

export const githubDiscoveredReposListSchema = z.object({
  items: z.array(githubDiscoveredRepoSchema),
  totalCount: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  perPage: z.number().int().positive(),
});

export const paginatedRepositoriesSchema = z.object({
  items: z.array(repositorySummarySchema),
  nextCursor: z.string().nullable(),
});

export type PaginatedRepositoriesResponse = z.infer<typeof paginatedRepositoriesSchema>;
