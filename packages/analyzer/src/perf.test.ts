import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { analyzeDirectory } from './pipeline.js';
import { analyzeImpact, whatIfToChangedItem, type ImpactGraphSnapshot } from './impact.js';

describe('Phase 10 — Performance & scale checks (SPEC §18 #9, #10)', () => {
  it('indexes a 500-file TS repository well within 5 minutes', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rc-perf-500-'));
    try {
      await fs.writeFile(
        path.join(tmpDir, 'tsconfig.json'),
        JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext' } }),
      );
      const srcDir = path.join(tmpDir, 'src');
      await fs.mkdir(srcDir, { recursive: true });

      const writes: Promise<void>[] = [];
      for (let i = 0; i < 500; i++) {
        const importLine = i > 0 ? `import { fn${i - 1} } from './mod${i - 1}.js';\n` : '';
        const callLine = i > 0 ? `  return fn${i - 1}() + ${i};\n` : `  return ${i};\n`;
        writes.push(
          fs.writeFile(
            path.join(srcDir, `mod${i}.ts`),
            `${importLine}export function fn${i}(): number {\n${callLine}}\n`,
          ),
        );
      }
      await Promise.all(writes);

      const t0 = performance.now();
      const result = await analyzeDirectory({
        rootDir: tmpDir,
        maxFiles: 5000,
        maxFileBytes: 512_000,
        maxRepoBytes: 209_715_200,
      });
      const elapsedMs = performance.now() - t0;

      expect(result.files.length).toBe(501); // 500 TS files + tsconfig.json
      expect(elapsedMs).toBeLessThan(300_000); // SPEC §18 #10: < 5 minutes
      console.info(`[perf-500] 500 TS files indexed in ${elapsedMs.toFixed(1)} ms`);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }, 60_000);

  it('computes what-if impact on a 2,000-node graph within 10 seconds', () => {
    const nodes: ImpactGraphSnapshot['nodes'] = [];
    const edges: ImpactGraphSnapshot['edges'] = [];

    for (let i = 0; i < 2000; i++) {
      nodes.push({
        stableKey: `sym:src/f${i}.ts#fn${i}`,
        kind: 'symbol',
        label: `fn${i}`,
        layer: i % 2 === 0 ? 'service' : 'api',
        filePath: `src/f${i}.ts`,
        symbolName: `fn${i}`,
        signature: '(x: number)',
      });
      if (i > 0) {
        edges.push({
          sourceKey: `sym:src/f${i}.ts#fn${i}`,
          targetKey: `sym:src/f${Math.floor(i / 2)}.ts#fn${Math.floor(i / 2)}`,
          kind: 'calls',
          confidence: 'resolved',
          evidenceFilePath: `src/f${i}.ts`,
          startLine: 5,
          endLine: 5,
        });
      }
    }

    const graph: ImpactGraphSnapshot = { nodes, edges };
    const t0 = performance.now();
    const res = analyzeImpact({
      baseGraph: graph,
      changedItems: [whatIfToChangedItem(graph, 'sym:src/f0.ts#fn0', 'signature')],
      maxDepth: 4,
    });
    const elapsedMs = performance.now() - t0;

    expect(res.impactItems.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(10_000); // SPEC §18 #9: < 10 seconds
    console.info(
      `[perf-2000] 2000-node what-if computed ${res.impactItems.length} impacts in ${elapsedMs.toFixed(1)} ms`,
    );
  });
});
