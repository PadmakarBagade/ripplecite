import { createHash } from 'node:crypto';
import type { ImpactGraphSnapshot } from './impact.js';

export type InsightSeverity = 'info' | 'low' | 'medium' | 'high';

export interface HeuristicFinding {
  rule: string;
  severity: InsightSeverity;
  path: string;
  startLine: number | null;
  endLine: number | null;
  message: string;
  rationale: string;
  heuristic: true;
}

export interface InsightsAnalysisResult {
  languages: Array<{ language: string; files: number; lines: number }>;
  frameworks: Array<{ name: string; evidenceFile: string }>;
  circularDependencies: string[][];
  mostDependedOn: Array<{ nodeKey: string; dependents: number }>;
  todoCount: number;
  duplicateBlockCount: number;
  healthFormula: string;
  healthScore: number;
  findings: HeuristicFinding[];
}

export interface InsightsInputFile {
  path: string;
  language: string;
  lines: number;
  content: string;
}

function detectFrameworks(
  files: readonly InsightsInputFile[],
): Array<{ name: string; evidenceFile: string }> {
  const found: Array<{ name: string; evidenceFile: string }> = [];
  const seen = new Set<string>();
  const add = (name: string, evidenceFile: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    found.push({ name, evidenceFile });
  };

  for (const f of files) {
    if (f.path.endsWith('prisma/schema.prisma') || f.path === 'schema.prisma') {
      add('Prisma', f.path);
    }
    if (f.path.endsWith('package.json')) {
      if (f.content.includes('"react"')) add('React', f.path);
      if (f.content.includes('"express"')) add('Express', f.path);
      if (f.content.includes('"next"')) add('Next.js', f.path);
      if (f.content.includes('"drizzle-orm"')) add('Drizzle ORM', f.path);
      if (f.content.includes('"vite"')) add('Vite', f.path);
    }
    if (f.path.endsWith('requirements.txt') || f.path.endsWith('pyproject.toml')) {
      if (/fastapi/i.test(f.content)) add('FastAPI', f.path);
      if (/flask/i.test(f.content)) add('Flask', f.path);
      if (/sqlalchemy/i.test(f.content)) add('SQLAlchemy', f.path);
    }
  }

  return found;
}

function findCircularDependencies(graph: ImpactGraphSnapshot): string[][] {
  const adj = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (e.kind !== 'imports' && e.kind !== 'calls') continue;
    const list = adj.get(e.sourceKey) ?? [];
    list.push(e.targetKey);
    adj.set(e.sourceKey, list);
  }

  const cycles: string[][] = [];
  const seenCycleSigs = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const onStack = new Set<string>();

  function dfs(node: string) {
    visited.add(node);
    stack.push(node);
    onStack.add(node);

    for (const next of adj.get(node) ?? []) {
      if (onStack.has(next)) {
        const idx = stack.indexOf(next);
        if (idx >= 0 && cycles.length < 20) {
          const cycle = [...stack.slice(idx), next];
          const sig = [...stack.slice(idx)].sort().join('|');
          if (!seenCycleSigs.has(sig)) {
            seenCycleSigs.add(sig);
            cycles.push(cycle);
          }
        }
      } else if (!visited.has(next)) {
        dfs(next);
      }
    }

    stack.pop();
    onStack.delete(node);
  }

  for (const node of adj.keys()) {
    if (!visited.has(node)) dfs(node);
  }

  return cycles;
}

/**
 * Pure heuristic Code Insights analyzer (SPEC.md §12).
 * Every finding is explicitly labeled heuristic: true with rationale explaining
 * why it may be wrong. Never calls any pattern a verified vulnerability.
 */
