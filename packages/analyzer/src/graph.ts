export type NodeKind =
  | 'repository'
  | 'module'
  | 'file'
  | 'function'
  | 'class'
  | 'method'
  | 'component'
  | 'route'
  | 'service'
  | 'data_model'
  | 'external_package'
  | 'config_key'
  | 'test';

export type EdgeKind =
  | 'contains'
  | 'imports'
  | 'exports'
  | 're_exports'
  | 'calls'
  | 'renders'
  | 'extends'
  | 'implements'
  | 'handles_route'
  | 'requests_route'
  | 'reads_model'
  | 'writes_model'
  | 'relates_model'
  | 'reads_config'
  | 'tests'
  | 'depends_on_package';

export type EdgeConfidence = 'resolved' | 'human_confirmed' | 'heuristic' | 'ai_inferred';

export type ArchitecturalLayer = 'ui' | 'api' | 'service' | 'data' | 'shared' | 'config' | 'test';

export interface ExtractedSymbol {
  stableKey: string;
  filePath: string;
  kind: NodeKind;
  name: string;
  signature: string | null;
  contentHash: string;
  startLine: number;
  endLine: number;
  exported: boolean;
}

export interface GraphNode {
  stableKey: string;
  kind: NodeKind;
  label: string;
  layer: ArchitecturalLayer;
  layerConfidence: EdgeConfidence;
  filePath: string | null;
  symbolKey: string | null;
  metadata: Record<string, unknown>;
}

export interface GraphEdge {
  sourceKey: string;
  targetKey: string;
  kind: EdgeKind;
  confidence: EdgeConfidence;
  extractor: string;
  evidenceFile: string;
  startLine: number;
  endLine: number;
  reason: string;
}

/**
 * Stable node key: kind + repository path + qualified name (with optional overload suffix).
 */
export function makeNodeKey(
  kind: NodeKind,
  repoPath: string,
  qualifiedName: string,
  overloadIndex?: number,
): string {
  const normalizedPath = repoPath.replace(/\\/g, '/');
  const suffix = overloadIndex !== undefined && overloadIndex > 0 ? `#${overloadIndex}` : '';
  return `${kind}:${normalizedPath}:${qualifiedName}${suffix}`;
}

export function isTestFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    /(?:^|\/)(?:__tests__|tests?)\//.test(lower) ||
    /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(lower) ||
    /(?:^|\/)test_[^/]+\.py$/.test(lower) ||
    /_test\.py$/.test(lower)
  );
}

export function classifyLayer(
  filePath: string,
  kind: NodeKind,
): { layer: ArchitecturalLayer; confidence: EdgeConfidence } {
  if (kind === 'test' || isTestFile(filePath)) {
    return { layer: 'test', confidence: 'resolved' };
  }
  if (kind === 'config_key') {
    return { layer: 'config', confidence: 'resolved' };
  }
  if (kind === 'route') {
    return { layer: 'api', confidence: 'resolved' };
  }
  if (kind === 'data_model') {
    return { layer: 'data', confidence: 'resolved' };
  }
  if (kind === 'component') {
    return { layer: 'ui', confidence: 'resolved' };
  }

  const lower = filePath.toLowerCase();
  if (/(?:^|\/)(?:config|env|settings)(?:\/|\.)/.test(lower)) {
    return { layer: 'config', confidence: 'heuristic' };
  }
  if (
    /(?:^|\/)(?:models?|prisma|schema|db|database|repositories|repository)(?:\/|\.)/.test(lower)
  ) {
    return { layer: 'data', confidence: 'heuristic' };
  }
  if (/(?:^|\/)(?:routes?|controllers?|api|handlers?|server)(?:\/|\.)/.test(lower)) {
    return { layer: 'api', confidence: 'heuristic' };
  }
  if (/(?:^|\/)(?:services?|domain|usecases?)(?:\/|\.)/.test(lower)) {
    return { layer: 'service', confidence: 'heuristic' };
  }
  if (
    /(?:^|\/)(?:web|ui|components?|pages?|app\/.*tsx)(?:\/|\.)/.test(lower) ||
    /\.tsx$|\.jsx$/.test(lower)
  ) {
    return { layer: 'ui', confidence: 'heuristic' };
  }
  return { layer: 'shared', confidence: 'heuristic' };
}

/**
 * Normalizes route paths so Express `:id`, Next `[id]`, FastAPI `{item_id}`,
 * Flask `<int:id>`, and template literals `${id}` all match consistently.
 */
export function normalizeRoutePath(rawPath: string): string {
  let clean = rawPath.split('?')[0]?.split('#')[0] ?? rawPath;
  clean = clean.replace(/\$\{[^}]+\}/g, ':param');
  clean = clean.replace(/\{[^}]+\}/g, ':param');
  clean = clean.replace(/<(?:[a-z_]+:)?[^>]+>/gi, ':param');
  clean = clean.replace(/\[(?:\.\.\.)?[^\]]+\]/g, ':param');
  clean = clean.replace(/:([A-Za-z0-9_]+)/g, ':param');
  clean = clean.replace(/\/+/g, '/');
  if (!clean.startsWith('/')) clean = `/${clean}`;
  if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);
  return clean;
}

export function joinRoutePaths(prefix: string, subPath: string): string {
  const p = prefix === '/' ? '' : prefix.replace(/\/+$/, '');
  const s = subPath.startsWith('/') ? subPath : `/${subPath}`;
  return normalizeRoutePath(`${p}${s}`);
}

export function makeRouteKey(method: string, normalizedPath: string): string {
  return makeNodeKey('route', '__routes__', `${method.toUpperCase()} ${normalizedPath}`);
}
