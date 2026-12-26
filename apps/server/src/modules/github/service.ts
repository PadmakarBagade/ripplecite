import type { GitHubDiscoveredRepo, GitHubInstallationResponse } from '@ripplecite/shared';
import type { AuthService } from '../auth/service.js';
import type { RepositoriesService } from '../repositories/service.js';
import { GitHubApiError, type GitHubClient } from './client.js';
import type { GitHubInstallationRecord, GitHubRepository } from './repository.js';

function toInstallationResponse(record: GitHubInstallationRecord): GitHubInstallationResponse {
  return {
    id: record.id,
    installationId: record.installationId,
    accountLogin: record.accountLogin,
    accountType: record.accountType,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
  };
}

export interface GitHubConfigFlags {
  appSlug: string | undefined;
  oauthConfigured: boolean;
  webhookSecret: string | undefined;
  maxRepoBytes: number;
}

export interface GitHubService {
  readonly flags: GitHubConfigFlags;
  readonly client: GitHubClient;
  getStatus(): {
    appConfigured: boolean;
    oauthConfigured: boolean;
    webhookConfigured: boolean;
    appSlug: string | null;
    publicImportAvailable: true;
  };
  getInstallUrl(): string;
  verifyAndLinkInstallation(
    userId: string,
    installationId: number,
    requestId: string,
  ): Promise<GitHubInstallationResponse>;
  listInstallations(userId: string): Promise<GitHubInstallationResponse[]>;
  getInstallationRecordForUser(
    userId: string,
    recordId: string,
  ): Promise<GitHubInstallationRecord | null>;
  discoverRepositories(
    userId: string,
    options: {
      installationRecordId?: string | undefined;
      search?: string | undefined;
      page: number;
      perPage: number;
    },
  ): Promise<{ items: GitHubDiscoveredRepo[]; totalCount: number; page: number; perPage: number }>;
  handleWebhookEvent(input: {
    deliveryId: string;
    event: string;
    payload: Record<string, unknown>;
    requestId: string;
  }): Promise<{ deduplicated: boolean; actionTaken: string }>;
}

