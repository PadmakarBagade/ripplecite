import { describe, expect, it } from 'vitest';
import {
  computeTrustScoreBacktest,
  evaluateEdgeDecisionsStaleness,
  TRUST_SCORE_CAVEAT,
  type BacktestCommitSample,
} from './trust.js';

describe('Phase 7B — Human-confirmed links & Trust Score backtest (SPEC §7, §9B, §17)', () => {
  it('persists matching decisions, hides matching rejections, marks stale when hash changes, never counts as static resolved', () => {
    const hashes = new Map<string, string>([
      ['a', 'hash-a-1'],
      ['b', 'hash-b-1'],
      ['c', 'hash-c-NEW'],
    ]);

    const evaluated = evaluateEdgeDecisionsStaleness(
      [
        {
          id: 'd1',
          sourceKey: 'a',
          targetKey: 'b',
          kind: 'calls',
          decision: 'confirm',
          sourceHash: 'hash-a-1',
          targetHash: 'hash-b-1',
          note: 'Verified in runtime trace',
          stale: false,
        },
        {
          id: 'd2',
          sourceKey: 'a',
          targetKey: 'b',
          kind: 'imports',
          decision: 'reject',
          sourceHash: 'hash-a-1',
          targetHash: 'hash-b-1',
          note: null,
          stale: false,
        },
        {
          id: 'd3',
          sourceKey: 'a',
          targetKey: 'c',
          kind: 'calls',
          decision: 'confirm',
          sourceHash: 'hash-a-1',
          targetHash: 'hash-c-OLD',
          note: null,
          stale: false,
        },
      ],
      hashes,
    );

    const byId = new Map(evaluated.map((e) => [e.id, e]));
    expect(byId.get('d1')?.nextStale).toBe(false);
    expect(byId.get('d1')?.countsAsStaticResolved).toBe(false);

    // Rejection with matching hashes is NOT suggested again
    expect(byId.get('d2')?.nextStale).toBe(false);
    expect(byId.get('d2')?.shouldSuggest).toBe(false);

    // Changed target hash marks confirmed link stale
    expect(byId.get('d3')?.nextStale).toBe(true);
    expect(byId.get('d3')?.shouldSuggest).toBe(true);
  });

  it('returns not_enough_history when fewer than 20 usable commits exist', () => {
    const commits: BacktestCommitSample[] = Array.from({ length: 5 }, (_, i) => ({
      commitSha: `sha-${i}`,
      committedAt: `2026-11-0${i + 1}T00:00:00.000Z`,
      isMerge: false,
      changedFiles: ['src/a.ts', 'src/b.ts'],
      parentGraph: { nodes: [], edges: [] },
    }));

    const result = computeTrustScoreBacktest(commits);
    expect(result.status).toBe('not_enough_history');
    expect(result.sampleSize).toBe(5);
    expect(result.precision).toBeNull();
    expect(result.recall).toBeNull();
    expect(result.caveat).toBe(TRUST_SCORE_CAVEAT);
  });

  it('computes exact hand-verified precision and recall using parent graphs only', () => {
    const commits: BacktestCommitSample[] = Array.from({ length: 20 }, (_, i) => ({
      commitSha: `sha-${i}`,
      committedAt: `2026-11-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
      isMerge: false,
      changedFiles: ['src/a.ts', 'src/b.ts'],
      parentGraph: {
        nodes: [
          {
            stableKey: 'file:a',
            kind: 'file',
            label: 'a.ts',
            layer: 'service',
            filePath: 'src/a.ts',
          },
          {
            stableKey: 'file:b',
            kind: 'file',
            label: 'b.ts',
            layer: 'api',
            filePath: 'src/b.ts',
          },
        ],
        edges: [
          {
            sourceKey: 'file:b',
            targetKey: 'file:a',
            kind: 'imports',
            confidence: 'resolved',
            evidenceFilePath: 'src/b.ts',
            startLine: 1,
            endLine: 1,
          },
        ],
      },
    }));

    // Per commit:
    //   seed a.ts -> predicts {b.ts}, actual {b.ts} => TP=1, pred=1, actual=1
    //   seed b.ts -> predicts {}, actual {a.ts}     => TP=0, pred=0, actual=1
    // Totals across 20 commits: TP=20, pred=20, actual=40
    // precision = 1.0, recall = 0.5
    const result = computeTrustScoreBacktest(commits);
    expect(result.status).toBe('completed');
    expect(result.sampleSize).toBe(20);
    expect(result.precision).toBe(1);
    expect(result.recall).toBe(0.5);
    expect(result.dateRange.from).toBe('2026-11-01T00:00:00.000Z');
    expect(result.dateRange.to).toBe('2026-11-20T00:00:00.000Z');
    expect(result.caveat).toBe(TRUST_SCORE_CAVEAT);
  });
});

