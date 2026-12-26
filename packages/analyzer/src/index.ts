/**
 * Pure static analysis library version.
 * Bump whenever analyzer output (symbols, edges, keys, or chunking) changes.
 */
export const ANALYZER_VERSION = '0.1.0';

export type SupportLevel = 'deep' | 'structural' | 'basic';

export type EdgeConfidence = 'resolved' | 'human_confirmed' | 'heuristic' | 'ai_inferred';

export interface AnalyzeOptions {
  rootDir: string;
  maxFiles: number;
  maxFileBytes: number;
  fileParseTimeoutMs: number;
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
