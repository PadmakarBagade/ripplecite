import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Node, Project, SyntaxKind, type SourceFile } from 'ts-morph';
import {
  classifyLayer,
  isTestFile,
  joinRoutePaths,
  makeNodeKey,
  makeRouteKey,
  normalizeRoutePath,
  type ExtractedSymbol,
  type GraphEdge,
  type GraphNode,
} from './graph.js';

export interface TsAnalyzeInput {
  rootDir: string;
  files: Array<{ path: string; redactedContent: string }>;
  existingModelKeys: Map<string, string>; // lowercase model name -> stableKey
}

export interface TsAnalyzeStats {
  resolvedImports: number;
  unresolvedImports: number;
  resolvedCalls: number;
  unresolvedCalls: number;
  dynamicConstructs: number;
}

export interface TsAnalyzeResult {
  symbols: ExtractedSymbol[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  routes: Map<string, { method: string; path: string; nodeKey: string }>;
  stats: TsAnalyzeStats;
  diagnostics: Array<{ code: string; message: string; path?: string }>;
}

const TS_EXTS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const PRISMA_READ_OPS = new Set([
  'findUnique',
  'findFirst',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);
const PRISMA_WRITE_OPS = new Set([
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
]);

function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function toPosixRel(rootDir: string, absPath: string): string {
  return path.relative(rootDir, absPath).replace(/\\/g, '/');
}

function looksLikeComponentName(name: string, filePath: string): boolean {
  return (filePath.endsWith('.tsx') || filePath.endsWith('.jsx')) && /^[A-Z]/.test(name);
}

function stripQuotes(text: string): string {
  return text.replace(/^['"`]|['"`]$/g, '');
}

function extractStringArg(node: Node | undefined): string | null {
  if (!node) return null;
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) {
    return node.getLiteralText();
  }
  if (Node.isTemplateExpression(node)) {
    let out = node.getHead().getLiteralText();
    for (const span of node.getTemplateSpans()) {
      out += `:param${span.getLiteral().getLiteralText()}`;
    }
    return out;
  }
  return null;
}

export async function analyzeTypeScriptProject(input: TsAnalyzeInput): Promise<TsAnalyzeResult> {
  const symbols: ExtractedSymbol[] = [];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeKeys = new Set<string>();
  const edgeDedup = new Set<string>();
  const routes = new Map<string, { method: string; path: string; nodeKey: string }>();
  const diagnostics: Array<{ code: string; message: string; path?: string }> = [];
  const stats: TsAnalyzeStats = {
    resolvedImports: 0,
    unresolvedImports: 0,
    resolvedCalls: 0,
    unresolvedCalls: 0,
    dynamicConstructs: 0,
  };

  function addNode(node: GraphNode) {
    if (nodeKeys.has(node.stableKey)) return;
    nodeKeys.add(node.stableKey);
    nodes.push(node);
  }

  function addEdge(edge: GraphEdge) {
    const key = `${edge.sourceKey}|${edge.kind}|${edge.targetKey}|${edge.startLine}`;
    if (edgeDedup.has(key)) return;
    edgeDedup.add(key);
    edges.push(edge);
  }

  const tsFiles = input.files.filter((f) => TS_EXTS.has(path.extname(f.path).toLowerCase()));
  if (tsFiles.length === 0) {
    return { symbols, nodes, edges, routes, stats, diagnostics };
  }

  const tsConfigPath = path.join(input.rootDir, 'tsconfig.json');
  let hasTsConfig: boolean;
  try {
    await fs.access(tsConfigPath);
    hasTsConfig = true;
  } catch {
    hasTsConfig = false;
  }

  const project = new Project(
    hasTsConfig
      ? { tsConfigFilePath: tsConfigPath, skipAddingFilesFromTsConfig: true }
      : {
          compilerOptions: {
            allowJs: true,
            checkJs: false,
            jsx: 4, // ReactJSX
            module: 99, // ESNext
            moduleResolution: 100, // Bundler
            target: 10, // ES2023
          },
        },
  );

  const filePathSet = new Set(tsFiles.map((f) => f.path));
  const sourceFiles: Array<{ relPath: string; sf: SourceFile }> = [];
  for (const f of tsFiles) {
    try {
      const sf = project.createSourceFile(path.join(input.rootDir, f.path), f.redactedContent, {
        overwrite: true,
      });
      sourceFiles.push({ relPath: f.path, sf });
    } catch (err) {
      diagnostics.push({
        code: 'TS_PARSE_FAILED',
        message: err instanceof Error ? err.message : 'Failed to parse file',
        path: f.path,
      });
    }
  }

  // Track router mount prefixes: fileRelPath + routerVarName -> mountPrefix
  const routerVarDefs = new Map<string, { filePath: string; varName: string }>();
  const routerMounts = new Map<string, string>(); // `${filePath}:${varName}` -> prefix
  const pendingExpressRoutes: Array<{
    filePath: string;
    routerVar: string;
    method: string;
    subPath: string;
    line: number;
  }> = [];
  const pendingRouteRequests: Array<{
    filePath: string;
    method: string;
    rawPath: string;
    line: number;
  }> = [];

  // Map exported symbol names to stableKeys for cross-file call & JSX resolution
  const exportedSymbolKey = new Map<string, string>(); // `${relPath}:${name}` -> stableKey
  const localSymbolKey = new Map<string, string>(); // `${relPath}:${name}` -> stableKey

  // Pass 1: Extract file symbols, exports, inheritance, config keys, models
  for (const { relPath, sf } of sourceFiles) {
    const fileKey = makeNodeKey('file', relPath, relPath);
    const isTest = isTestFile(relPath);

    // Functions
    for (const fn of sf.getFunctions()) {
      const name = fn.getName();
      if (!name) continue;
      const kind = looksLikeComponentName(name, relPath) ? 'component' : 'function';
      const symKey = makeNodeKey(kind, relPath, name);
      const startLine = fn.getStartLineNumber();
      const endLine = fn.getEndLineNumber();
      const exported = fn.isExported();
      const layer = classifyLayer(relPath, kind);
      const params = fn
        .getParameters()
        .map((p) => p.getText())
        .join(', ');

      symbols.push({
        stableKey: symKey,
        filePath: relPath,
        kind,
        name,
        signature: `function ${name}(${params})`,
        contentHash: hashText(fn.getText()),
        startLine,
        endLine,
        exported,
      });
      addNode({
        stableKey: symKey,
        kind,
        label: name,
        layer: layer.layer,
        layerConfidence: layer.confidence,
        filePath: relPath,
        symbolKey: symKey,
        metadata: {},
      });
      addEdge({
        sourceKey: fileKey,
        targetKey: symKey,
        kind: 'contains',
        confidence: 'resolved',
        extractor: 'ts-morph',
        evidenceFile: relPath,
        startLine,
        endLine,
        reason: `File declares ${kind} ${name}`,
      });
      localSymbolKey.set(`${relPath}:${name}`, symKey);
      if (exported) exportedSymbolKey.set(`${relPath}:${name}`, symKey);

      // Next.js App Router route handler: app/**/route.ts exporting GET/POST/PUT/PATCH/DELETE
      if (
        exported &&
        /(?:^|\/)route\.[jt]sx?$/.test(relPath) &&
        ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(name.toUpperCase())
      ) {
        const routePath = normalizeRoutePath(
          relPath
            .replace(/^.*\/app\//, '/')
            .replace(/^app\//, '/')
            .replace(/\/route\.[jt]sx?$/, '') || '/',
        );
        const routeKey = makeRouteKey(name, routePath);
        routes.set(`${name.toUpperCase()} ${routePath}`, {
          method: name.toUpperCase(),
          path: routePath,
          nodeKey: routeKey,
        });
        addNode({
          stableKey: routeKey,
          kind: 'route',
          label: `${name.toUpperCase()} ${routePath}`,
          layer: 'api',
          layerConfidence: 'resolved',
          filePath: relPath,
          symbolKey: symKey,
          metadata: { framework: 'nextjs', method: name.toUpperCase(), path: routePath },
        });
        addEdge({
          sourceKey: symKey,
          targetKey: routeKey,
          kind: 'handles_route',
          confidence: 'resolved',
          extractor: 'nextjs-routes',
          evidenceFile: relPath,
          startLine,
          endLine,
          reason: `Next.js route handler ${name} serves ${routePath}`,
        });
      }
    }

    // Classes & inheritance
    for (const cls of sf.getClasses()) {
      const name = cls.getName();
      if (!name) continue;
      const symKey = makeNodeKey('class', relPath, name);
      const startLine = cls.getStartLineNumber();
      const endLine = cls.getEndLineNumber();
      const exported = cls.isExported();
      const layer = classifyLayer(relPath, 'class');

      symbols.push({
        stableKey: symKey,
        filePath: relPath,
        kind: 'class',
        name,
        signature: `class ${name}`,
        contentHash: hashText(cls.getText()),
        startLine,
        endLine,
        exported,
      });
      addNode({
        stableKey: symKey,
        kind: 'class',
        label: name,
        layer: layer.layer,
        layerConfidence: layer.confidence,
        filePath: relPath,
        symbolKey: symKey,
        metadata: {},
      });
      addEdge({
        sourceKey: fileKey,
        targetKey: symKey,
        kind: 'contains',
        confidence: 'resolved',
        extractor: 'ts-morph',
        evidenceFile: relPath,
        startLine,
        endLine,
        reason: `File declares class ${name}`,
      });
      localSymbolKey.set(`${relPath}:${name}`, symKey);
      if (exported) exportedSymbolKey.set(`${relPath}:${name}`, symKey);

      const ext = cls.getExtends();
      if (ext) {
        const baseName = ext.getExpression().getText();
        const targetKey =
          localSymbolKey.get(`${relPath}:${baseName}`) ?? makeNodeKey('class', relPath, baseName);
        addEdge({
          sourceKey: symKey,
          targetKey,
          kind: 'extends',
          confidence: 'resolved',
          extractor: 'ts-morph',
          evidenceFile: relPath,
          startLine: ext.getStartLineNumber(),
          endLine: ext.getEndLineNumber(),
          reason: `Class ${name} extends ${baseName}`,
        });
      }

      for (const impl of cls.getImplements()) {
        const ifaceName = impl.getExpression().getText();
        const targetKey =
          localSymbolKey.get(`${relPath}:${ifaceName}`) ?? makeNodeKey('class', relPath, ifaceName);
        addEdge({
          sourceKey: symKey,
          targetKey,
          kind: 'implements',
          confidence: 'resolved',
          extractor: 'ts-morph',
          evidenceFile: relPath,
          startLine: impl.getStartLineNumber(),
          endLine: impl.getEndLineNumber(),
          reason: `Class ${name} implements ${ifaceName}`,
        });
      }
    }

    // Track Express Router() declarations and const arrow functions
    for (const stmt of sf.getVariableStatements()) {
      const exported = stmt.isExported();
      for (const decl of stmt.getDeclarations()) {
        const varName = decl.getName();
        const init = decl.getInitializer();
        if (!init) continue;
        if (init.getText().includes('Router()')) {
          routerVarDefs.set(`${relPath}:${varName}`, { filePath: relPath, varName });
        }
        if (Node.isArrowFunction(init) || Node.isFunctionExpression(init)) {
          const kind = looksLikeComponentName(varName, relPath) ? 'component' : 'function';
          const symKey = makeNodeKey(kind, relPath, varName);
          const layer = classifyLayer(relPath, kind);
          symbols.push({
            stableKey: symKey,
            filePath: relPath,
            kind,
            name: varName,
            signature: `const ${varName} = (...)`,
            contentHash: hashText(decl.getText()),
            startLine: decl.getStartLineNumber(),
            endLine: decl.getEndLineNumber(),
            exported,
          });
          addNode({
            stableKey: symKey,
            kind,
            label: varName,
            layer: layer.layer,
            layerConfidence: layer.confidence,
            filePath: relPath,
            symbolKey: symKey,
            metadata: {},
          });
          addEdge({
            sourceKey: fileKey,
            targetKey: symKey,
            kind: 'contains',
            confidence: 'resolved',
            extractor: 'ts-morph',
            evidenceFile: relPath,
            startLine: decl.getStartLineNumber(),
            endLine: decl.getEndLineNumber(),
            reason: `File declares ${kind} ${varName}`,
          });
          localSymbolKey.set(`${relPath}:${varName}`, symKey);
          if (exported) exportedSymbolKey.set(`${relPath}:${varName}`, symKey);
        }
      }
    }

    // Imports
    for (const imp of sf.getImportDeclarations()) {
      const spec = imp.getModuleSpecifierValue();
      const targetSf = imp.getModuleSpecifierSourceFile();
      const line = imp.getStartLineNumber();
      if (targetSf) {
        const targetRel = toPosixRel(input.rootDir, targetSf.getFilePath());
        if (filePathSet.has(targetRel)) {
          stats.resolvedImports += 1;
          addEdge({
            sourceKey: fileKey,
            targetKey: makeNodeKey('file', targetRel, targetRel),
            kind: isTest ? 'tests' : 'imports',
            confidence: 'resolved',
            extractor: 'ts-morph',
            evidenceFile: relPath,
            startLine: line,
            endLine: imp.getEndLineNumber(),
            reason: isTest ? `Test file imports ${targetRel}` : `Imports ${spec} -> ${targetRel}`,
          });
          if (isTest) {
            addEdge({
              sourceKey: fileKey,
              targetKey: makeNodeKey('file', targetRel, targetRel),
              kind: 'imports',
              confidence: 'resolved',
              extractor: 'ts-morph',
              evidenceFile: relPath,
              startLine: line,
              endLine: imp.getEndLineNumber(),
              reason: `Imports ${spec} -> ${targetRel}`,
            });
          }
          continue;
        }
      }

      if (!spec.startsWith('.') && !spec.startsWith('@/')) {
        const pkgName = spec.startsWith('@')
          ? spec.split('/').slice(0, 2).join('/')
          : (spec.split('/')[0] ?? spec);
        const pkgKey = makeNodeKey('external_package', '__external__', pkgName);
        addNode({
          stableKey: pkgKey,
          kind: 'external_package',
          label: pkgName,
          layer: 'shared',
          layerConfidence: 'resolved',
          filePath: null,
          symbolKey: null,
          metadata: {},
        });
        addEdge({
          sourceKey: fileKey,
          targetKey: pkgKey,
          kind: 'depends_on_package',
          confidence: 'resolved',
          extractor: 'ts-morph',
          evidenceFile: relPath,
          startLine: line,
          endLine: imp.getEndLineNumber(),
          reason: `Depends on external package ${pkgName}`,
        });
        stats.resolvedImports += 1;
      } else {
        stats.unresolvedImports += 1;
      }
    }

    // Re-exports (barrel files)
    for (const exp of sf.getExportDeclarations()) {
      const spec = exp.getModuleSpecifierValue();
      if (!spec) continue;
      const targetSf = exp.getModuleSpecifierSourceFile();
      if (targetSf) {
        const targetRel = toPosixRel(input.rootDir, targetSf.getFilePath());
        if (filePathSet.has(targetRel)) {
          stats.resolvedImports += 1;
          addEdge({
            sourceKey: fileKey,
            targetKey: makeNodeKey('file', targetRel, targetRel),
            kind: 're_exports',
            confidence: 'resolved',
            extractor: 'ts-morph',
            evidenceFile: relPath,
            startLine: exp.getStartLineNumber(),
            endLine: exp.getEndLineNumber(),
            reason: `Re-exports from ${targetRel}`,
          });
          addEdge({
            sourceKey: fileKey,
            targetKey: makeNodeKey('file', targetRel, targetRel),
            kind: 'imports',
            confidence: 'resolved',
            extractor: 'ts-morph',
            evidenceFile: relPath,
            startLine: exp.getStartLineNumber(),
            endLine: exp.getEndLineNumber(),
            reason: `Imports via re-export ${targetRel}`,
          });
        }
      }
    }

    // Dynamic imports, calls, JSX renders, Express routes, fetch/axios, Prisma ops, env reads
    sf.forEachDescendant((node) => {
      // process.env.FOO / import.meta.env.BAR
      if (Node.isPropertyAccessExpression(node)) {
        const text = node.getExpression().getText();
        if (text === 'process.env' || text === 'import.meta.env') {
          const envKey = node.getName();
          const configKey = makeNodeKey('config_key', '__config__', envKey);
          addNode({
            stableKey: configKey,
            kind: 'config_key',
            label: envKey,
            layer: 'config',
            layerConfidence: 'resolved',
            filePath: null,
            symbolKey: null,
            metadata: {},
          });
          addEdge({
            sourceKey: fileKey,
            targetKey: configKey,
            kind: 'reads_config',
            confidence: 'resolved',
            extractor: 'config-extractor',
            evidenceFile: relPath,
            startLine: node.getStartLineNumber(),
            endLine: node.getEndLineNumber(),
            reason: `Reads environment variable ${envKey}`,
          });
        }
      }

      // JSX component renders: <Avatar />
      if (Node.isJsxOpeningElement(node) || Node.isJsxSelfClosingElement(node)) {
        const tagName = node.getTagNameNode().getText();
        if (/^[A-Z]/.test(tagName)) {
          const sym = node.getTagNameNode().getSymbol();
          const decl = sym?.getAliasedSymbol()?.getDeclarations()[0] ?? sym?.getDeclarations()[0];
          const targetFile = decl
            ? toPosixRel(input.rootDir, decl.getSourceFile().getFilePath())
            : null;
          const targetKey =
            (targetFile ? localSymbolKey.get(`${targetFile}:${tagName}`) : undefined) ??
            makeNodeKey('component', targetFile ?? relPath, tagName);
          addEdge({
            sourceKey: fileKey,
            targetKey,
            kind: 'renders',
            confidence: decl ? 'resolved' : 'heuristic',
            extractor: 'ts-morph-jsx',
            evidenceFile: relPath,
            startLine: node.getStartLineNumber(),
            endLine: node.getEndLineNumber(),
            reason: `Renders JSX component <${tagName} />`,
          });
        }
      }

      // Call expressions
      if (Node.isCallExpression(node)) {
        const expr = node.getExpression();
        const exprText = expr.getText();
        const args = node.getArguments();
        const line = node.getStartLineNumber();

        // Literal dynamic import()
        if (expr.getKind() === SyntaxKind.ImportKeyword) {
          stats.dynamicConstructs += 1;
          const spec = args[0] ? extractStringArg(args[0]) : null;
          if (spec && spec.startsWith('.')) {
            const resolved = path.posix.normalize(
              path.posix.join(path.posix.dirname(relPath), spec),
            );
            const candidate = filePathSet.has(resolved)
              ? resolved
              : filePathSet.has(`${resolved}.ts`)
                ? `${resolved}.ts`
                : null;
            if (candidate) {
              addEdge({
                sourceKey: fileKey,
                targetKey: makeNodeKey('file', candidate, candidate),
                kind: 'imports',
                confidence: 'heuristic',
                extractor: 'ts-dynamic-import',
                evidenceFile: relPath,
                startLine: line,
                endLine: node.getEndLineNumber(),
                reason: `Dynamic import('${spec}')`,
              });
            }
          }
          return;
        }

        // Express app.use('/prefix', router)
        if (Node.isPropertyAccessExpression(expr) && expr.getName() === 'use' && args.length >= 2) {
          const prefix = extractStringArg(args[0]);
          const routerIdent = args[1]?.getText();
          if (prefix && routerIdent) {
            for (const [k, def] of routerVarDefs.entries()) {
              if (def.varName === routerIdent) {
                routerMounts.set(k, prefix);
              }
            }
          }
        }

        // Express route registration: app.get('/x', ...), router.post('/y', ...)
        if (
          Node.isPropertyAccessExpression(expr) &&
          ['get', 'post', 'put', 'patch', 'delete'].includes(expr.getName().toLowerCase()) &&
          args.length >= 2
        ) {
          const subPath = extractStringArg(args[0]);
          const objName = expr.getExpression().getText();
          if (subPath && subPath.startsWith('/')) {
            pendingExpressRoutes.push({
              filePath: relPath,
              routerVar: objName,
              method: expr.getName().toUpperCase(),
              subPath,
              line,
            });
          }
        }

        // Frontend fetch() / axios.<method>()
        if (exprText === 'fetch' && args.length >= 1) {
          const urlArg = extractStringArg(args[0]);
          if (urlArg && urlArg.startsWith('/')) {
            let method = 'GET';
            if (args[1] && Node.isObjectLiteralExpression(args[1])) {
              const methodProp = args[1].getProperty('method');
              if (methodProp && Node.isPropertyAssignment(methodProp)) {
                const rawM = methodProp.getInitializer()?.getText();
                if (rawM) method = stripQuotes(rawM).toUpperCase();
              }
            }
            pendingRouteRequests.push({ filePath: relPath, method, rawPath: urlArg, line });
          }
        }
        if (Node.isPropertyAccessExpression(expr) && expr.getExpression().getText() === 'axios') {
          const method = expr.getName().toUpperCase();
          if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && args[0]) {
            const urlArg = extractStringArg(args[0]);
            if (urlArg && urlArg.startsWith('/')) {
              pendingRouteRequests.push({ filePath: relPath, method, rawPath: urlArg, line });
            }
          }
        }

        // Prisma read/write model ops: prisma.user.findUnique(...)
        if (Node.isPropertyAccessExpression(expr)) {
          const opName = expr.getName();
          const inner = expr.getExpression();
          if (
            Node.isPropertyAccessExpression(inner) &&
            inner.getExpression().getText() === 'prisma'
          ) {
            const modelName = inner.getName().toLowerCase();
            const modelKey = input.existingModelKeys.get(modelName);
            if (modelKey) {
              if (PRISMA_READ_OPS.has(opName)) {
                addEdge({
                  sourceKey: fileKey,
                  targetKey: modelKey,
                  kind: 'reads_model',
                  confidence: 'resolved',
                  extractor: 'prisma-ops',
                  evidenceFile: relPath,
                  startLine: line,
                  endLine: node.getEndLineNumber(),
                  reason: `Reads model via prisma.${inner.getName()}.${opName}()`,
                });
              } else if (PRISMA_WRITE_OPS.has(opName)) {
                addEdge({
                  sourceKey: fileKey,
                  targetKey: modelKey,
                  kind: 'writes_model',
                  confidence: 'resolved',
                  extractor: 'prisma-ops',
                  evidenceFile: relPath,
                  startLine: line,
                  endLine: node.getEndLineNumber(),
                  reason: `Writes model via prisma.${inner.getName()}.${opName}()`,
                });
              }
            }
          }
        }

        // General function call resolution
        if (Node.isIdentifier(expr)) {
          const calleeName = expr.getText();
          const sym = expr.getSymbol();
          const aliased = sym?.getAliasedSymbol() ?? sym;
          const decl = aliased?.getDeclarations()[0];
          if (decl) {
            const targetFile = toPosixRel(input.rootDir, decl.getSourceFile().getFilePath());
            if (filePathSet.has(targetFile)) {
              const targetKey =
                exportedSymbolKey.get(`${targetFile}:${calleeName}`) ??
                localSymbolKey.get(`${targetFile}:${calleeName}`) ??
                makeNodeKey('function', targetFile, calleeName);
              stats.resolvedCalls += 1;
              addEdge({
                sourceKey: fileKey,
                targetKey,
                kind: 'calls',
                confidence: 'resolved',
                extractor: 'ts-morph',
                evidenceFile: relPath,
                startLine: line,
                endLine: node.getEndLineNumber(),
                reason: `Calls ${calleeName} defined in ${targetFile}`,
              });
            }
          } else {
            stats.unresolvedCalls += 1;
          }
        }
      }
    });
  }

  // Pass 2: Materialize Express routes with resolved mount prefixes
  for (const r of pendingExpressRoutes) {
    const prefix = routerMounts.get(`${r.filePath}:${r.routerVar}`) ?? '';
    const fullPath = joinRoutePaths(prefix, r.subPath);
    const routeKey = makeRouteKey(r.method, fullPath);
    routes.set(`${r.method} ${fullPath}`, { method: r.method, path: fullPath, nodeKey: routeKey });
    addNode({
      stableKey: routeKey,
      kind: 'route',
      label: `${r.method} ${fullPath}`,
      layer: 'api',
      layerConfidence: 'resolved',
      filePath: r.filePath,
      symbolKey: null,
      metadata: { framework: 'express', method: r.method, path: fullPath },
    });
    addEdge({
      sourceKey: makeNodeKey('file', r.filePath, r.filePath),
      targetKey: routeKey,
      kind: 'handles_route',
      confidence: 'resolved',
      extractor: 'express-routes',
      evidenceFile: r.filePath,
      startLine: r.line,
      endLine: r.line,
      reason: `Express handler ${r.method} ${fullPath}`,
    });
  }

  // Pass 3: Match frontend fetch/axios calls to extracted backend routes
  for (const req of pendingRouteRequests) {
    const norm = normalizeRoutePath(req.rawPath);
    const route = routes.get(`${req.method} ${norm}`);
    if (route) {
      addEdge({
        sourceKey: makeNodeKey('file', req.filePath, req.filePath),
        targetKey: route.nodeKey,
        kind: 'requests_route',
        confidence: 'heuristic',
        extractor: 'http-route-matcher',
        evidenceFile: req.filePath,
        startLine: req.line,
        endLine: req.line,
        reason: `HTTP ${req.method} ${norm} matched to backend route`,
      });
    }
  }

  return { symbols, nodes, edges, routes, stats, diagnostics };
}
