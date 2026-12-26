import { createSign } from 'node:crypto';

export class GitHubApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly resetAt: string | null;

  constructor(status: number, code: string, message: string, resetAt: string | null = null) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.code = code;
    this.resetAt = resetAt;
  }
}

export interface GitHubRepoPayload {
  id: number;
  full_name: string;
  name: string;
  owner: { login: string };
  private: boolean;
  default_branch: string;
  size: number; // KB
  description: string | null;
  language: string | null;
}

export interface GitHubUserInstallation {
  id: number;
  account: { login: string; type: string };
  suspended_at: string | null;
}

export interface GitHubClient {
  readonly appConfigured: boolean;
  getInstallationToken(installationId: number): Promise<string>;
  clearInstallationToken(installationId: number): void;
  listUserInstallations(userAccessToken: string): Promise<GitHubUserInstallation[]>;
  verifyUserInstallationAccess(
    userAccessToken: string,
    installationId: number,
  ): Promise<GitHubUserInstallation | null>;
  listInstallationRepositories(
    installationId: number,
    page?: number,
    perPage?: number,
  ): Promise<{ totalCount: number; repositories: GitHubRepoPayload[] }>;
  getRepository(owner: string, repo: string, installationId?: number): Promise<GitHubRepoPayload>;
  listBranches(owner: string, repo: string, installationId?: number): Promise<string[]>;
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function normalizePrivateKeyPem(rawKey: string): string {
  return rawKey.replace(/\\n/g, '\n').trim();
}

export function createGitHubAppJwt(
  appId: string,
  privateKeyPem: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      iat: nowSeconds - 60,
      exp: nowSeconds + 9 * 60,
      iss: appId,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(normalizePrivateKeyPem(privateKeyPem));
  return `${signingInput}.${base64Url(signature)}`;
}

function parseResetAt(headers: Headers): string | null {
  const reset = headers.get('x-ratelimit-reset');
  if (reset && /^\d+$/.test(reset)) {
    return new Date(Number(reset) * 1000).toISOString();
  }
  const retryAfter = headers.get('retry-after');
  if (retryAfter && /^\d+$/.test(retryAfter)) {
    return new Date(Date.now() + Number(retryAfter) * 1000).toISOString();
  }
  return null;
}

export function mapGitHubHttpError(status: number, headers: Headers): GitHubApiError {
  const remaining = headers.get('x-ratelimit-remaining');
  const resetAt = parseResetAt(headers);

  if (status === 429 || (status === 403 && remaining === '0')) {
    const resetMsg = resetAt ? ` Resets at ${resetAt}.` : '';
    return new GitHubApiError(
      429,
      'GITHUB_RATE_LIMITED',
      `GitHub API rate limit exceeded.${resetMsg}`,
      resetAt,
    );
  }
  if (status === 401) {
    return new GitHubApiError(
      401,
      'GITHUB_UNAUTHORIZED',
      'GitHub authentication failed or expired. Reconnect GitHub and try again.',
      resetAt,
    );
  }
  if (status === 403) {
    return new GitHubApiError(
      403,
      'GITHUB_FORBIDDEN',
      'GitHub denied access to this resource. Check repository permissions or installation access.',
      resetAt,
    );
  }
  if (status === 404) {
    return new GitHubApiError(
      404,
      'GITHUB_NOT_FOUND',
      'GitHub repository or installation was not found.',
      resetAt,
    );
  }
  if (status === 422) {
    return new GitHubApiError(
      422,
      'GITHUB_VALIDATION_FAILED',
      'GitHub rejected the request parameters.',
      resetAt,
    );
  }
  return new GitHubApiError(
    502,
    'GITHUB_UPSTREAM_ERROR',
    `GitHub API returned unexpected status ${status}.`,
    resetAt,
  );
}

interface CachedToken {
  token: string;
  expiresAtMs: number;
}

export function createGitHubClient(options: {
  appId?: string | undefined;
  privateKey?: string | undefined;
  apiBaseUrl?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
  maxRetries?: number | undefined;
}): GitHubClient {
  const apiBase = (options.apiBaseUrl ?? 'https://api.github.com').replace(/\/+$/, '');
  const fetchFn = options.fetchImpl ?? fetch;
  const maxRetries = options.maxRetries ?? 2;
  const appConfigured = Boolean(options.appId && options.privateKey);
  const tokenCache = new Map<number, CachedToken>();

  async function requestJson<T>(
    pathname: string,
    init: RequestInit & { token?: string | undefined } = {},
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/vnd.github+json');
    headers.set('X-GitHub-Api-Version', '2022-11-28');
    headers.set('User-Agent', 'Ripplecite');
    if (init.token) {
      headers.set('Authorization', `Bearer ${init.token}`);
    }

    let attempt = 0;
    while (true) {
      const response = await fetchFn(`${apiBase}${pathname}`, {
        ...init,
        headers,
      });

      if (response.ok) {
        return (await response.json()) as T;
      }

      const canRetry = attempt < maxRetries && (response.status >= 500 || response.status === 503);
      if (canRetry) {
        attempt += 1;
        const baseDelayMs = 150 * Math.pow(2, attempt - 1);
        const jitterMs = Math.floor(Math.random() * 100);
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs + jitterMs));
        continue;
      }

      throw mapGitHubHttpError(response.status, response.headers);
    }
  }

  async function getInstallationToken(installationId: number): Promise<string> {
    if (!appConfigured || !options.appId || !options.privateKey) {
      throw new GitHubApiError(
        503,
        'GITHUB_APP_NOT_CONFIGURED',
        'GitHub App credentials are not configured on the server.',
      );
    }

    const cached = tokenCache.get(installationId);
    if (cached && cached.expiresAtMs - Date.now() > 120_000) {
      return cached.token;
    }

    const jwt = createGitHubAppJwt(options.appId, options.privateKey);
    const data = await requestJson<{ token: string; expires_at: string }>(
      `/app/installations/${installationId}/access_tokens`,
      { method: 'POST', token: jwt },
    );

    // Kept strictly in memory — never persisted or logged.
    tokenCache.set(installationId, {
      token: data.token,
      expiresAtMs: Date.parse(data.expires_at),
    });
    return data.token;
  }

  async function listUserInstallations(userAccessToken: string): Promise<GitHubUserInstallation[]> {
    const data = await requestJson<{ installations: GitHubUserInstallation[] }>(
      '/user/installations?per_page=100',
      { token: userAccessToken },
    );
    return data.installations;
  }

  return {
    appConfigured,
    getInstallationToken,
    clearInstallationToken(installationId) {
      tokenCache.delete(installationId);
    },
    listUserInstallations,
    async verifyUserInstallationAccess(userAccessToken, installationId) {
      const installations = await listUserInstallations(userAccessToken);
      return installations.find((item) => item.id === installationId) ?? null;
    },
    async listInstallationRepositories(installationId, page = 1, perPage = 30) {
      const token = await getInstallationToken(installationId);
      const data = await requestJson<{
        total_count: number;
        repositories: GitHubRepoPayload[];
      }>(`/installation/repositories?page=${page}&per_page=${perPage}`, { token });
      return { totalCount: data.total_count, repositories: data.repositories };
    },
    async getRepository(owner, repo, installationId) {
      const token =
        installationId !== undefined ? await getInstallationToken(installationId) : undefined;
      return requestJson<GitHubRepoPayload>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        { token },
      );
    },
    async listBranches(owner, repo, installationId) {
      const token =
        installationId !== undefined ? await getInstallationToken(installationId) : undefined;
      const data = await requestJson<Array<{ name: string }>>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`,
        { token },
      );
      return data.map((branch) => branch.name);
    },
  };
}