export function analyzeCodeInsights(
  files: readonly InsightsInputFile[],
  graph: ImpactGraphSnapshot,
): InsightsAnalysisResult {
  const langMap = new Map<string, { files: number; lines: number }>();
  const findings: HeuristicFinding[] = [];
  const blockHashes = new Map<string, Array<{ path: string; line: number }>>();
  let todoCount = 0;

  for (const f of files) {
    const entry = langMap.get(f.language) ?? { files: 0, lines: 0 };
    entry.files++;
    entry.lines += f.lines;
    langMap.set(f.language, entry);

    const lines = f.content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const lineNo = idx + 1;

      if (/\b(TODO|FIXME)\b/.test(line)) {
        todoCount++;
        if (findings.length < 200) {
          findings.push({
            rule: 'todo_fixme_comment',
            severity: 'info',
            path: f.path,
            startLine: lineNo,
            endLine: lineNo,
            message: line.trim().slice(0, 120),
            rationale:
              'Heuristic marker: TODO/FIXME comments may represent tracked backlog items rather than active defects.',
            heuristic: true,
          });
        }
      }

      if (
        /\beval\s*\(/.test(line) &&
        !f.path.endsWith('.test.ts') &&
        !f.path.endsWith('.spec.ts')
      ) {
        findings.push({
          rule: 'risky_eval_pattern',
          severity: 'medium',
          path: f.path,
          startLine: lineNo,
          endLine: lineNo,
          message: 'Heuristic: call to eval() detected.',
          rationale:
            'Dynamic eval may be intentional in tooling or tests; verify input origin before treating as a risk. Not a verified vulnerability.',
          heuristic: true,
        });
      }

      if (/(SELECT|INSERT|UPDATE|DELETE)\b.*\$\{/i.test(line)) {
        findings.push({
          rule: 'string_built_sql_pattern',
          severity: 'medium',
          path: f.path,
          startLine: lineNo,
          endLine: lineNo,
          message: 'Heuristic: string-interpolated SQL pattern detected.',
          rationale:
            'Tagged template libraries (such as Drizzle sql`` or Prisma) safely parameterize interpolations. Not a verified vulnerability.',
          heuristic: true,
        });
      }
    });

    // Normalized 6-line sliding window duplicate block detection
    if (lines.length >= 6) {
      for (let i = 0; i <= lines.length - 6; i++) {
        const block = lines
          .slice(i, i + 6)
          .map((l) => l.trim())
          .filter(Boolean)
          .join('\n');
        if (block.length < 80) continue;
        const hash = createHash('sha1').update(block).digest('hex').slice(0, 12);
        const list = blockHashes.get(hash) ?? [];
        if (list.length < 5) {
          list.push({ path: f.path, line: i + 1 });
          blockHashes.set(hash, list);
        }
      }
    }

    if (f.lines > 500) {
      findings.push({
        rule: 'large_file',
        severity: 'low',
        path: f.path,
        startLine: 1,
        endLine: f.lines,
        message: `File has ${f.lines} lines.`,
        rationale:
          'Large files may be legitimate generated schemas, fixtures, or cohesive modules rather than maintainability issues.',
        heuristic: true,
      });
    }
  }

  let duplicateBlockCount = 0;
  for (const occurrences of blockHashes.values()) {
    if (occurrences.length >= 2) {
      duplicateBlockCount++;
      if (duplicateBlockCount <= 10) {
        const first = occurrences[0]!;
        findings.push({
          rule: 'duplicate_block',
          severity: 'low',
          path: first.path,
          startLine: first.line,
          endLine: first.line + 5,
          message: `Heuristic: normalized 6-line block appears ${occurrences.length} times.`,
          rationale:
            'Repeated boilerplate or config blocks may be intentional and clearer than premature abstraction.',
          heuristic: true,
        });
      }
    }
  }

  const circularDependencies = findCircularDependencies(graph);
  for (const cycle of circularDependencies.slice(0, 10)) {
    findings.push({
      rule: 'circular_dependency',
      severity: 'medium',
      path: cycle[0] ?? 'unknown',
      startLine: null,
      endLine: null,
      message: `Heuristic cycle: ${cycle.join(' → ')}`,
      rationale:
        'Type-only imports or intentional mutual references can appear as cycles in static graphs.',
      heuristic: true,
    });
  }

  const incomingCounts = new Map<string, number>();
  for (const e of graph.edges) {
    incomingCounts.set(e.targetKey, (incomingCounts.get(e.targetKey) ?? 0) + 1);
  }
  const mostDependedOn = Array.from(incomingCounts.entries())
    .map(([nodeKey, dependents]) => ({ nodeKey, dependents }))
    .sort((a, b) => b.dependents - a.dependents)
    .slice(0, 10);

  const frameworks = detectFrameworks(files);
  const languages = Array.from(langMap.entries())
    .map(([language, s]) => ({ language, files: s.files, lines: s.lines }))
    .sort((a, b) => b.lines - a.lines);

  const mediumCount = findings.filter((f) => f.severity === 'medium').length;
  const lowCount = findings.filter((f) => f.severity === 'low').length;
  const healthScore = Math.max(0, Math.min(100, 100 - mediumCount * 8 - lowCount * 2));

  return {
    languages,
    frameworks,
    circularDependencies,
    mostDependedOn,
    todoCount,
    duplicateBlockCount,
    healthFormula:
      'health = clamp(0, 100, 100 - 8×mediumHeuristicFindings - 2×lowHeuristicFindings). Heuristic indicator only.',
    healthScore,
    findings,
  };
}
