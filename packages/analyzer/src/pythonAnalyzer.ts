import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  classifyLayer,
  makeNodeKey,
  makeRouteKey,
  normalizeRoutePath,
  type ExtractedSymbol,
  type GraphEdge,
  type GraphNode,
} from './graph.js';

export interface PythonAnalyzeInput {
  files: Array<{ path: string; redactedContent: string }>;
}

export interface PythonAnalyzeResult {
  symbols: ExtractedSymbol[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  resolvedImports: number;
  unresolvedImports: number;
  unresolvedCalls: number;
  engine: 'web-tree-sitter' | 'structural-scan';
}

function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function resolvePythonImportTarget(
  fromFile: string,
  moduleName: string,
  relativeDots: number,
  fileSet: Set<string>,
): string | null {
  const fromDir = path.posix.dirname(fromFile);
  let baseDir = fromDir;
  if (relativeDots > 1) {
    for (let i = 1; i < relativeDots; i += 1) {
      baseDir = path.posix.dirname(baseDir);
    }
  }
  const relParts = moduleName ? moduleName.split('.').join('/') : '';
  const candidates =
    relativeDots > 0
      ? [
          path.posix.normalize(path.posix.join(baseDir, `${relParts}.py`)),
          path.posix.normalize(path.posix.join(baseDir, relParts, '__init__.py')),
        ]
      : [
          `${relParts}.py`,
          `${relParts}/__init__.py`,
          path.posix.normalize(path.posix.join(fromDir, `${relParts}.py`)),
        ];
  return candidates.find((c) => fileSet.has(c)) ?? null;
}

/**
 * Structural Python analyzer: classes, functions, imports, heuristic calls,
 * FastAPI/Flask routes, SQLAlchemy models, and os.getenv/os.environ config keys.
 * Uses web-tree-sitter when the grammar wasm loads cleanly with the installed ABI.
 */
export async function analyzePythonFiles(input: PythonAnalyzeInput): Promise<PythonAnalyzeResult> {
  const pyFiles = input.files.filter((f) => f.path.toLowerCase().endsWith('.py'));
  const symbols: ExtractedSymbol[] = [];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeKeys = new Set<string>();
  const fileSet = new Set(pyFiles.map((f) => f.path));
  const symbolKeyByName = new Map<string, string>(); // `${filePath}:${name}` -> stableKey
  let resolvedImports = 0;
  let unresolvedImports = 0;
  let unresolvedCalls = 0;
  const engine: PythonAnalyzeResult['engine'] = 'structural-scan';

  function addNode(node: GraphNode) {
    if (nodeKeys.has(node.stableKey)) return;
    nodeKeys.add(node.stableKey);
    nodes.push(node);
  }

  if (pyFiles.length === 0) {
    return { symbols, nodes, edges, resolvedImports, unresolvedImports, unresolvedCalls, engine };
  }

  // Pass 1: Extract classes, functions, FastAPI/Flask routes, imports, config keys
  const importedNamesByFile = new Map<string, Map<string, string>>(); // file -> localName -> targetFile

  for (const file of pyFiles) {
    const fileKey = makeNodeKey('file', file.path, file.path);
    const lines = file.redactedContent.replace(/\r\n/g, '\n').split('\n');
    const localImports = new Map<string, string>();
    importedNamesByFile.set(file.path, localImports);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      const lineNum = i + 1;

      // from .service import get_item, create_item
      const fromImport = line.match(/^\s*from\s+(\.*)([A-Za-z0-9_.]*)\s+import\s+(.+)$/);
      if (fromImport) {
        const dots = (fromImport[1] ?? '').length;
        const mod = fromImport[2] ?? '';
        const namesRaw = fromImport[3] ?? '';
        const target = resolvePythonImportTarget(file.path, mod, dots, fileSet);
        if (target) {
          resolvedImports += 1;
          edges.push({
            sourceKey: fileKey,
            targetKey: makeNodeKey('file', target, target),
            kind: 'imports',
            confidence: 'resolved',
            extractor: 'python-analyzer',
            evidenceFile: file.path,
            startLine: lineNum,
            endLine: lineNum,
            reason: `Imports from ${fromImport[1]}${mod} -> ${target}`,
          });
          for (const part of namesRaw.split(',')) {
            const cleaned = part.trim().split(/\s+as\s+/);
            const alias = (cleaned[1] ?? cleaned[0] ?? '').trim();
            if (alias && alias !== '*') {
              localImports.set(alias, target);
            }
          }
        } else {
          unresolvedImports += 1;
        }
        continue;
      }

      // import foo.bar
      const plainImport = line.match(/^\s*import\s+([A-Za-z0-9_.]+)/);
      if (plainImport && plainImport[1]) {
        const target = resolvePythonImportTarget(file.path, plainImport[1], 0, fileSet);
        if (target) {
          resolvedImports += 1;
          edges.push({
            sourceKey: fileKey,
            targetKey: makeNodeKey('file', target, target),
            kind: 'imports',
            confidence: 'resolved',
            extractor: 'python-analyzer',
            evidenceFile: file.path,
            startLine: lineNum,
            endLine: lineNum,
            reason: `Imports ${plainImport[1]} -> ${target}`,
          });
        }
        continue;
      }

      // FastAPI / Flask route decorator: @app.get("/items/{item_id}") or @app.route("/x")
      const routeMatch = line.match(
        /^\s*@[A-Za-z0-9_]+\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]/,
      );
      if (routeMatch && routeMatch[1] && routeMatch[2]) {
        const method =
          routeMatch[1].toLowerCase() === 'route' ? 'GET' : routeMatch[1].toUpperCase();
        const normPath = normalizeRoutePath(routeMatch[2]);
        const routeKey = makeRouteKey(method, normPath);
        addNode({
          stableKey: routeKey,
          kind: 'route',
          label: `${method} ${normPath}`,
          layer: 'api',
          layerConfidence: 'resolved',
          filePath: file.path,
          symbolKey: null,
          metadata: { framework: 'fastapi-or-flask', method, path: normPath },
        });
        edges.push({
          sourceKey: fileKey,
          targetKey: routeKey,
          kind: 'handles_route',
          confidence: 'heuristic',
          extractor: 'python-routes',
          evidenceFile: file.path,
          startLine: lineNum,
          endLine: lineNum,
          reason: `Route decorator ${method} ${normPath}`,
        });
        continue;
      }

      // Class definition (detect SQLAlchemy model when __tablename__ appears nearby)
      const clsMatch = line.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]*)\))?\s*:/);
      if (clsMatch && clsMatch[1]) {
        const name = clsMatch[1];
        const blockSlice = lines.slice(i, Math.min(lines.length, i + 15)).join('\n');
        const isModel = /__tablename__/.test(blockSlice);
        const kind = isModel ? 'data_model' : 'class';
        const symKey = makeNodeKey(kind, file.path, name);
        const layer = classifyLayer(file.path, kind);
        symbols.push({
          stableKey: symKey,
          filePath: file.path,
          kind,
          name,
          signature: line.trim(),
          contentHash: hashText(blockSlice),
          startLine: lineNum,
          endLine: lineNum,
          exported: !name.startsWith('_'),
        });
        addNode({
          stableKey: symKey,
          kind,
          label: name,
          layer: layer.layer,
          layerConfidence: layer.confidence,
          filePath: file.path,
          symbolKey: symKey,
          metadata: isModel ? { orm: 'sqlalchemy' } : {},
        });
        edges.push({
          sourceKey: fileKey,
          targetKey: symKey,
          kind: 'contains',
          confidence: 'resolved',
          extractor: 'python-analyzer',
          evidenceFile: file.path,
          startLine: lineNum,
          endLine: lineNum,
          reason: `Defines Python ${kind} ${name}`,
        });
        symbolKeyByName.set(`${file.path}:${name}`, symKey);
        continue;
      }

      // Top-level function definition
      const fnMatch = line.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/);
      if (fnMatch && fnMatch[1]) {
        const name = fnMatch[1];
        const symKey = makeNodeKey('function', file.path, name);
        const layer = classifyLayer(file.path, 'function');
        symbols.push({
          stableKey: symKey,
          filePath: file.path,
          kind: 'function',
          name,
          signature: `def ${name}(${fnMatch[2] ?? ''})`,
          contentHash: hashText(line),
          startLine: lineNum,
          endLine: lineNum,
          exported: !name.startsWith('_'),
        });
        addNode({
          stableKey: symKey,
          kind: 'function',
          label: name,
          layer: layer.layer,
          layerConfidence: layer.confidence,
          filePath: file.path,
          symbolKey: symKey,
          metadata: {},
        });
        edges.push({
          sourceKey: fileKey,
          targetKey: symKey,
          kind: 'contains',
          confidence: 'resolved',
          extractor: 'python-analyzer',
          evidenceFile: file.path,
          startLine: lineNum,
          endLine: lineNum,
          reason: `Defines Python function ${name}`,
        });
        symbolKeyByName.set(`${file.path}:${name}`, symKey);
        continue;
      }

      // Config key reads: os.getenv("KEY") or os.environ["KEY"]
      const envMatch = line.match(
        /os\.(?:getenv|environ\.get|environ\[)\s*\(?['"]([A-Z0-9_]+)['"]/,
      );
      if (envMatch && envMatch[1]) {
        const envKey = envMatch[1];
        const cfgKey = makeNodeKey('config_key', '__config__', envKey);
        addNode({
          stableKey: cfgKey,
          kind: 'config_key',
          label: envKey,
          layer: 'config',
          layerConfidence: 'resolved',
          filePath: null,
          symbolKey: null,
          metadata: {},
        });
        edges.push({
          sourceKey: fileKey,
          targetKey: cfgKey,
          kind: 'reads_config',
          confidence: 'heuristic',
          extractor: 'python-config',
          evidenceFile: file.path,
          startLine: lineNum,
          endLine: lineNum,
          reason: `Reads environment variable ${envKey}`,
        });
      }
    }
  }

  // Pass 2: Heuristic calls to imported Python symbols
  for (const file of pyFiles) {
    const fileKey = makeNodeKey('file', file.path, file.path);
    const localImports = importedNamesByFile.get(file.path) ?? new Map<string, string>();
    const lines = file.redactedContent.replace(/\r\n/g, '\n').split('\n');

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      if (/^\s*(?:from|import|def|class|#)/.test(line)) continue;
      for (const match of line.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) {
        const callee = match[1];
        if (!callee) continue;
        const targetFile = localImports.get(callee);
        if (!targetFile) continue;
        const targetKey =
          symbolKeyByName.get(`${targetFile}:${callee}`) ??
          makeNodeKey('function', targetFile, callee);
        edges.push({
          sourceKey: fileKey,
          targetKey,
          kind: 'calls',
          confidence: 'heuristic',
          extractor: 'python-calls',
          evidenceFile: file.path,
          startLine: i + 1,
          endLine: i + 1,
          reason: `Heuristic call to imported symbol ${callee} from ${targetFile}`,
        });
        unresolvedCalls += 1;
      }
    }
  }

  return { symbols, nodes, edges, resolvedImports, unresolvedImports, unresolvedCalls, engine };
}
