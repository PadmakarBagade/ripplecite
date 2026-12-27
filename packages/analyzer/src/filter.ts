import fs from 'node:fs/promises';
import path from 'node:path';
import ignore, { type Ignore } from 'ignore';

export interface SkippedFile {
  path: string;
  reason: string;
}

export interface InventoryFile {
  relativePath: string;
  absolutePath: string;
  bytes: number;
}

export interface FilterResult {
  included: InventoryFile[];
  skipped: SkippedFile[];
  lockfilePaths: string[];
}

export interface FilterOptions {
  rootDir: string;
  maxFiles: number;
  maxFileBytes: number;
  maxRepoBytes: number;
  userExcludePatterns?: readonly string[] | undefined;
}

const ALWAYS_EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  'vendor',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.output',
  'venv',
  '.venv',
  '__pycache__',
  'coverage',
  '.turbo',
  '.cache',
]);

const LOCKFILES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'poetry.lock',
  'pipfile.lock',
  'cargo.lock',
]);

const SECRET_FILE_PATTERNS = [
  /^\.env($|\.)/i,
  /\.(pem|key|crt|cer|p12|pfx|jks|keystore)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
];

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.bmp',
  '.tiff',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.otf',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.bz2',
  '.7z',
  '.rar',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.wasm',
  '.mp3',
  '.mp4',
  '.mov',
  '.avi',
  '.wav',
  '.sqlite',
  '.db',
  '.bin',
]);

export function isSecretFileName(basename: string): boolean {
  return SECRET_FILE_PATTERNS.some((re) => re.test(basename));
}

export function isMinifiedOrGenerated(relativePath: string): boolean {
  const base = path.posix.basename(relativePath).toLowerCase();
  if (base.endsWith('.min.js') || base.endsWith('.min.css') || base.endsWith('.bundle.js')) {
    return true;
  }
  if (base.endsWith('.map') && (base.endsWith('.js.map') || base.endsWith('.css.map'))) {
    return true;
  }
  return false;
}

export function isProbablyBinaryBuffer(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

async function loadIgnoreRules(dirPath: string): Promise<Ignore> {
  const ig = ignore();
  for (const filename of ['.gitignore', '.rippleciteignore']) {
    try {
      const content = await fs.readFile(path.join(dirPath, filename), 'utf8');
      ig.add(content);
    } catch {
      // File not present.
    }
  }
  return ig;
}

export async function collectAndFilterFiles(options: FilterOptions): Promise<FilterResult> {
  const resolvedRoot = await fs.realpath(options.rootDir);
  const rootIgnore = await loadIgnoreRules(resolvedRoot);
  if (options.userExcludePatterns && options.userExcludePatterns.length > 0) {
    rootIgnore.add([...options.userExcludePatterns]);
  }

  const included: InventoryFile[] = [];
  const skipped: SkippedFile[] = [];
  const lockfilePaths: string[] = [];
  let totalIncludedBytes = 0;

  async function walk(currentDir: string, relDir: string): Promise<void> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const relPosix = relDir ? `${relDir}/${entry.name}` : entry.name;
      const absPath = path.join(currentDir, entry.name);

      // Reject symlinks and path traversal (SPEC §6).
      if (entry.isSymbolicLink()) {
        skipped.push({ path: relPosix, reason: 'symlink_rejected' });
        continue;
      }

      const normalizedCheck = path.resolve(absPath);
      if (
        normalizedCheck !== resolvedRoot &&
        !normalizedCheck.startsWith(`${resolvedRoot}${path.sep}`)
      ) {
        skipped.push({ path: relPosix, reason: 'path_traversal_rejected' });
        continue;
      }

      if (entry.isDirectory()) {
        if (ALWAYS_EXCLUDED_DIRS.has(entry.name)) {
          skipped.push({ path: `${relPosix}/`, reason: 'excluded_directory' });
          continue;
        }
        if (rootIgnore.ignores(`${relPosix}/`)) {
          skipped.push({ path: `${relPosix}/`, reason: 'ignored_pattern' });
          continue;
        }
        await walk(absPath, relPosix);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (isSecretFileName(entry.name)) {
        skipped.push({ path: relPosix, reason: 'secret_file_excluded' });
        continue;
      }

      if (LOCKFILES.has(entry.name.toLowerCase())) {
        lockfilePaths.push(relPosix);
        skipped.push({ path: relPosix, reason: 'lockfile_metadata_only' });
        continue;
      }

      if (rootIgnore.ignores(relPosix)) {
        skipped.push({ path: relPosix, reason: 'ignored_pattern' });
        continue;
      }

      if (isMinifiedOrGenerated(relPosix)) {
        skipped.push({ path: relPosix, reason: 'minified_or_generated' });
        continue;
      }

      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) {
        skipped.push({ path: relPosix, reason: 'binary_extension' });
        continue;
      }

      const stat = await fs.lstat(absPath);
      if (stat.isSymbolicLink()) {
        skipped.push({ path: relPosix, reason: 'symlink_rejected' });
        continue;
      }

      if (stat.size > options.maxFileBytes) {
        skipped.push({ path: relPosix, reason: 'exceeds_max_file_bytes' });
        continue;
      }

      if (included.length >= options.maxFiles) {
        skipped.push({ path: relPosix, reason: 'exceeds_max_files' });
        continue;
      }

      if (totalIncludedBytes + stat.size > options.maxRepoBytes) {
        skipped.push({ path: relPosix, reason: 'exceeds_max_repo_bytes' });
        continue;
      }

      totalIncludedBytes += stat.size;
      included.push({
        relativePath: relPosix,
        absolutePath: absPath,
        bytes: stat.size,
      });
    }
  }

  await walk(resolvedRoot, '');

  return { included, skipped, lockfilePaths };
}
