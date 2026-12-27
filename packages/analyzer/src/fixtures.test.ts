import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzeDirectory } from './index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Phase 5 ground-truth relationship fixtures', () => {
  it('matches Express + React + Prisma ground truth (100% imports, calls, routes, models, config, tests)', async () => {
    const fixtureDir = path.resolve(__dirname, '../fixtures/express-react-prisma');
    const expected = JSON.parse(
      await fs.readFile(path.join(fixtureDir, 'expected.json'), 'utf8'),
    ) as {
      expectedFileImports: Array<[string, string]>;
      expectedReExports: Array<[string, string]>;
      expectedCalls: Array<[string, string]>;
      expectedRenders: Array<[string, string]>;
      expectedInheritance: Array<[string, string, 'extends' | 'implements']>;
      expectedRoutes: string[];
      expectedRouteRequests: Array<[string, string]>;
      expectedModels: string[];
      expectedModelRelations: Array<[string, string]>;
      expectedConfigKeys: string[];
      expectedTests: Array<[string, string]>;
    };

    const result = await analyzeDirectory({
      rootDir: fixtureDir,
      maxFiles: 200,
      maxFileBytes: 512_000,
      fileParseTimeoutMs: 5000,
    });

    const fileKey = (p: string) => `file:${p}:${p}`;

    // 100% of expected file import edges (and no false file->file imports)
    const actualFileImports = result.edges
      .filter((e) => e.kind === 'imports')
      .map((e) => `${e.sourceKey}->${e.targetKey}`);
    for (const [src, dst] of expected.expectedFileImports) {
      expect(actualFileImports, `missing import ${src} -> ${dst}`).toContain(
        `${fileKey(src)}->${fileKey(dst)}`,
      );
    }
    const expectedImportSet = new Set(
      expected.expectedFileImports.map(([s, d]) => `${fileKey(s)}->${fileKey(d)}`),
    );
    const unexpectedImports = actualFileImports.filter((edge) => !expectedImportSet.has(edge));
    expect(unexpectedImports).toEqual([]);

    // Re-exports (barrel file)
    for (const [src, dst] of expected.expectedReExports) {
      expect(
        result.edges.some(
          (e) =>
            e.kind === 're_exports' && e.sourceKey === fileKey(src) && e.targetKey === fileKey(dst),
        ),
        `missing re_export ${src} -> ${dst}`,
      ).toBe(true);
    }

    // Calls
    for (const [src, callee] of expected.expectedCalls) {
      expect(
        result.edges.some(
          (e) =>
            e.kind === 'calls' &&
            e.sourceKey === fileKey(src) &&
            e.targetKey.endsWith(`:${callee}`),
        ),
        `missing call ${src} -> ${callee}`,
      ).toBe(true);
    }

    // JSX renders
    for (const [src, comp] of expected.expectedRenders) {
      expect(
        result.edges.some(
          (e) =>
            e.kind === 'renders' &&
            e.sourceKey === fileKey(src) &&
            e.targetKey.endsWith(`:${comp}`),
        ),
        `missing render ${src} -> ${comp}`,
      ).toBe(true);
    }

    // Class inheritance / implements
    for (const [sub, sup, kind] of expected.expectedInheritance) {
      expect(
        result.edges.some(
          (e) =>
            e.kind === kind && e.sourceKey.endsWith(`:${sub}`) && e.targetKey.endsWith(`:${sup}`),
        ),
        `missing ${kind} ${sub} -> ${sup}`,
      ).toBe(true);
    }

    // Express mounted routes & frontend fetch matching
    const routeLabels = result.nodes.filter((n) => n.kind === 'route').map((n) => n.label);
    for (const r of expected.expectedRoutes) {
      expect(routeLabels).toContain(r);
    }
    for (const [src, routeLabel] of expected.expectedRouteRequests) {
      expect(
        result.edges.some(
          (e) =>
            e.kind === 'requests_route' &&
            e.sourceKey === fileKey(src) &&
            e.targetKey === `route:__routes__:${routeLabel}`,
        ),
        `missing requests_route ${src} -> ${routeLabel}`,
      ).toBe(true);
    }

    // Prisma models & relations
    const modelLabels = result.nodes.filter((n) => n.kind === 'data_model').map((n) => n.label);
    for (const m of expected.expectedModels) {
      expect(modelLabels).toContain(m);
    }
    for (const [from, to] of expected.expectedModelRelations) {
      expect(
        result.edges.some(
          (e) =>
            e.kind === 'relates_model' &&
            e.sourceKey.endsWith(`:${from}`) &&
            e.targetKey.endsWith(`:${to}`),
        ),
        `missing relates_model ${from} -> ${to}`,
      ).toBe(true);
    }

    // Config keys
    const configLabels = result.nodes.filter((n) => n.kind === 'config_key').map((n) => n.label);
    for (const k of expected.expectedConfigKeys) {
      expect(configLabels).toContain(k);
    }

    // Test file edges
    for (const [src, dst] of expected.expectedTests) {
      expect(
        result.edges.some(
          (e) => e.kind === 'tests' && e.sourceKey === fileKey(src) && e.targetKey === fileKey(dst),
        ),
        `missing tests edge ${src} -> ${dst}`,
      ).toBe(true);
    }
  });

  it('matches FastAPI ground truth (imports, symbols, routes, config keys, heuristic calls)', async () => {
    const fixtureDir = path.resolve(__dirname, '../fixtures/fastapi-app');
    const expected = JSON.parse(
      await fs.readFile(path.join(fixtureDir, 'expected.json'), 'utf8'),
    ) as {
      expectedFileImports: Array<[string, string]>;
      expectedSymbols: string[];
      expectedRoutes: string[];
      expectedConfigKeys: string[];
      expectedCalls: Array<[string, string]>;
    };

    const result = await analyzeDirectory({
      rootDir: fixtureDir,
      maxFiles: 200,
      maxFileBytes: 512_000,
      fileParseTimeoutMs: 5000,
    });

    const fileKey = (p: string) => `file:${p}:${p}`;

    for (const [src, dst] of expected.expectedFileImports) {
      expect(
        result.edges.some(
          (e) =>
            e.kind === 'imports' && e.sourceKey === fileKey(src) && e.targetKey === fileKey(dst),
        ),
        `missing py import ${src} -> ${dst}`,
      ).toBe(true);
    }

    const symNames = result.symbols.map((s) => s.name);
    for (const name of expected.expectedSymbols) {
      expect(symNames).toContain(name);
    }

    const routeLabels = result.nodes.filter((n) => n.kind === 'route').map((n) => n.label);
    for (const r of expected.expectedRoutes) {
      expect(routeLabels).toContain(r);
    }

    const cfgLabels = result.nodes.filter((n) => n.kind === 'config_key').map((n) => n.label);
    for (const k of expected.expectedConfigKeys) {
      expect(cfgLabels).toContain(k);
    }

    for (const [src, callee] of expected.expectedCalls) {
      expect(
        result.edges.some(
          (e) =>
            e.kind === 'calls' &&
            e.confidence === 'heuristic' &&
            e.sourceKey === fileKey(src) &&
            e.targetKey.endsWith(`:${callee}`),
        ),
        `missing py heuristic call ${src} -> ${callee}`,
      ).toBe(true);
    }
  });
});
