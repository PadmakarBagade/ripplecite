import { describe, expect, it } from 'vitest';
import {
  analyzeImpact,
  isCosmeticOnlyChange,
  renderImpactReportMarkdown,
  whatIfToChangedItem,
  type ImpactGraphEdge,
  type ImpactGraphNode,
  type ImpactGraphSnapshot,
} from './impact.js';

function node(overrides: Partial<ImpactGraphNode> & { stableKey: string }): ImpactGraphNode {
  return {
    kind: 'symbol',
    label: overrides.symbolName ?? overrides.stableKey,
    layer: 'service',
    filePath: 'src/a.ts',
    ...overrides,
  };
}

function edge(
  overrides: Partial<ImpactGraphEdge> & { sourceKey: string; targetKey: string },
): ImpactGraphEdge {
  return {
    kind: 'calls',
    confidence: 'resolved',
    evidenceFilePath: 'src/caller.ts',
    startLine: 10,
    endLine: 10,
    ...overrides,
  };
}

function assertSafeWording(reasons: string[]) {
  for (const r of reasons) {
    expect(r.toLowerCase()).not.toContain('is broken');
    expect(r.toLowerCase()).not.toContain('is safe');
  }
}

describe('Phase 7 — Impact analysis engine (12 SPEC §17 scenarios)', () => {
  it('1. add a required parameter -> flags potential_behavioral with arg count mismatch', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({
          stableKey: 'sym:auth#authenticateUser',
          filePath: 'src/auth.ts',
          symbolName: 'authenticateUser',
          signature: '(email: string, password: string)',
        }),
        node({
          stableKey: 'sym:login#LoginController',
          filePath: 'src/login.ts',
          symbolName: 'LoginController',
          layer: 'api',
        }),
        node({
          stableKey: 'sym:other#UnrelatedHelper',
          filePath: 'src/other.ts',
          symbolName: 'UnrelatedHelper',
        }),
      ],
      edges: [
        edge({
          sourceKey: 'sym:login#LoginController',
          targetKey: 'sym:auth#authenticateUser',
          kind: 'calls',
          startLine: 42,
        }),
      ],
    };

    const headGraph: ImpactGraphSnapshot = {
      ...baseGraph,
      nodes: baseGraph.nodes.map((n) =>
        n.stableKey === 'sym:auth#authenticateUser'
          ? { ...n, signature: '(email: string, password: string, tenantId: string)' }
          : n,
      ),
    };

    const result = analyzeImpact({ baseGraph, headGraph });
    expect(result.changedItems).toHaveLength(1);
    expect(result.changedItems[0]?.changeType).toBe('signature_changed');
    expect(result.impactItems.map((i) => i.targetNodeKey)).toEqual(['sym:login#LoginController']);
    expect(result.impactItems[0]?.findingType).toBe('potential_behavioral');
    expect(result.impactItems[0]?.behavioralRule).toBe('signature_arg_count_mismatch');
    expect(result.impactItems[0]?.depth).toBe(1);
    assertSafeWording(result.impactItems.map((i) => i.reason));
  });

  it('2. change only a body -> confirmed_structural dependency', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({
          stableKey: 'sym:svc#computeTax',
          filePath: 'src/svc.ts',
          symbolName: 'computeTax',
          signature: '(amount: number)',
          bodyText: 'return amount * 0.1;',
        }),
        node({
          stableKey: 'sym:inv#buildInvoice',
          filePath: 'src/invoice.ts',
          symbolName: 'buildInvoice',
        }),
      ],
      edges: [
        edge({
          sourceKey: 'sym:inv#buildInvoice',
          targetKey: 'sym:svc#computeTax',
          kind: 'calls',
        }),
      ],
    };

    const headGraph: ImpactGraphSnapshot = {
      ...baseGraph,
      nodes: baseGraph.nodes.map((n) =>
        n.stableKey === 'sym:svc#computeTax' ? { ...n, bodyText: 'return amount * 0.15;' } : n,
      ),
    };

    const result = analyzeImpact({ baseGraph, headGraph });
    expect(result.changedItems[0]?.changeType).toBe('body_changed');
    expect(result.impactItems).toHaveLength(1);
    expect(result.impactItems[0]?.findingType).toBe('confirmed_structural');
    assertSafeWording(result.impactItems.map((i) => i.reason));
  });

  it('3. change only comments -> zero impacts', () => {
    expect(
      isCosmeticOnlyChange(
        '/* old */ export function f(x: number) { return x + 1; }',
        '// new comment\nexport function f(x: number) {\n  return x + 1;\n}',
      ),
    ).toBe(true);

    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({
          stableKey: 'sym:a#f',
          symbolName: 'f',
          signature: '(x: number)',
          bodyText: '// old comment\nreturn x + 1;',
        }),
        node({ stableKey: 'sym:b#caller', symbolName: 'caller' }),
      ],
      edges: [edge({ sourceKey: 'sym:b#caller', targetKey: 'sym:a#f' })],
    };
    const headGraph: ImpactGraphSnapshot = {
      ...baseGraph,
      nodes: baseGraph.nodes.map((n) =>
        n.stableKey === 'sym:a#f' ? { ...n, bodyText: '/* updated docs */\nreturn x + 1;   ' } : n,
      ),
    };

    const result = analyzeImpact({ baseGraph, headGraph });
    expect(result.changedItems[0]?.changeType).toBe('cosmetic_only');
    expect(result.summary.cosmeticOnly).toBe(1);
    expect(result.summary.changedSymbols).toBe(0);
    expect(result.impactItems).toHaveLength(0);
  });

  it('4. rename an export through a barrel file -> propagates across re_exports using base graph', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({
          stableKey: 'sym:core#formatDate',
          filePath: 'src/core.ts',
          symbolName: 'formatDate',
          bodyText: 'return d.toISOString();',
        }),
        node({
          stableKey: 'file:index.ts',
          kind: 'file',
          filePath: 'src/index.ts',
          label: 'index.ts',
        }),
        node({
          stableKey: 'sym:ui#Header',
          filePath: 'src/Header.tsx',
          symbolName: 'Header',
          layer: 'ui',
        }),
      ],
      edges: [
        edge({
          sourceKey: 'file:index.ts',
          targetKey: 'sym:core#formatDate',
          kind: 're_exports',
        }),
        edge({
          sourceKey: 'sym:ui#Header',
          targetKey: 'file:index.ts',
          kind: 'imports',
        }),
      ],
    };

    const headGraph: ImpactGraphSnapshot = {
      nodes: [
        node({
          stableKey: 'sym:core#formatIsoDate',
          filePath: 'src/core.ts',
          symbolName: 'formatIsoDate',
          bodyText: 'return d.toISOString();',
        }),
        node({
          stableKey: 'file:index.ts',
          kind: 'file',
          filePath: 'src/index.ts',
          label: 'index.ts',
        }),
        node({
          stableKey: 'sym:ui#Header',
          filePath: 'src/Header.tsx',
          symbolName: 'Header',
          layer: 'ui',
        }),
      ],
      edges: [],
    };

    const result = analyzeImpact({ baseGraph, headGraph });
    expect(result.changedItems[0]?.changeType).toBe('renamed');
    expect(result.impactItems.map((i) => i.targetNodeKey)).toEqual([
      'file:index.ts',
      'sym:ui#Header',
    ]);
    expect(result.impactItems[0]?.findingType).toBe('potential_behavioral');
    expect(result.impactItems[1]?.depth).toBe(2);
  });

  it('5. delete a used function -> potential_behavioral from base graph', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({ stableKey: 'sym:util#legacyHash', symbolName: 'legacyHash' }),
        node({ stableKey: 'sym:auth#signToken', symbolName: 'signToken' }),
      ],
      edges: [edge({ sourceKey: 'sym:auth#signToken', targetKey: 'sym:util#legacyHash' })],
    };
    const headGraph: ImpactGraphSnapshot = {
      nodes: [node({ stableKey: 'sym:auth#signToken', symbolName: 'signToken' })],
      edges: [],
    };

    const result = analyzeImpact({ baseGraph, headGraph });
    expect(result.changedItems[0]?.changeType).toBe('removed');
    expect(result.impactItems[0]?.targetNodeKey).toBe('sym:auth#signToken');
    expect(result.impactItems[0]?.findingType).toBe('potential_behavioral');
    expect(result.impactItems[0]?.behavioralRule).toBe(
      'removed_or_renamed_export_still_referenced',
    );
  });

  it('6. change a route path -> api_route_contract_mismatch on frontend caller', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({
          stableKey: 'route:GET:/api/users',
          kind: 'route',
          layer: 'api',
          filePath: 'src/routes/users.ts',
          signature: 'GET /api/users',
        }),
        node({
          stableKey: 'sym:web#fetchUsers',
          layer: 'ui',
          filePath: 'src/web/api.ts',
          symbolName: 'fetchUsers',
        }),
      ],
      edges: [
        edge({
          sourceKey: 'sym:web#fetchUsers',
          targetKey: 'route:GET:/api/users',
          kind: 'calls_api',
        }),
      ],
    };
    const headGraph: ImpactGraphSnapshot = {
      ...baseGraph,
      nodes: baseGraph.nodes.map((n) =>
        n.stableKey === 'route:GET:/api/users' ? { ...n, signature: 'GET /api/v2/users' } : n,
      ),
    };

    const result = analyzeImpact({ baseGraph, headGraph });
    expect(result.changedItems[0]?.changeType).toBe('contract_changed');
    expect(result.impactItems[0]?.findingType).toBe('potential_behavioral');
    expect(result.impactItems[0]?.behavioralRule).toBe('api_route_contract_mismatch');
    expect(result.summary.affectedRoutes).toBe(0);
    expect(result.summary.affectedComponents).toBe(1);
  });

  it('7. remove a data field -> data_field_contract_mismatch', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({
          stableKey: 'model:User',
          kind: 'data_model',
          layer: 'data',
          filePath: 'prisma/schema.prisma',
          signature: 'id, email, legacyRole',
        }),
        node({
          stableKey: 'sym:svc#getUserRole',
          layer: 'service',
          filePath: 'src/userService.ts',
          symbolName: 'getUserRole',
        }),
      ],
      edges: [
        edge({
          sourceKey: 'sym:svc#getUserRole',
          targetKey: 'model:User',
          kind: 'reads_model',
        }),
      ],
    };
    const headGraph: ImpactGraphSnapshot = {
      ...baseGraph,
      nodes: baseGraph.nodes.map((n) =>
        n.stableKey === 'model:User' ? { ...n, signature: 'id, email' } : n,
      ),
    };

    const result = analyzeImpact({ baseGraph, headGraph });
    expect(result.impactItems[0]?.findingType).toBe('potential_behavioral');
    expect(result.impactItems[0]?.behavioralRule).toBe('data_field_contract_mismatch');
  });

  it('8. change an unused export -> zero impacted dependents', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({ stableKey: 'sym:a#unused', symbolName: 'unused', bodyText: 'return 1;' }),
        node({ stableKey: 'sym:a#used', symbolName: 'used', bodyText: 'return 2;' }),
        node({ stableKey: 'sym:b#consumer', symbolName: 'consumer' }),
      ],
      edges: [edge({ sourceKey: 'sym:b#consumer', targetKey: 'sym:a#used' })],
    };
    const headGraph: ImpactGraphSnapshot = {
      ...baseGraph,
      nodes: baseGraph.nodes.map((n) =>
        n.stableKey === 'sym:a#unused' ? { ...n, bodyText: 'return 99;' } : n,
      ),
    };

    const result = analyzeImpact({ baseGraph, headGraph });
    expect(result.summary.changedSymbols).toBe(1);
    expect(result.impactItems).toHaveLength(0);
  });

  it('9. circular dependency -> terminates cleanly without infinite loop', () => {
    const graph: ImpactGraphSnapshot = {
      nodes: [
        node({ stableKey: 'sym:a#fnA', symbolName: 'fnA' }),
        node({ stableKey: 'sym:b#fnB', symbolName: 'fnB' }),
        node({ stableKey: 'sym:c#fnC', symbolName: 'fnC' }),
      ],
      edges: [
        edge({ sourceKey: 'sym:b#fnB', targetKey: 'sym:a#fnA' }),
        edge({ sourceKey: 'sym:c#fnC', targetKey: 'sym:b#fnB' }),
        edge({ sourceKey: 'sym:a#fnA', targetKey: 'sym:c#fnC' }),
      ],
    };

    const result = analyzeImpact({
      baseGraph: graph,
      changedItems: [whatIfToChangedItem(graph, 'sym:a#fnA', 'body')],
    });
    expect(result.impactItems.map((i) => i.targetNodeKey)).toEqual(['sym:b#fnB', 'sym:c#fnC']);
    expect(result.impactItems.find((i) => i.targetNodeKey === 'sym:a#fnA')).toBeUndefined();
  });

  it('10. dynamic import (heuristic edge) -> classified as inferred impact', () => {
    const graph: ImpactGraphSnapshot = {
      nodes: [
        node({ stableKey: 'sym:plugin#run', symbolName: 'run' }),
        node({ stableKey: 'sym:loader#loadPlugin', symbolName: 'loadPlugin' }),
      ],
      edges: [
        edge({
          sourceKey: 'sym:loader#loadPlugin',
          targetKey: 'sym:plugin#run',
          kind: 'imports',
          confidence: 'heuristic',
        }),
      ],
    };

    const result = analyzeImpact({
      baseGraph: graph,
      changedItems: [whatIfToChangedItem(graph, 'sym:plugin#run', 'body')],
    });
    expect(result.impactItems[0]?.findingType).toBe('inferred');
    expect(result.impactItems[0]?.confidence).toBe('heuristic');
    expect(result.summary.unconfirmed).toBe(1);
  });

  it('11. unresolvable call / AI-inferred & user-confirmed edges remain distinct', () => {
    const graph: ImpactGraphSnapshot = {
      nodes: [
        node({ stableKey: 'sym:core#dispatch', symbolName: 'dispatch' }),
        node({ stableKey: 'sym:h#humanLink', symbolName: 'humanLink' }),
        node({ stableKey: 'sym:ai#inferredLink', symbolName: 'inferredLink' }),
      ],
      edges: [
        edge({
          sourceKey: 'sym:h#humanLink',
          targetKey: 'sym:core#dispatch',
          confidence: 'human_confirmed',
        }),
        edge({
          sourceKey: 'sym:ai#inferredLink',
          targetKey: 'sym:core#dispatch',
          confidence: 'ai_inferred',
        }),
      ],
    };

    const result = analyzeImpact({
      baseGraph: graph,
      changedItems: [whatIfToChangedItem(graph, 'sym:core#dispatch', 'body')],
      unresolvedItems: ['Dynamic call at src/runner.ts:18'],
      ciFailures: [
        {
          checkName: 'vitest',
          testFilePath: 'src/core.test.ts',
          message: 'Assertion failed',
        },
      ],
    });

    expect(result.impactItems.find((i) => i.targetNodeKey === 'sym:h#humanLink')?.findingType).toBe(
      'user_confirmed',
    );
    expect(
      result.impactItems.find((i) => i.targetNodeKey === 'sym:ai#inferredLink')?.findingType,
    ).toBe('inferred');
    expect(result.impactItems.find((i) => i.findingType === 'verified_failing_test')).toBeTruthy();
    expect(result.limits.unresolvedItems).toEqual(['Dynamic call at src/runner.ts:18']);
    expect(result.limits.ciStatus).toBe('verified');
    expect(result.priority).toBe('high');

    const md = renderImpactReportMarkdown({
      title: 'Impact Report',
      priority: result.priority,
      summary: result.summary,
      limits: result.limits,
      changedItems: result.changedItems,
      impactItems: result.impactItems,
    });
    expect(md).toContain('verified_failing_test');
    expect(md).toContain('does not prove the change caused it');
  });

  it('12. force push / rewritten history -> before/after graph diff reports added & removed edges', () => {
    const baseGraph: ImpactGraphSnapshot = {
      nodes: [
        node({ stableKey: 'sym:a#old', symbolName: 'old' }),
        node({ stableKey: 'sym:b#entry', symbolName: 'entry' }),
      ],
      edges: [edge({ sourceKey: 'sym:b#entry', targetKey: 'sym:a#old' })],
    };
    const headGraph: ImpactGraphSnapshot = {
      nodes: [
        node({ stableKey: 'sym:a#newFn', symbolName: 'newFn' }),
        node({ stableKey: 'sym:b#entry', symbolName: 'entry' }),
      ],
      edges: [edge({ sourceKey: 'sym:b#entry', targetKey: 'sym:a#newFn' })],
    };

    const result = analyzeImpact({ baseGraph, headGraph, maxDepth: 4 });
    expect(result.removedEdges).toHaveLength(1);
    expect(result.removedEdges[0]?.targetKey).toBe('sym:a#old');
    expect(result.addedEdges).toHaveLength(1);
    expect(result.addedEdges[0]?.targetKey).toBe('sym:a#newFn');
    expect(result.impactItems[0]?.targetNodeKey).toBe('sym:b#entry');
    expect(result.impactItems[0]?.findingType).toBe('potential_behavioral');
  });
});
