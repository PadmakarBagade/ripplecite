import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeDirectory, chunkFile, redactSecrets } from './index.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-analyzer-test-'));
  tempDirs.push(dir);
  return dir;
}

describe('redactSecrets', () => {
  it('redacts tokens, connection strings, and private keys without leaking values', () => {
    const fakeGh = ['ghp_', '1234567890abcdef1234567890abcdef'].join('');
    const fakePg = 'postgres://admin:supersecretpass@db.example.com:5432/prod';
    const fakeKey = [
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEAtestkeymaterial',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');

    const input = [`const token = "${fakeGh}";`, `const db = "${fakePg}";`, fakeKey].join('\n');

    const res = redactSecrets(input);
    expect(res.content).not.toContain(fakeGh);
    expect(res.content).not.toContain('supersecretpass');
    expect(res.content).not.toContain('testkeymaterial');
    expect(res.content).toContain('[REDACTED_SECRET]');
    expect(res.content).toContain('[REDACTED_USER]:[REDACTED_PASSWORD]@');
    expect(res.content).toContain('[REDACTED_PRIVATE_KEY]');
    expect(res.redactions).toEqual([
      { line: 1, rule: 'github_token' },
      { line: 2, rule: 'connection_string_credentials' },
      { line: 3, rule: 'private_key_block' },
    ]);
  });
});

describe('chunkFile', () => {
  it('chunks by top-level TS symbols with exact start/end lines and splits oversized blocks', () => {
    const src = [
      "import { x } from './x';",
      '',
      'export function alpha() {',
      '  return 1;',
      '}',
      '',
      'export function beta() {',
      '  return 2;',
      '}',
    ].join('\n');

    const chunks = chunkFile('src/demo.ts', src);
    expect(chunks.map((c) => [c.symbolName, c.startLine, c.endLine])).toEqual([
      [null, 1, 2],
      ['alpha', 3, 6],
      ['beta', 7, 9],
    ]);

    const bigBody = Array.from({ length: 120 }, (_, i) => `  const v${i} = ${i};`).join('\n');
    const bigSrc = `export function huge() {\n${bigBody}\n}`;
    const bigChunks = chunkFile('src/huge.ts', bigSrc, { maxLinesPerChunk: 50, overlapLines: 10 });
    expect(bigChunks.length).toBeGreaterThan(2);
    expect(bigChunks[0]?.startLine).toBe(1);
    expect(bigChunks[0]?.endLine).toBe(50);
    expect(bigChunks[1]?.startLine).toBe(41);
  });
});

describe('analyzeDirectory filtering, redaction, and coverage', () => {
  it('excludes .gitignore, .rippleciteignore, node_modules, .env, lockfiles, and binaries', async () => {
    const root = await makeTempDir();
    await fs.writeFile(path.join(root, '.gitignore'), 'ignored-dir/\n*.log\n');
    await fs.writeFile(path.join(root, '.rippleciteignore'), 'custom-skip.ts\n');
    await fs.writeFile(path.join(root, '.env.local'), 'SECRET=12345678\n');
    await fs.writeFile(path.join(root, 'package-lock.json'), '{}');
    await fs.writeFile(path.join(root, 'debug.log'), 'noise');
    await fs.writeFile(path.join(root, 'custom-skip.ts'), 'export const x = 1;');
    await fs.writeFile(path.join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]));
    await fs.mkdir(path.join(root, 'node_modules/pkg'), { recursive: true });
    await fs.writeFile(path.join(root, 'node_modules/pkg/index.js'), 'module.exports = 1;');
    await fs.mkdir(path.join(root, 'ignored-dir'), { recursive: true });
    await fs.writeFile(path.join(root, 'ignored-dir/a.ts'), 'export const y = 2;');
    await fs.mkdir(path.join(root, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'src/app.ts'),
      'export function run() {\n  return "ok";\n}\n',
    );
    await fs.writeFile(path.join(root, 'src/helper.py'), 'def greet():\n    return "hi"\n');

    const result = await analyzeDirectory({
      rootDir: root,
      maxFiles: 100,
      maxFileBytes: 512_000,
      fileParseTimeoutMs: 5000,
    });

    expect(result.files.map((f) => f.path).sort()).toEqual([
      '.gitignore',
      '.rippleciteignore',
      'src/app.ts',
      'src/helper.py',
    ]);
    expect(result.coverage.filesBySupportLevel).toEqual({ deep: 1, structural: 1, basic: 2 });
    expect(result.lockfilePaths).toEqual(['package-lock.json']);

    const skippedReasons = Object.fromEntries(result.skippedFiles.map((s) => [s.path, s.reason]));
    expect(skippedReasons['.env.local']).toBe('secret_file_excluded');
    expect(skippedReasons['node_modules/']).toBe('excluded_directory');
    expect(skippedReasons['ignored-dir/']).toBe('ignored_pattern');
    expect(skippedReasons['custom-skip.ts']).toBe('ignored_pattern');
    expect(skippedReasons['debug.log']).toBe('ignored_pattern');
    expect(skippedReasons['logo.png']).toBe('binary_extension');
  });
});
