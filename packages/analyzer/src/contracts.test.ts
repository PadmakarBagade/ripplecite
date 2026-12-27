import { describe, expect, it } from 'vitest';
import { findProtectedWarnings, reconcileContract, renderContractMarkdown } from './contracts.js';
import type { ImpactGraphSnapshot } from './impact.js';

describe('Phase 7A — Change Contract reconciliation & precedence (SPEC §9A, §17)', () => {
  it('detects protected item warning before freezing', () => {
    const warnings = findProtectedWarnings(
      ['sym:billing#charge', 'sym:auth#login'],
      ['sym:auth#login', 'sym:web#Checkout'],
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('sym:auth#login');
  });

  it('assigns all five primary statuses and respects precedence', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        {
          stableKey: 'sym:prot#invariant',
          kind: 'symbol',
          label: 'invariant',
          layer: 'service',
          filePath: 'src/prot.ts',
          signature: '()',
          bodyText: 'return 1;',
        },
        {
          stableKey: 'sym:plan#missing',
          kind: 'symbol',
          label: 'missing',
          layer: 'service',
          filePath: 'src/plan.ts',
          signature: '()',
          bodyText: 'return 2;',
        },
        {
          stableKey: 'sym:plan#done',
          kind: 'symbol',
          label: 'done',
          layer: 'service',
          filePath: 'src/plan.ts',
          signature: '()',
          bodyText: 'return 3;',
        },
        {
          stableKey: 'sym:pred#missed',
          kind: 'symbol',
          label: 'missed',
          layer: 'ui',
          filePath: 'src/ui.tsx',
          signature: '()',
          bodyText: 'return 4;',
        },
        {
          stableKey: 'sym:extra#surprise',
          kind: 'symbol',
          label: 'surprise',
          layer: 'service',
          filePath: 'src/extra.ts',
          signature: '()',
          bodyText: 'return 5;',
        },
      ],
      edges: [],
    };

    const headGraph: ImpactGraphSnapshot = {
      nodes: baseGraph.nodes.map((n) => {
        if (n.stableKey === 'sym:prot#invariant') return { ...n, bodyText: 'return 999;' };
        if (n.stableKey === 'sym:plan#done') return { ...n, bodyText: 'return 30;' };
        if (n.stableKey === 'sym:extra#surprise') return { ...n, bodyText: 'return 50;' };
        return n;
      }),
      edges: [],
    };

    const out = reconcileContract({
      baseGraph,
      headGraph,
      plannedItems: [
        { role: 'planned', nodeKey: 'sym:plan#missing', changeType: 'body' },
        { role: 'planned', nodeKey: 'sym:plan#done', changeType: 'body' },
        // Protected item also listed as planned to verify precedence: protected_item_touched wins over handled
        { role: 'planned', nodeKey: 'sym:prot#invariant', changeType: 'body' },
      ],
      protectedItems: [{ role: 'protected', nodeKey: 'sym:prot#invariant' }],
      predictedItems: [{ role: 'predicted', nodeKey: 'sym:pred#missed' }],
    });

    const byKey = new Map(out.results.map((r) => [r.nodeKey, r]));
    expect(byKey.get('sym:prot#invariant')?.status).toBe('protected_item_touched');
    expect(byKey.get('sym:prot#invariant')?.notes.join(' ')).toContain('handled');
    expect(byKey.get('sym:plan#missing')?.status).toBe('planned_not_found');
    expect(byKey.get('sym:extra#surprise')?.status).toBe('unplanned_change');
    expect(byKey.get('sym:pred#missed')?.status).toBe('possibly_missed');
    expect(byKey.get('sym:plan#done')?.status).toBe('handled');

    const md = renderContractMarkdown({
      title: 'Add MFA',
      version: 1,
      status: 'frozen',
      goal: 'Protect billing flow',
      items: [{ role: 'protected', nodeKey: 'sym:prot#invariant' }],
      results: out.results.map((r) =>
        r.nodeKey === 'sym:pred#missed' ? { ...r, reviewNote: 'Checked manually, unaffected' } : r,
      ),
      protectedWarnings: out.protectedWarnings,
      blindSpots: out.blindSpots,
    });
    expect(md).toContain('protected_item_touched');
    expect(md).toContain('Reviewed, no change needed');
    expect(md).toContain('does not prove a change is safe or passed');
  });

  it('warns when only a dependency of a protected item changed', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        {
          stableKey: 'sym:db#query',
          kind: 'symbol',
          label: 'query',
          layer: 'data',
          filePath: 'src/db.ts',
          bodyText: 'return [];',
        },
        {
          stableKey: 'sym:billing#invoice',
          kind: 'symbol',
          label: 'invoice',
          layer: 'service',
          filePath: 'src/billing.ts',
          bodyText: 'return query();',
        },
      ],
      edges: [
        {
          sourceKey: 'sym:billing#invoice',
          targetKey: 'sym:db#query',
          kind: 'calls',
          confidence: 'resolved',
          evidenceFilePath: 'src/billing.ts',
          startLine: 5,
          endLine: 5,
        },
      ],
    };

    const headGraph: ImpactGraphSnapshot = {
      ...baseGraph,
      nodes: baseGraph.nodes.map((n) =>
        n.stableKey === 'sym:db#query' ? { ...n, bodyText: 'return [1];' } : n,
      ),
    };

    const out = reconcileContract({
      baseGraph,
      headGraph,
      plannedItems: [{ role: 'planned', nodeKey: 'sym:db#query', changeType: 'body' }],
      protectedItems: [{ role: 'protected', nodeKey: 'sym:billing#invoice' }],
      predictedItems: [],
    });

    expect(out.protectedWarnings).toHaveLength(1);
    expect(out.protectedWarnings[0]).toContain('Protected item may be affected');
  });
});
