import express, { type RequestHandler, type Response } from 'express';
import {
  createRepositoryRequestSchema,
  parsePublicGitHubRepoUrl,
  updateRepositoryRequestSchema,
  type ApiErrorResponse,
} from '@ripplecite/shared';
import { GitHubApiError } from '../github/client.js';
import type { GitHubService } from '../github/service.js';
import type { RepositoriesService } from './service.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sendGitHubError(err: unknown, res: Response, requestId: string): boolean {
  if (err instanceof GitHubApiError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.resetAt ? { details: { resetAt: err.resetAt } } : {}),
        requestId,
      },
    } satisfies ApiErrorResponse);
    return true;
  }
  return false;
}

export function createRepositoriesRoutes(options: {
  repositoriesService: RepositoriesService | null;
  githubService: GitHubService | null;
  requireAuth: RequestHandler;
  maxRepoBytes: number;
}) {
  const router = express.Router();

  router.get('/repositories', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.repositoriesService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Database is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      const limit = Number(req.query.limit) || 20;
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
      const page = await options.repositoriesService.list(req.authUser.id, { limit, cursor });
      res.status(200).json(page);
    } catch (err) {
      next(err);
    }
  });

  router.post('/repositories', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.repositoriesService || !options.githubService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Repository import service is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const parsed = createRepositoryRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid repository import request.',
            details: parsed.error.issues,
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      let owner: string;
      let repoName: string;
      let installationRecordId: string | null = null;
      let githubInstallationId: number | undefined;

      if (parsed.data.source === 'public_url') {
        const extracted = parsePublicGitHubRepoUrl(parsed.data.url);
        if (!extracted) {
          res.status(400).json({
            error: {
              code: 'INVALID_REPO_URL',
              message: 'Only https://github.com/{owner}/{repo} URLs are allowed.',
              requestId: req.requestId,
            },
          } satisfies ApiErrorResponse);
          return;
        }
        owner = extracted.owner;
        repoName = extracted.repo;
      } else {
        const inst = await options.githubService.getInstallationRecordForUser(
          req.authUser.id,
          parsed.data.installationRecordId,
        );
        if (!inst) {
          res.status(404).json({
            error: {
              code: 'NOT_FOUND',
              message: 'GitHub installation not found.',
              requestId: req.requestId,
            },
          } satisfies ApiErrorResponse);
          return;
        }
        const [o, r] = parsed.data.fullName.split('/');
        if (!o || !r) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'fullName must be owner/repo.',
              requestId: req.requestId,
            },
          } satisfies ApiErrorResponse);
          return;
        }
        owner = o;
        repoName = r;
        installationRecordId = inst.id;
        githubInstallationId = inst.installationId;
      }

      const ghRepo = await options.githubService.client.getRepository(
        owner,
        repoName,
        githubInstallationId,
      );

      if (parsed.data.source === 'public_url' && ghRepo.private) {
        res.status(403).json({
          error: {
            code: 'REPOSITORY_PRIVATE',
            message: 'Private repositories require installing the GitHub App.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      // Size pre-check (SPEC §4.5 & §6).
      const estimatedBytes = ghRepo.size * 1024;
      if (estimatedBytes > options.maxRepoBytes) {
        const limitMb = Math.round(options.maxRepoBytes / (1024 * 1024));
        const actualMb = Math.round(estimatedBytes / (1024 * 1024));
        res.status(422).json({
          error: {
            code: 'REPO_TOO_LARGE',
            message: `Repository size (~${actualMb} MB) exceeds the configured limit (${limitMb} MB).`,
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const existing = await options.repositoriesService.findByUserAndGithubRepoId(
        req.authUser.id,
        ghRepo.id,
      );
      if (existing) {
        res.status(409).json({
          error: {
            code: 'REPOSITORY_EXISTS',
            message: 'This repository is already connected to your account.',
            details: { repositoryId: existing.id },
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }

      const created = await options.repositoriesService.create({
        userId: req.authUser.id,
        installationId: installationRecordId,
        githubRepoId: ghRepo.id,
        fullName: ghRepo.full_name,
        isPrivate: ghRepo.private,
        defaultBranch: ghRepo.default_branch,
        trackedBranch: parsed.data.trackedBranch ?? ghRepo.default_branch,
      });

      res.status(201).json(created);
    } catch (err) {
      if (!sendGitHubError(err, res, req.requestId)) next(err);
    }
  });

  router.get('/repositories/:id', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.repositoriesService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Database is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      const repo = await options.repositoriesService.getById(req.authUser.id, id);
      if (!repo) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json(repo);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/repositories/:id', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.repositoriesService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Database is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      const parsed = updateRepositoryRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid repository update payload.',
            details: parsed.error.issues,
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      const updated = await options.repositoriesService.update(req.authUser.id, id, parsed.data);
      if (!updated) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/repositories/:id', options.requireAuth, async (req, res, next) => {
    try {
      if (!options.repositoriesService || !req.authUser) {
        res.status(503).json({
          error: {
            code: 'DATABASE_NOT_CONFIGURED',
            message: 'Database is not configured.',
            requestId: req.requestId,
          },
        } satisfies ApiErrorResponse);
        return;
      }
      const id = String(req.params.id ?? '');
      if (!UUID_REGEX.test(id)) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      const deleted = await options.repositoriesService.delete(req.authUser.id, id);
      if (!deleted) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Repository not found.', requestId: req.requestId },
        } satisfies ApiErrorResponse);
        return;
      }
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
