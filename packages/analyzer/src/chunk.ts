import { getSupportLevel } from './language.js';

export interface CodeChunk {
  path: string;
  symbolName: string | null;
  startLine: number;
  endLine: number;
  text: string;
}

export interface ChunkOptions {
  maxLinesPerChunk?: number;
  overlapLines?: number;
}

const DEFAULT_MAX_LINES = 80;
const DEFAULT_OVERLAP_LINES = 10;

interface Boundary {
  line: number;
  name: string;
}

const TS_JS_BOUNDARY =
  /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\s+([A-Za-z0-9_$]+)|class\s+([A-Za-z0-9_$]+)|(?:const|let)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?\()/;
const PY_BOUNDARY = /^(?:async\s+)?(?:def|class)\s+([A-Za-z0-9_]+)/;

function detectTopLevelBoundaries(lines: readonly string[], filePath: string): Boundary[] {
  const level = getSupportLevel(filePath);
  if (level === 'basic') return [];

  const regex = level === 'structural' ? PY_BOUNDARY : TS_JS_BOUNDARY;
  const boundaries: Boundary[] = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const raw = lines[idx] ?? '';
    // Top-level declarations only (no leading indentation).
    if (raw.length === 0 || raw[0] === ' ' || raw[0] === '\t') continue;
    const match = raw.match(regex);
    if (!match) continue;
    const name = match[1] ?? match[2] ?? match[3];
    if (name) {
      boundaries.push({ line: idx + 1, name });
    }
  }

  return boundaries;
}

function splitWindow(
  filePath: string,
  lines: readonly string[],
  startLine: number,
  endLine: number,
  symbolName: string | null,
  maxLines: number,
  overlap: number,
): CodeChunk[] {
  const out: CodeChunk[] = [];
  let cursor = startLine;
  const step = Math.max(1, maxLines - overlap);

  while (cursor <= endLine) {
    const sliceEnd = Math.min(endLine, cursor + maxLines - 1);
    const body = lines.slice(cursor - 1, sliceEnd).join('\n');
    const header = symbolName ? `// ${filePath} (${symbolName})` : `// ${filePath}`;
    out.push({
      path: filePath,
      symbolName,
      startLine: cursor,
      endLine: sliceEnd,
      text: `${header}\n${body}`,
    });
    if (sliceEnd === endLine) break;
    cursor += step;
  }

  return out;
}

/**
 * Chunks a source file by top-level symbol boundaries when available,
 * splitting oversized blocks with overlap and falling back to line windows (SPEC §6).
 * Preserves exact 1-based startLine and endLine.
 */
export function chunkFile(
  filePath: string,
  content: string,
  options: ChunkOptions = {},
): CodeChunk[] {
  const maxLines = options.maxLinesPerChunk ?? DEFAULT_MAX_LINES;
  const overlap = options.overlapLines ?? DEFAULT_OVERLAP_LINES;
  const normalized = content.replace(/\r\n/g, '\n');
  if (normalized.length === 0) return [];

  const lines = normalized.split('\n');
  const totalLines = lines.length;
  const boundaries = detectTopLevelBoundaries(lines, filePath);

  if (boundaries.length === 0) {
    return splitWindow(filePath, lines, 1, totalLines, null, maxLines, overlap);
  }

  const chunks: CodeChunk[] = [];
  const firstBoundary = boundaries[0]!;
  if (firstBoundary.line > 1) {
    chunks.push(
      ...splitWindow(filePath, lines, 1, firstBoundary.line - 1, null, maxLines, overlap),
    );
  }

  for (let i = 0; i < boundaries.length; i += 1) {
    const curr = boundaries[i]!;
    const next = boundaries[i + 1];
    const endLine = next ? next.line - 1 : totalLines;
    chunks.push(...splitWindow(filePath, lines, curr.line, endLine, curr.name, maxLines, overlap));
  }

  return chunks;
}
