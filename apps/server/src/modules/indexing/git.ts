import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface GitFetchOptions {
  remoteUrl: string;
  branch: string;
  previousCommitSha?: string | null | undefined;
  accessToken?: string | undefined;
  timeoutMs?: number | undefined;
}

export interface GitFetchResult {
  tempDir: string;
  commitSha: string;
  forcePushFallback: boolean;
}

async function runGit(
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number | undefined },
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('git', args, {
    cwd: options.cwd,
    env: options.env,
    timeout: options.timeoutMs ?? 120_000,
    maxBuffer: 10 * 1024 * 1024,
  });
}

/**
 * Clones a repository into an isolated temporary directory with hooks,
 * submodules, LFS, and symlinks disabled (SPEC §6).
 * Caller MUST invoke cleanupTempDir(result.tempDir) in a finally block.
 */
export async function fetchRepositorySafely(options: GitFetchOptions): Promise<GitFetchResult> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ripplecite-idx-'));
  const emptyHooksDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ripplecite-nohooks-'));

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_LFS_SKIP_SMUDGE: '1',
    GIT_ALLOW_PROTOCOL: 'https:http:file',
  };

  // Pass token in-memory via git http.extraheader without writing to disk or logs.
  const authArgs: string[] = [];
  if (options.accessToken) {
    const basic = Buffer.from(`x-access-token:${options.accessToken}`, 'utf8').toString('base64');
    authArgs.push('-c', `http.extraheader=AUTHORIZATION: basic ${basic}`);
  }

  try {
    await runGit(
      [
        ...authArgs,
        'clone',
        '--no-checkout',
        '--single-branch',
        '--branch',
        options.branch,
        '--depth',
        '50',
        '-c',
        `core.hooksPath=${emptyHooksDir}`,
        '-c',
        'core.symlinks=false',
        '-c',
        'submodule.recurse=false',
        options.remoteUrl,
        tempDir,
      ],
      { env, timeoutMs: options.timeoutMs },
    );

    await runGit(
      [
        '-c',
        `core.hooksPath=${emptyHooksDir}`,
        '-c',
        'core.symlinks=false',
        'checkout',
        '--force',
        'HEAD',
      ],
      { cwd: tempDir, env, timeoutMs: options.timeoutMs },
    );

    const { stdout: headOut } = await runGit(['rev-parse', 'HEAD'], {
      cwd: tempDir,
      env,
      timeoutMs: 10_000,
    });
    const commitSha = headOut.trim();

    let forcePushFallback = false;
    if (options.previousCommitSha && options.previousCommitSha !== commitSha) {
      try {
        await runGit(['cat-file', '-e', `${options.previousCommitSha}^{commit}`], {
          cwd: tempDir,
          env,
          timeoutMs: 10_000,
        });
      } catch {
        // Previous commit is unreachable (e.g. force push); fall back to full re-index.
        forcePushFallback = true;
      }
    }

    return { tempDir, commitSha, forcePushFallback };
  } catch (err) {
    await cleanupTempDir(tempDir);
    throw err;
  } finally {
    await cleanupTempDir(emptyHooksDir);
  }
}

export async function cleanupTempDir(dirPath: string): Promise<void> {
  await fs.rm(dirPath, { recursive: true, force: true }).catch(() => undefined);
}
