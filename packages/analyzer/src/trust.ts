import { analyzeImpact, type ImpactGraphSnapshot } from './impact.js';

export const TRUST_SCORE_CAVEAT =
  'Files changed together are only a proxy for real impact. This is not a probability that a particular result is correct.';

export const MIN_BACKTEST_COMMITS = 20;
export const MAX_BACKTEST_COMMITS = 50;

export interface StoredEdgeDecision {
  id: string;
  sourceKey: string;
  targetKey: string;
  kind: string;
  decision: 'confirm' | 'reject';
  sourceHash: string;
  targetHash: string;
  note: string | null;
  stale: boolean;
}

export interface EvaluatedEdgeDecision extends StoredEdgeDecision {
  nextStale: boolean;
  shouldSuggest: boolean;
  countsAsStaticResolved: false;
}

/**
 * Re-applies human edge decisions when a snapshot is published (SPEC.md §7):
 * - If either symbol's content hash changed, mark decision stale (counts as unconfirmed).
 * - Rejected candidates are not suggested again while hashes match.
 * - Never counts user-confirmed links as statically resolved.
 */
export function evaluateEdgeDecisionsStaleness(
  decisions: readonly StoredEdgeDecision[],
  currentHashesByKey: ReadonlyMap<string, string>,
): EvaluatedEdgeDecision[] {
  return decisions.map((d) => {
    const curSourceHash = currentHashesByKey.get(d.sourceKey);
    const curTargetHash = currentHashesByKey.get(d.targetKey);
    const hashesMatch =
      curSourceHash !== undefined &&
      curTargetHash !== undefined &&
      curSourceHash === d.sourceHash &&
      curTargetHash === d.targetHash;

    const nextStale = !hashesMatch;
    const shouldSuggest = d.decision === 'reject' ? nextStale : nextStale;

    return {
      ...d,
      nextStale,
      shouldSuggest,
      countsAsStaticResolved: false,
    };
  });
}

export interface BacktestCommitSample {
  commitSha: string;
  committedAt: string;
  isMerge: boolean;
  changedFiles: string[];
  /** Graph built strictly from the commit's parent snapshot (never sees future). */
  parentGraph: ImpactGraphSnapshot;
}

export interface BacktestResult {
  status: 'completed' | 'not_enough_history';
  sampleSize: number;
  precision: number | null;
  recall: number | null;
  dateRange: { from: string | null; to: string | null };
  formula: string;
  caveat: string;
}

/**
 * On-demand Trust Score backtest (SPEC.md §9B):
 * - Takes up to 50 recent non-merge commits changing 2 to 12 supported source files.
 * - Analyzes each parent commit ONLY so prediction cannot see the future.
 * - Seeds from each changed file in turn and compares predicted files with the other changed files.
 * - Requires at least 20 usable commits; otherwise reports 'not_enough_history'.
 */
export function computeTrustScoreBacktest(
  commits: readonly BacktestCommitSample[],
  options?: { minCommits?: number; maxCommits?: number },
): BacktestResult {
  const minCommits = options?.minCommits ?? MIN_BACKTEST_COMMITS;
  const maxCommits = options?.maxCommits ?? MAX_BACKTEST_COMMITS;

  const usable = commits
    .filter((c) => !c.isMerge && c.changedFiles.length >= 2 && c.changedFiles.length <= 12)
    .slice(0, maxCommits);

  const formula =
    'For each usable commit (2–12 files, non-merge, parent graph only) and each seed file s: TP = |predicted ∩ (changed \\ {s})|, precision = ΣTP / Σ|predicted|, recall = ΣTP / Σ|changed \\ {s}|.';

  if (usable.length === 0) {
    return {
      status: 'not_enough_history',
      sampleSize: 0,
      precision: null,
      recall: null,
      dateRange: { from: null, to: null },
      formula,
      caveat: TRUST_SCORE_CAVEAT,
    };
  }

  const dates = usable.map((c) => c.committedAt).sort();
  const dateRange = {
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
  };

  if (usable.length < minCommits) {
    return {
      status: 'not_enough_history',
      sampleSize: usable.length,
      precision: null,
      recall: null,
      dateRange,
      formula,
      caveat: TRUST_SCORE_CAVEAT,
    };
  }

  let totalTp = 0;
  let totalPredicted = 0;
  let totalActual = 0;

  for (const commit of usable) {
    const changedSet = new Set(commit.changedFiles);
    const nodesByFile = new Map<string, string[]>();
    for (const n of commit.parentGraph.nodes) {
      if (!n.filePath) continue;
      const list = nodesByFile.get(n.filePath) ?? [];
      list.push(n.stableKey);
      nodesByFile.set(n.filePath, list);
    }

    for (const seedFile of changedSet) {
      const actualOthers = new Set(commit.changedFiles.filter((f) => f !== seedFile));
      totalActual += actualOthers.size;

      const seedNodes = nodesByFile.get(seedFile) ?? [];
      if (seedNodes.length === 0) continue;

      const result = analyzeImpact({
        baseGraph: commit.parentGraph,
        changedItems: seedNodes.map((key) => ({
          nodeKey: key,
          filePath: seedFile,
          symbolName: null,
          changeType: 'body_changed',
          evidence: { backtestSeed: true },
        })),
        maxDepth: 4,
      });

      const predictedFiles = new Set<string>();
      for (const item of result.impactItems) {
        if (item.targetFilePath && item.targetFilePath !== seedFile) {
          predictedFiles.add(item.targetFilePath);
        }
      }

      totalPredicted += predictedFiles.size;
      for (const pf of predictedFiles) {
        if (actualOthers.has(pf)) {
          totalTp++;
        }
      }
    }
  }

  const precision = totalPredicted > 0 ? Number((totalTp / totalPredicted).toFixed(4)) : 0;
  const recall = totalActual > 0 ? Number((totalTp / totalActual).toFixed(4)) : 0;

  return {
    status: 'completed',
    sampleSize: usable.length,
    precision,
    recall,
    dateRange,
    formula,
    caveat: TRUST_SCORE_CAVEAT,
  };
}

