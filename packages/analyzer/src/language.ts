import path from 'node:path';

export type SupportLevel = 'deep' | 'structural' | 'basic';

const EXTENSION_LANGUAGE: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.py': 'python',
  '.json': 'json',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.css': 'css',
  '.scss': 'scss',
  '.html': 'html',
  '.sql': 'sql',
  '.sh': 'shell',
  '.toml': 'toml',
  '.prisma': 'prisma',
  '.go': 'go',
  '.rs': 'rust',
  '.java': 'java',
};

export function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return EXTENSION_LANGUAGE[ext] ?? 'text';
}

export function getSupportLevel(filePath: string): SupportLevel {
  const ext = path.extname(filePath).toLowerCase();
  if (['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
    return 'deep';
  }
  if (ext === '.py') {
    return 'structural';
  }
  return 'basic';
}
