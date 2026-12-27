import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { chunkFile, type CodeChunk } from './chunk.js';
import { collectAndFilterFiles, isProbablyBinaryBuffer, type SkippedFile } from './filter.js';
import { detectLanguage, getSupportLevel, type SupportLevel } from './language.js';
import { redactSecrets } from './redact.js';

export const ANALYZER_VERSION = '0.1.0';

export type EdgeConfidence = 'resolved' | 'human_confirmed' | 'heuristic' | 'ai_inferred';

export interface AnalyzeOptions {
  rootDir: string;
  maxFiles: number;
  maxFileBytes: number;
  maxRepoBytes?: number | undefined;
  fileParseTimeoutMs: number;
  userExcludePatterns?: readonly string[] | undefined;
  forcePushFallback?: boolean | undefined;
  onStage?:
    ((stage: 'inventory' | 'filter' | 'secret_scan' | 'chunk') => void | Promise<void>) | undefined;
}

export interface Diagnostic {
  code: string;
  message: string;
  path?: string;
}

export interface LanguageAnalysisResult {
  diagnostics: Diagnostic[];
}

export interface LanguageAnalyzer {
  readonly id: string;
  readonly supportLevel: SupportLevel;
  supports(filePath: string): boolean;
  analyze(files: readonly string[], options: AnalyzeOptions): Promise<LanguageAnalysisResult>;
}

export interface AnalyzedFile {
  path: string;
  language: string;
  supportLevel: SupportLevel;
  lines: number;
  bytes: number;
  contentHash: string;
  redactedContent: string;
  chunks: CodeChunk[];
}

export interface RedactionRecord {
  path: string;
  line: number;
  rule: string;
}

export interface DirectoryAnalysisOutput {
  analyzerVersion: string;
  files: AnalyzedFile[];
  skippedFiles: SkippedFile[];
  lockfilePaths: string[];
  redactions: RedactionRecord[];
  diagnostics: Diagnostic[];
  coverage: {
    analyzerVersion: string;
    filesBySupportLevel: { deep: number; structural: number; basic: number };
    parsedCount: number;
    failedCount: number;
    skippedFiles: SkippedFile[];
    redactions: RedactionRecord[];
    resolvedImports: number;
    unresolvedImports: number;
    resolvedCalls: number;
    unresolvedCalls: number;
    dynamicConstructs: number;
    userConfirmedLinks: number;
    forcePushFallback: boolean;
    semanticSearchStatus: 'ready' | 'pending' | 'disabled';
  };
}

export async function analyzeDirectory(options: AnalyzeOptions): Promise<DirectoryAnalysisOutput> {
  await options.onStage?.('inventory');
  await options.onStage?.('filter');

  const filterResult = await collectAndFilterFiles({
    rootDir: options.rootDir,
    maxFiles: options.maxFiles,
    maxFileBytes: options.maxFileBytes,
    maxRepoBytes: options.maxRepoBytes ?? 209_715_200,
    userExcludePatterns: options.userExcludePatterns,
  });

  await options.onStage?.('secret_scan');

  const files: AnalyzedFile[] = [];
  const skippedFiles: SkippedFile[] = [...filterResult.skipped];
  const redactions: RedactionRecord[] = [];
  const diagnostics: Diagnostic[] = [];
  const supportCounts = { deep: 0, structural: 0, basic: 0 };
  let failedCount = 0;

  for (const item of filterResult.included) {
    try {
      const buf = await fs.readFile(item.absolutePath);
      if (isProbablyBinaryBuffer(buf)) {
        skippedFiles.push({ path: item.relativePath, reason: 'binary_content' });
        continue;
      }

      const rawText = buf.toString('utf8');
      const redacted = redactSecrets(rawText);
      for (const hit of redacted.redactions) {
        redactions.push({ path: item.relativePath, line: hit.line, rule: hit.rule });
      }

      const normalized = redacted.content.replace(/\r\n/g, '\n');
      const lines = normalized.length === 0 ? 0 : normalized.split('\n').length;
      const contentHash = createHash('sha256').update(normalized, 'utf8').digest('hex');
      const language = detectLanguage(item.relativePath);
      const supportLevel = getSupportLevel(item.relativePath);
      supportCounts[supportLevel] += 1;

      files.push({
        path: item.relativePath,
        language,
        supportLevel,
        lines,
        bytes: Buffer.byteLength(normalized, 'utf8'),
        contentHash,
        redactedContent: normalized,
        chunks: [],
      });
    } catch (err) {
      failedCount += 1;
      diagnostics.push({
        code: 'FILE_READ_FAILED',
        message: err instanceof Error ? err.message : 'Could not read file',
        path: item.relativePath,
      });
    }
  }

  await options.onStage?.('chunk');
  for (const file of files) {
    file.chunks = chunkFile(file.path, file.redactedContent);
  }

  return {
    analyzerVersion: ANALYZER_VERSION,
    files,
    skippedFiles,
    lockfilePaths: filterResult.lockfilePaths,
    redactions,
    diagnostics,
    coverage: {
      analyzerVersion: ANALYZER_VERSION,
      filesBySupportLevel: supportCounts,
      parsedCount: files.length,
      failedCount,
      skippedFiles,
      redactions,
      resolvedImports: 0,
      unresolvedImports: 0,
      resolvedCalls: 0,
      unresolvedCalls: 0,
      dynamicConstructs: 0,
      userConfirmedLinks: 0,
      forcePushFallback: Boolean(options.forcePushFallback),
      semanticSearchStatus: 'disabled',
    },
  };
}