export function createGitHubService(options: {
  repo: GitHubRepository;
  client: GitHubClient;
  authService: AuthService;
  repositoriesService: RepositoriesService;
  flags: GitHubConfigFlags;
}): GitHubService {
  const { repo, client, authService, repositoriesService, flags } = options;

  return {
    flags,
    client,

    getStatus() {
      return {
        appConfigured: client.appConfigured && Boolean(flags.appSlug),
        oauthConfigured: flags.oauthConfigured,
        webhookConfigured: Boolean(flags.webhookSecret),
        appSlug: flags.appSlug ?? null,
        publicImportAvailable: true,
      };
    },

    getInstallUrl() {
      if (!client.appConfigured || !flags.appSlug) {
        throw new GitHubApiError(
          503,
          'GITHUB_APP_NOT_CONFIGURED',
          'GitHub App is not configured (set GITHUB_APP_ID, GITHUB_APP_SLUG, and GITHUB_APP_PRIVATE_KEY).',
        );
      }
      return `https://github.com/apps/${encodeURIComponent(flags.appSlug)}/installations/new`;
    },

    async verifyAndLinkInstallation(userId, installationId, requestId) {
      if (!client.appConfigured) {
        throw new GitHubApiError(
          503,
          'GITHUB_APP_NOT_CONFIGURED',
          'GitHub App is not configured on the server.',
        );
      }

      // Never trust installation_id from callback URLs — verify against the user's own GitHub OAuth grant.
      const userAccessToken = await authService.getProviderAccessToken(userId, 'github');
      if (!userAccessToken) {
        throw new GitHubApiError(
          403,
          'GITHUB_OAUTH_REQUIRED',
          'Link your GitHub account via GitHub sign-in before connecting an installation.',
        );
      }

      const verified = await client.verifyUserInstallationAccess(userAccessToken, installationId);
      if (!verified) {
        await authService.recordAuditEvent({
          userId,
          action: 'github.installation.spoof_blocked',
          targetType: 'github_installation',
          targetId: String(installationId),
          requestId,
        });
        throw new GitHubApiError(
          403,
          'INSTALLATION_ACCESS_DENIED',
          'Your GitHub account does not have access to this installation.',
        );
      }

      const record = await repo.upsertInstallation({
        userId,
        installationId: verified.id,
        accountLogin: verified.account.login,
        accountType: verified.account.type,
        status: verified.suspended_at ? 'suspended' : 'active',
      });

      await authService.recordAuditEvent({
        userId,
        action: 'github.installation.linked',
        targetType: 'github_installation',
        targetId: record.id,
        requestId,
        metadata: { installationId: verified.id, accountLogin: verified.account.login },
      });

      return toInstallationResponse(record);
    },

    async listInstallations(userId) {
      const records = await repo.listInstallationsByUser(userId);
      return records.map(toInstallationResponse);
    },

    getInstallationRecordForUser(userId, recordId) {
      return repo.findInstallationRecordByIdForUser(userId, recordId);
    },

    async discoverRepositories(userId, { installationRecordId, search, page, perPage }) {
      const installations = await repo.listInstallationsByUser(userId);
      const targets = installationRecordId
        ? installations.filter((item) => item.id === installationRecordId)
        : installations.filter((item) => item.status === 'active');

      if (installationRecordId && targets.length === 0) {
        throw new GitHubApiError(404, 'INSTALLATION_NOT_FOUND', 'GitHub installation not found.');
      }

      if (targets.length === 0) {
        return { items: [], totalCount: 0, page, perPage };
      }

      const connectedIds = await repositoriesService.listConnectedGithubRepoIds(userId);
      const needle = search?.trim().toLowerCase() ?? '';
      const discovered: GitHubDiscoveredRepo[] = [];
      let totalCount = 0;

      for (const inst of targets) {
        const result = await client.listInstallationRepositories(
          inst.installationId,
          page,
          perPage,
        );
        totalCount += result.totalCount;
        for (const r of result.repositories) {
          if (needle && !r.full_name.toLowerCase().includes(needle)) continue;
          discovered.push({
            githubRepoId: r.id,
            fullName: r.full_name,
            owner: r.owner.login,
            name: r.name,
            isPrivate: r.private,
            defaultBranch: r.default_branch,
            sizeKb: r.size,
            exceedsLimit: r.size * 1024 > flags.maxRepoBytes,
            installationId: inst.id,
            description: r.description,
            language: r.language,
            alreadyConnected: connectedIds.has(r.id),
          });
        }
      }

      return { items: discovered, totalCount, page, perPage };
    },

    async handleWebhookEvent({ deliveryId, event, payload, requestId }) {
      const isNew = await repo.recordWebhookDelivery(deliveryId, event);
      if (!isNew) {
        return { deduplicated: true, actionTaken: 'duplicate_ignored' };
      }

      const action = typeof payload.action === 'string' ? payload.action : undefined;
      const instObj =
        payload.installation && typeof payload.installation === 'object'
          ? (payload.installation as { id?: unknown })
          : undefined;
      const githubInstallationId = typeof instObj?.id === 'number' ? instObj.id : undefined;

      if (event === 'installation' && githubInstallationId !== undefined) {
        if (action === 'suspend') {
          client.clearInstallationToken(githubInstallationId);
          const updated = await repo.updateStatusByGithubInstallationId(
            githubInstallationId,
            'suspended',
          );
          await repositoriesService.purgeByInstallationRecordIds(
            updated.map((r) => r.id),
            'suspended',
          );
          await authService.recordAuditEvent({
            userId: null,
            action: 'github.installation.suspended',
            targetType: 'github_installation',
            targetId: String(githubInstallationId),
            requestId,
          });
          return { deduplicated: false, actionTaken: 'installation_suspended_and_purged' };
        }

        if (action === 'unsuspend') {
          await repo.updateStatusByGithubInstallationId(githubInstallationId, 'active');
          return { deduplicated: false, actionTaken: 'installation_unsuspended' };
        }

        if (action === 'deleted') {
          client.clearInstallationToken(githubInstallationId);
          const existing = await repo.findInstallationRecordsByGithubId(githubInstallationId);
          await repositoriesService.purgeByInstallationRecordIds(
            existing.map((r) => r.id),
            'removed',
          );
          await repo.deleteByGithubInstallationId(githubInstallationId);
          await authService.recordAuditEvent({
            userId: null,
            action: 'github.installation.deleted',
            targetType: 'github_installation',
            targetId: String(githubInstallationId),
            requestId,
          });
          return { deduplicated: false, actionTaken: 'installation_deleted_and_purged' };
        }
      }

      if (
        event === 'installation_repositories' &&
        githubInstallationId !== undefined &&
        action === 'removed'
      ) {
        const removedRaw = Array.isArray(payload.repositories_removed)
          ? payload.repositories_removed
          : [];
        const removedIds = removedRaw
          .map((item) =>
            item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'number'
              ? (item as { id: number }).id
              : null,
          )
          .filter((id): id is number => id !== null);
        const existing = await repo.findInstallationRecordsByGithubId(githubInstallationId);
        await repositoriesService.purgeByGithubRepoIds(
          existing.map((r) => r.id),
          removedIds,
          'removed',
        );
        await authService.recordAuditEvent({
          userId: null,
          action: 'github.repositories.removed',
          targetType: 'github_installation',
          targetId: String(githubInstallationId),
          requestId,
          metadata: { removedCount: removedIds.length },
        });
        return { deduplicated: false, actionTaken: 'repositories_purged' };
      }

      // push, pull_request, and check_run deliveries are recorded and deduplicated;
      // background worker enqueueing wires in Phase 4 / Phase 7.
      return { deduplicated: false, actionTaken: `recorded:${event}` };
    },
  };
}
