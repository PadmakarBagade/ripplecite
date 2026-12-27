import type { EdgeConfidence } from './pipeline.js';
import type { ArchitecturalLayer, EdgeKind, NodeKind } from './graph.js';

export type ImpactSymbolChangeType =
  | 'added'
  | 'removed'
  | 'renamed'
  | 'signature_changed'
  | 'body_changed'
  | 'export_changed'
  | 'import_changed'
  | 'contract_changed'
  | 'cosmetic_only';

export type ImpactWhatIfChangeType = 'body' | 'signature' | 'rename' | 'delete';

export type ImpactFindingType =
  | 'confirmed_structural'
  | 'user_confirmed'
  | 'potential_behavioral'
  | 'inferred'
  | 'verified_failing_test';

export type ImpactReviewPriority = 'low' | 'medium' | 'high';

export interface ImpactGraphNode {
  stableKey: string;
  kind: NodeKind | string;
  label: string;
  layer: ArchitecturalLayer | string;
  filePath: string | null;
  symbolName?: string | null;
  signature?: string | null;
  exported?: boolean;
  startLine?: number | null;
  endLine?: number | null;
  bodyText?: string | null;
  metadata?: Record<string, unknown>;
}

export interface ImpactGraphEdge {
  sourceKey: string;
  targetKey: string;
  kind: EdgeKind | string;
  confidence: EdgeConfidence;
  evidenceFilePath: string | null;
  startLine: number | null;
  endLine: number | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

export interface ImpactGraphSnapshot {
  nodes: ImpactGraphNode[];
  edges: ImpactGraphEdge[];
  /** Optional map of file path -> source text for cosmetic change / behavioral checks */
  fileContents?: Record<string, string>;
}

export interface ImpactPathStep {
  sourceKey: string;
  targetKey: string;
  kind: string;
  confidence: EdgeConfidence;
  evidenceFilePath: string | null;
  startLine: number | null;
  endLine: number | null;
}

export interface ChangedItem {
  nodeKey: string;
  filePath: string | null;
  symbolName: string | null;
  changeType: ImpactSymbolChangeType;
  evidence: Record<string, unknown>;
}

export interface ImpactItem {
  sourceNodeKey: string;
  sourceFilePath: string | null;
  sourceSymbolName: string | null;
  targetNodeKey: string;
  targetFilePath: string | null;
  targetSymbolName: string | null;
  targetKind: string;
  targetLayer: string;
  changeType: ImpactSymbolChangeType;
  findingType: ImpactFindingType;
  confidence: EdgeConfidence;
  depth: number;
  edgeKinds: string[];
  paths: ImpactPathStep[][];
  reason: string;
  behavioralRule: string | null;
  evidence: Record<string, unknown>;
}

export interface PriorityFactor {
  label: string;
  weight: number;
  count: number;
  contribution: number;
}

export interface ImpactSummary {
  changedFiles: number;
  changedSymbols: number;
  cosmeticOnly: number;
  direct: number;
  indirect: number;
  unconfirmed: number;
  userConfirmed: number;
  behavioral: number;
  verifiedFailingTests: number;
  affectedRoutes: number;
  affectedComponents: number;
  affectedServices: number;
  affectedDataModels: number;
  affectedTests: number;
  priorityFactors: PriorityFactor[];
  priorityScore: number;
  formula: string;
}

export interface ImpactLimits {
  maxDepth: number;
  truncatedByDepth: boolean;
  truncatedCount: number;
  unresolvedItems: string[];
  ciStatus: 'verified' | 'not_verified';
  ciNote: string;
}

export interface CiTestFailure {
  checkName: string;
  testFilePath: string | null;
  message: string;
  annotation?: Record<string, unknown>;
}

export interface GraphDiffEdge {
  sourceKey: string;
  targetKey: string;
  kind: string;
  confidence: EdgeConfidence;
  change: 'added' | 'removed';
}

export interface ImpactAnalysisResult {
  changedItems: ChangedItem[];
  impactItems: ImpactItem[];
  summary: ImpactSummary;
  limits: ImpactLimits;
  priority: ImpactReviewPriority;
  addedEdges: GraphDiffEdge[];
  removedEdges: GraphDiffEdge[];
}

export interface AnalyzeImpactOptions {
  baseGraph: ImpactGraphSnapshot;
  headGraph?: ImpactGraphSnapshot;
  changedItems?: ChangedItem[];
  maxDepth?: number;
  maxPathsPerNode?: number;
  ciFailures?: CiTestFailure[];
  unresolvedItems?: string[];
  signatureDeltaByKey?:
    | Record<
        string,
        {
          requiredParamDelta?: number | undefined;
          newRequiredParams?: number | undefined;
        }
      >
    | undefined;
}

const CONFIDENCE_RANK: Record<EdgeConfidence, number> = {
  resolved: 0,
  human_confirmed: 1,
  heuristic: 2,
  ai_inferred: 3,
};

function weakestConfidence(a: EdgeConfidence, b: EdgeConfidence): EdgeConfidence {
  return CONFIDENCE_RANK[a] >= CONFIDENCE_RANK[b] ? a : b;
}

/**
 * Strips line/block comments and collapses whitespace so comment/whitespace-only
 * edits compare equal (SPEC.md §9 step 2).
 */
export function normalizeCodeForCosmeticCheck(source: string): string {
  // Remove block comments /* ... */
  let stripped = source.replace(/\/\*[\s\S]*?\*\//g, '');
  // Remove single-line // comments (preserve string URLs crudely by requiring start or whitespace before //)
  stripped = stripped.replace(/(^|[\s;{}(),])\/\/[^\n]*/gm, '$1');
  // Remove Python # comments on lines
  stripped = stripped.replace(/(^|\s)#[^\n]*/gm, '$1');
  // Collapse all whitespace
  return stripped.replace(/\s+/g, ' ').trim();
}

export function isCosmeticOnlyChange(beforeText: string, afterText: string): boolean {
  return normalizeCodeForCosmeticCheck(beforeText) === normalizeCodeForCosmeticCheck(afterText);
}

function edgeSignature(e: ImpactGraphEdge): string {
  return `${e.sourceKey}|${e.kind}|${e.targetKey}`;
}

export function computeGraphDiff(
  baseGraph: ImpactGraphSnapshot,
  headGraph: ImpactGraphSnapshot,
): { addedEdges: GraphDiffEdge[]; removedEdges: GraphDiffEdge[] } {
  const baseMap = new Map<string, ImpactGraphEdge>();
  for (const e of baseGraph.edges) {
    baseMap.set(edgeSignature(e), e);
  }
  const headMap = new Map<string, ImpactGraphEdge>();
  for (const e of headGraph.edges) {
    headMap.set(edgeSignature(e), e);
  }

  const addedEdges: GraphDiffEdge[] = [];
  for (const [sig, e] of headMap) {
    if (!baseMap.has(sig)) {
      addedEdges.push({
        sourceKey: e.sourceKey,
        targetKey: e.targetKey,
        kind: e.kind,
        confidence: e.confidence,
        change: 'added',
      });
    }
  }

  const removedEdges: GraphDiffEdge[] = [];
  for (const [sig, e] of baseMap) {
    if (!headMap.has(sig)) {
      removedEdges.push({
        sourceKey: e.sourceKey,
        targetKey: e.targetKey,
        kind: e.kind,
        confidence: e.confidence,
        change: 'removed',
      });
    }
  }

  return { addedEdges, removedEdges };
}

function parseRequiredParamCount(signature: string | null | undefined): number | null {
  if (!signature) return null;
  const open = signature.indexOf('(');
  const close = signature.lastIndexOf(')');
  if (open === -1 || close <= open) return null;
  const inside = signature.slice(open + 1, close).trim();
  if (!inside) return 0;

  let depth = 0;
  let current = '';
  const parts: string[] = [];
  for (const ch of inside) {
    if (ch === '<' || ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === '>' || ch === ')' || ch === '}' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());

  let required = 0;
  for (const p of parts) {
    if (!p) continue;
    if (p.startsWith('...')) continue;
    if (p.includes('=')) continue;
    const colonIdx = p.indexOf(':');
    const namePart = colonIdx >= 0 ? p.slice(0, colonIdx).trim() : p.trim();
    if (namePart.endsWith('?')) continue;
    required++;
  }
  return required;
}

function extractBodySlice(
  contents: Record<string, string> | undefined,
  filePath: string | null,
  startLine: number | null | undefined,
  endLine: number | null | undefined,
): string | null {
  if (!contents || !filePath || !startLine || !endLine) return null;
  const full = contents[filePath];
  if (full === undefined) return null;
  const lines = full.split(/\r?\n/);
  return lines.slice(Math.max(0, startLine - 1), Math.max(startLine, endLine)).join('\n');
}

/**
 * Diffs two snapshots at symbol/node granularity (SPEC.md §9 steps 1–2).
 */
export function diffSnapshots(
  baseGraph: ImpactGraphSnapshot,
  headGraph: ImpactGraphSnapshot,
): ChangedItem[] {
  const baseNodes = new Map(baseGraph.nodes.map((n) => [n.stableKey, n]));
  const headNodes = new Map(headGraph.nodes.map((n) => [n.stableKey, n]));
  const changes: ChangedItem[] = [];

  const removedNodes: ImpactGraphNode[] = [];
  const addedNodes: ImpactGraphNode[] = [];

  for (const [key, bNode] of baseNodes) {
    const hNode = headNodes.get(key);
    if (!hNode) {
      removedNodes.push(bNode);
      continue;
    }

    const baseSig = bNode.signature ?? null;
    const headSig = hNode.signature ?? null;
    const baseExp = bNode.exported ?? false;
    const headExp = hNode.exported ?? false;

    const baseBody =
      bNode.bodyText ??
      extractBodySlice(baseGraph.fileContents, bNode.filePath, bNode.startLine, bNode.endLine);
    const headBody =
      hNode.bodyText ??
      extractBodySlice(headGraph.fileContents, hNode.filePath, hNode.startLine, hNode.endLine);

    if (bNode.kind === 'route' || bNode.kind === 'data_model') {
      const sigChanged = baseSig !== headSig;
      const bodyChanged =
        baseBody !== null && headBody !== null ? !isCosmeticOnlyChange(baseBody, headBody) : false;
      if (sigChanged || bodyChanged) {
        changes.push({
          nodeKey: key,
          filePath: hNode.filePath,
          symbolName: hNode.symbolName ?? hNode.label,
          changeType: 'contract_changed',
          evidence: { baseSignature: baseSig, headSignature: headSig },
        });
      }
      continue;
    }

    if (baseSig !== null && headSig !== null && baseSig !== headSig) {
      const baseReq = parseRequiredParamCount(baseSig);
      const headReq = parseRequiredParamCount(headSig);
      changes.push({
        nodeKey: key,
        filePath: hNode.filePath,
        symbolName: hNode.symbolName ?? hNode.label,
        changeType: 'signature_changed',
        evidence: {
          baseSignature: baseSig,
          headSignature: headSig,
          baseRequiredParams: baseReq,
          headRequiredParams: headReq,
          requiredParamDelta: baseReq !== null && headReq !== null ? headReq - baseReq : undefined,
        },
      });
      continue;
    }

    if (baseExp !== headExp) {
      changes.push({
        nodeKey: key,
        filePath: hNode.filePath,
        symbolName: hNode.symbolName ?? hNode.label,
        changeType: 'export_changed',
        evidence: { baseExported: baseExp, headExported: headExp },
      });
      continue;
    }

    if (baseBody !== null && headBody !== null && baseBody !== headBody) {
      if (isCosmeticOnlyChange(baseBody, headBody)) {
        changes.push({
          nodeKey: key,
          filePath: hNode.filePath,
          symbolName: hNode.symbolName ?? hNode.label,
          changeType: 'cosmetic_only',
          evidence: { startLine: hNode.startLine ?? null, endLine: hNode.endLine ?? null },
        });
      } else {
        changes.push({
          nodeKey: key,
          filePath: hNode.filePath,
          symbolName: hNode.symbolName ?? hNode.label,
          changeType: 'body_changed',
          evidence: { startLine: hNode.startLine ?? null, endLine: hNode.endLine ?? null },
        });
      }
    }
  }

  for (const [key, hNode] of headNodes) {
    if (!baseNodes.has(key)) {
      addedNodes.push(hNode);
    }
  }

  // Detect renames: same filePath, same kind, identical normalized body
  const matchedAddedKeys = new Set<string>();
  for (const rNode of removedNodes) {
    const rBody =
      rNode.bodyText ??
      extractBodySlice(baseGraph.fileContents, rNode.filePath, rNode.startLine, rNode.endLine);
    const renameMatch = rBody
      ? addedNodes.find((a) => {
          if (matchedAddedKeys.has(a.stableKey)) return false;
          if (a.filePath !== rNode.filePath || a.kind !== rNode.kind) return false;
          const aBody =
            a.bodyText ??
            extractBodySlice(headGraph.fileContents, a.filePath, a.startLine, a.endLine);
          if (!aBody) return false;
          return isCosmeticOnlyChange(rBody, aBody);
        })
      : undefined;

    if (renameMatch) {
      matchedAddedKeys.add(renameMatch.stableKey);
      changes.push({
        nodeKey: rNode.stableKey,
        filePath: rNode.filePath,
        symbolName: rNode.symbolName ?? rNode.label,
        changeType: 'renamed',
        evidence: {
          renamedToKey: renameMatch.stableKey,
          renamedToName: renameMatch.symbolName ?? renameMatch.label,
        },
      });
    } else {
      changes.push({
        nodeKey: rNode.stableKey,
        filePath: rNode.filePath,
        symbolName: rNode.symbolName ?? rNode.label,
        changeType: 'removed',
        evidence: { lastSignature: rNode.signature ?? null },
      });
    }
  }

  for (const aNode of addedNodes) {
    if (matchedAddedKeys.has(aNode.stableKey)) continue;
    changes.push({
      nodeKey: aNode.stableKey,
      filePath: aNode.filePath,
      symbolName: aNode.symbolName ?? aNode.label,
      changeType: 'added',
      evidence: { signature: aNode.signature ?? null },
    });
  }

  return changes;
}

export function whatIfToChangedItem(
  graph: ImpactGraphSnapshot,
  nodeKey: string,
  changeType: ImpactWhatIfChangeType,
  options?: {
    newName?: string | undefined;
    signatureDelta?:
      | { requiredParamDelta?: number | undefined; newRequiredParams?: number | undefined }
      | undefined;
  },
): ChangedItem {
  const node = graph.nodes.find((n) => n.stableKey === nodeKey);
  const mapped: ImpactSymbolChangeType =
    changeType === 'body'
      ? 'body_changed'
      : changeType === 'signature'
        ? 'signature_changed'
        : changeType === 'rename'
          ? 'renamed'
          : 'removed';

  return {
    nodeKey,
    filePath: node?.filePath ?? null,
    symbolName: node?.symbolName ?? node?.label ?? null,
    changeType: mapped,
    evidence: {
      whatIf: true,
      ...(options?.newName ? { renamedToName: options.newName } : {}),
      ...(options?.signatureDelta ? { ...options.signatureDelta } : {}),
    },
  };
}

function buildReverseAdjacency(graph: ImpactGraphSnapshot): Map<string, ImpactGraphEdge[]> {
  const rev = new Map<string, ImpactGraphEdge[]>();
  for (const e of graph.edges) {
    const list = rev.get(e.targetKey) ?? [];
    list.push(e);
    rev.set(e.targetKey, list);
  }
  return rev;
}

function evaluateBehavioralRule(
  changed: ChangedItem,
  firstEdge: ImpactGraphEdge,
  targetNode: ImpactGraphNode | undefined,
  signatureDeltaByKey?:
    | Record<
        string,
        {
          requiredParamDelta?: number | undefined;
          newRequiredParams?: number | undefined;
        }
      >
    | undefined,
): { rule: string; detail: string } | null {
  const deltaFromOpts = signatureDeltaByKey?.[changed.nodeKey];
  const reqDelta =
    deltaFromOpts?.requiredParamDelta ??
    (typeof changed.evidence.requiredParamDelta === 'number'
      ? changed.evidence.requiredParamDelta
      : undefined);

  if (
    changed.changeType === 'signature_changed' &&
    firstEdge.kind === 'calls' &&
    reqDelta !== undefined &&
    reqDelta > 0
  ) {
    return {
      rule: 'signature_arg_count_mismatch',
      detail: `requires ${reqDelta} additional argument(s)`,
    };
  }

  if (
    (changed.changeType === 'removed' || changed.changeType === 'renamed') &&
    (firstEdge.kind === 'imports' || firstEdge.kind === 're_exports' || firstEdge.kind === 'calls')
  ) {
    return {
      rule: 'removed_or_renamed_export_still_referenced',
      detail: `still referenced via ${firstEdge.kind}`,
    };
  }

  if (
    (changed.changeType === 'removed' ||
      changed.changeType === 'renamed' ||
      changed.changeType === 'contract_changed') &&
    (firstEdge.kind === 'calls_api' || firstEdge.kind === 'handles_route')
  ) {
    return {
      rule: 'api_route_contract_mismatch',
      detail: 'route path or method contract changed',
    };
  }

  if (
    (changed.changeType === 'removed' ||
      changed.changeType === 'renamed' ||
      changed.changeType === 'contract_changed') &&
    (firstEdge.kind === 'reads_model' ||
      firstEdge.kind === 'writes_model' ||
      firstEdge.kind === 'references_field' ||
      targetNode?.kind === 'data_model')
  ) {
    return {
      rule: 'data_field_contract_mismatch',
      detail: 'data model field or contract changed',
    };
  }

  return null;
}

function buildPlainReason(params: {
  targetLabel: string;
  sourceLabel: string;
  sourceFile: string | null;
  changeType: ImpactSymbolChangeType;
  findingType: ImpactFindingType;
  edgeKinds: string[];
  firstEdge: ImpactPathStep;
  behavioralDetail: string | null;
  depth: number;
}): string {
  const location = params.firstEdge.startLine ? ` at line ${params.firstEdge.startLine}` : '';
  const sourceRef = params.sourceFile
    ? `${params.sourceLabel} (${params.sourceFile})`
    : params.sourceLabel;
  const changePhrase = params.changeType.replace(/_/g, ' ');
  const via = params.edgeKinds.join(' → ');

  if (params.findingType === 'verified_failing_test') {
    return `${params.targetLabel} has a CI failure reported at this commit; this does not prove the change to ${sourceRef} caused it.`;
  }

  if (params.findingType === 'potential_behavioral' && params.behavioralDetail) {
    return `${params.targetLabel} may be affected: it references ${sourceRef}, whose status is ${changePhrase}, via ${via}${location} (${params.behavioralDetail}).`;
  }

  if (params.findingType === 'user_confirmed') {
    return `${params.targetLabel} may be affected via a user-confirmed dependency to ${sourceRef} (${changePhrase}, depth ${params.depth}, via ${via}${location}).`;
  }

  if (params.findingType === 'inferred') {
    return `${params.targetLabel} is related (unconfirmed) to ${sourceRef} (${changePhrase}, depth ${params.depth}, via inferred/heuristic link ${via}${location}).`;
  }

  return `${params.targetLabel} may be affected: it depends on ${sourceRef} (${changePhrase}, depth ${params.depth}, via ${via}${location}).`;
}

export function computeReviewPriority(
  summary: Omit<ImpactSummary, 'priorityFactors' | 'priorityScore' | 'formula'>,
): {
  priority: ImpactReviewPriority;
  priorityScore: number;
  priorityFactors: PriorityFactor[];
  formula: string;
} {
  const factors: PriorityFactor[] = [
    {
      label: 'Potential behavioral impacts',
      weight: 4,
      count: summary.behavioral,
      contribution: summary.behavioral * 4,
    },
    {
      label: 'Verified failing CI checks',
      weight: 5,
      count: summary.verifiedFailingTests,
      contribution: summary.verifiedFailingTests * 5,
    },
    {
      label: 'Affected API routes',
      weight: 3,
      count: summary.affectedRoutes,
      contribution: summary.affectedRoutes * 3,
    },
    {
      label: 'Affected data models',
      weight: 3,
      count: summary.affectedDataModels,
      contribution: summary.affectedDataModels * 3,
    },
    {
      label: 'Direct dependents',
      weight: 2,
      count: summary.direct,
      contribution: summary.direct * 2,
    },
    {
      label: 'Indirect dependents',
      weight: 1,
      count: summary.indirect,
      contribution: summary.indirect * 1,
    },
    {
      label: 'Unconfirmed / inferred links',
      weight: 1,
      count: summary.unconfirmed,
      contribution: summary.unconfirmed * 1,
    },
  ];

  const score = factors.reduce((acc, f) => acc + f.contribution, 0);
  const priority: ImpactReviewPriority =
    score >= 12 || summary.verifiedFailingTests > 0 || summary.behavioral >= 2
      ? 'high'
      : score >= 4
        ? 'medium'
        : 'low';

  return {
    priority,
    priorityScore: score,
    priorityFactors: factors,
    formula:
      'score = 5×failingCI + 4×behavioral + 3×routes + 3×dataModels + 2×direct + 1×indirect + 1×unconfirmed (high ≥ 12 or ≥2 behavioral or any failing CI; medium ≥ 4; low < 4)',
  };
}

/**
 * Main pure impact analysis engine (SPEC.md §9).
 */
export function analyzeImpact(options: AnalyzeImpactOptions): ImpactAnalysisResult {
  const maxDepth = Math.max(1, Math.min(8, options.maxDepth ?? 4));
  const maxPathsPerNode = options.maxPathsPerNode ?? 3;
  const baseGraph = options.baseGraph;
  const headGraph = options.headGraph ?? options.baseGraph;

  const changedItems = options.changedItems ?? diffSnapshots(baseGraph, headGraph);

  const { addedEdges, removedEdges } = options.headGraph
    ? computeGraphDiff(baseGraph, headGraph)
    : { addedEdges: [], removedEdges: [] };

  const baseNodes = new Map(baseGraph.nodes.map((n) => [n.stableKey, n]));
  const headNodes = new Map(headGraph.nodes.map((n) => [n.stableKey, n]));
  const baseRev = buildReverseAdjacency(baseGraph);
  const headRev = buildReverseAdjacency(headGraph);

  const nonCosmeticChanges = changedItems.filter((c) => c.changeType !== 'cosmetic_only');
  const cosmeticCount = changedItems.length - nonCosmeticChanges.length;

  const impactItems: ImpactItem[] = [];
  let truncatedByDepth = false;
  let truncatedCount = 0;

  // Deduplicate by targetNodeKey keeping strongest finding + shortest depth + up to 3 paths
  interface Aggregated {
    source: ChangedItem;
    sourceNode: ImpactGraphNode | undefined;
    targetNode: ImpactGraphNode | undefined;
    depth: number;
    weakest: EdgeConfidence;
    paths: ImpactPathStep[][];
    behavioral: { rule: string; detail: string } | null;
  }

  const byTarget = new Map<string, Aggregated>();

  for (const changed of nonCosmeticChanges) {
    // Use base graph for removed/renamed symbols and head graph for others (SPEC.md §9 step 3)
    const useBase = changed.changeType === 'removed' || changed.changeType === 'renamed';
    const revAdj = useBase ? baseRev : headRev;
    const nodeMap = useBase ? baseNodes : headNodes;
    const sourceNode = nodeMap.get(changed.nodeKey) ?? baseNodes.get(changed.nodeKey);

    interface QueueEntry {
      key: string;
      depth: number;
      path: ImpactPathStep[];
      weakest: EdgeConfidence;
      visited: Set<string>;
    }

    const queue: QueueEntry[] = [
      {
        key: changed.nodeKey,
        depth: 0,
        path: [],
        weakest: 'resolved',
        visited: new Set([changed.nodeKey]),
      },
    ];

    // Track shortest depth reached per node from this source seed
    const bestDepthForSeed = new Map<string, number>();

    while (queue.length > 0) {
      const current = queue.shift()!;
      const incoming = revAdj.get(current.key) ?? [];

      for (const edge of incoming) {
        const nextKey = edge.sourceKey;
        if (current.visited.has(nextKey)) continue; // Cycle-safe

        const nextDepth = current.depth + 1;
        if (nextDepth > maxDepth) {
          truncatedByDepth = true;
          truncatedCount++;
          continue;
        }

        const prevBest = bestDepthForSeed.get(nextKey);
        if (prevBest !== undefined && nextDepth > prevBest) {
          continue; // Only keep shortest paths
        }

        const step: ImpactPathStep = {
          sourceKey: edge.sourceKey,
          targetKey: edge.targetKey,
          kind: edge.kind,
          confidence: edge.confidence,
          evidenceFilePath: edge.evidenceFilePath,
          startLine: edge.startLine,
          endLine: edge.endLine,
        };
        const nextPath = [...current.path, step];
        const nextWeakest = weakestConfidence(current.weakest, edge.confidence);
        const targetNode = nodeMap.get(nextKey) ?? headNodes.get(nextKey) ?? baseNodes.get(nextKey);

        bestDepthForSeed.set(nextKey, nextDepth);

        const behavioral =
          nextDepth === 1
            ? evaluateBehavioralRule(changed, edge, targetNode, options.signatureDeltaByKey)
            : null;

        const existing = byTarget.get(nextKey);
        if (!existing) {
          byTarget.set(nextKey, {
            source: changed,
            sourceNode,
            targetNode,
            depth: nextDepth,
            weakest: nextWeakest,
            paths: [nextPath],
            behavioral,
          });
        } else {
          if (nextDepth < existing.depth) {
            existing.depth = nextDepth;
            existing.source = changed;
            existing.sourceNode = sourceNode;
            existing.weakest = nextWeakest;
            existing.paths = [nextPath];
            existing.behavioral = behavioral ?? existing.behavioral;
          } else if (nextDepth === existing.depth) {
            if (existing.paths.length < maxPathsPerNode) {
              const sig = nextPath.map((s) => `${s.sourceKey}-${s.kind}-${s.targetKey}`).join('|');
              const dup = existing.paths.some(
                (p) => p.map((s) => `${s.sourceKey}-${s.kind}-${s.targetKey}`).join('|') === sig,
              );
              if (!dup) {
                existing.paths.push(nextPath);
              }
            }
            if (behavioral && !existing.behavioral) {
              existing.behavioral = behavioral;
            }
          }
        }

        const nextVisited = new Set(current.visited);
        nextVisited.add(nextKey);
        queue.push({
          key: nextKey,
          depth: nextDepth,
          path: nextPath,
          weakest: nextWeakest,
          visited: nextVisited,
        });
      }
    }
  }

  for (const [targetKey, agg] of byTarget) {
    // Do not include changed seed nodes as impacted by themselves
    if (nonCosmeticChanges.some((c) => c.nodeKey === targetKey)) continue;

    const firstPath = agg.paths[0]!;
    const firstStep = firstPath[0]!;
    const edgeKinds = firstPath.map((s) => s.kind);

    let findingType: ImpactFindingType;
    if (agg.weakest === 'heuristic' || agg.weakest === 'ai_inferred') {
      findingType = 'inferred';
    } else if (agg.behavioral) {
      findingType = 'potential_behavioral';
    } else if (agg.weakest === 'human_confirmed') {
      findingType = 'user_confirmed';
    } else {
      findingType = 'confirmed_structural';
    }

    const targetLabel = agg.targetNode?.label ?? agg.targetNode?.symbolName ?? targetKey;
    const sourceLabel = agg.source.symbolName ?? agg.sourceNode?.label ?? agg.source.nodeKey;

    impactItems.push({
      sourceNodeKey: agg.source.nodeKey,
      sourceFilePath: agg.source.filePath ?? agg.sourceNode?.filePath ?? null,
      sourceSymbolName: agg.source.symbolName,
      targetNodeKey: targetKey,
      targetFilePath: agg.targetNode?.filePath ?? null,
      targetSymbolName: agg.targetNode?.symbolName ?? agg.targetNode?.label ?? null,
      targetKind: agg.targetNode?.kind ?? 'symbol',
      targetLayer: agg.targetNode?.layer ?? 'unknown',
      changeType: agg.source.changeType,
      findingType,
      confidence: agg.weakest,
      depth: agg.depth,
      edgeKinds,
      paths: agg.paths,
      reason: buildPlainReason({
        targetLabel,
        sourceLabel,
        sourceFile: agg.source.filePath ?? agg.sourceNode?.filePath ?? null,
        changeType: agg.source.changeType,
        findingType,
        edgeKinds,
        firstEdge: firstStep,
        behavioralDetail: agg.behavioral?.detail ?? null,
        depth: agg.depth,
      }),
      behavioralRule: agg.behavioral?.rule ?? null,
      evidence: {
        evidenceFilePath: firstStep.evidenceFilePath,
        startLine: firstStep.startLine,
        endLine: firstStep.endLine,
      },
    });
  }

  // Attach verified failing CI test results without claiming causation
  const ciFailures = options.ciFailures ?? [];
  for (const ci of ciFailures) {
    impactItems.push({
      sourceNodeKey: changedItems[0]?.nodeKey ?? 'ci',
      sourceFilePath: changedItems[0]?.filePath ?? null,
      sourceSymbolName: changedItems[0]?.symbolName ?? null,
      targetNodeKey: `ci:${ci.checkName}:${ci.testFilePath ?? 'unknown'}`,
      targetFilePath: ci.testFilePath,
      targetSymbolName: ci.checkName,
      targetKind: 'test',
      targetLayer: 'test',
      changeType: changedItems[0]?.changeType ?? 'body_changed',
      findingType: 'verified_failing_test',
      confidence: 'resolved',
      depth: 1,
      edgeKinds: ['ci_check'],
      paths: [],
      reason: `${ci.checkName} reported a failure at this commit${ci.testFilePath ? ` (${ci.testFilePath})` : ''}: ${ci.message}. This does not prove the change caused it.`,
      behavioralRule: null,
      evidence: {
        checkName: ci.checkName,
        ...(ci.annotation ?? {}),
      },
    });
  }

  // Sort deterministically: failing CI -> behavioral -> direct -> indirect -> inferred
  const findingOrder: Record<ImpactFindingType, number> = {
    verified_failing_test: 0,
    potential_behavioral: 1,
    confirmed_structural: 2,
    user_confirmed: 3,
    inferred: 4,
  };
  impactItems.sort((a, b) => {
    const fDiff = findingOrder[a.findingType] - findingOrder[b.findingType];
    if (fDiff !== 0) return fDiff;
    if (a.depth !== b.depth) return a.depth - b.depth;
    return a.targetNodeKey.localeCompare(b.targetNodeKey);
  });

  const changedFileSet = new Set(
    nonCosmeticChanges.map((c) => c.filePath).filter((p): p is string => Boolean(p)),
  );

  const baseSummary = {
    changedFiles: changedFileSet.size,
    changedSymbols: nonCosmeticChanges.length,
    cosmeticOnly: cosmeticCount,
    direct: impactItems.filter((i) => i.depth === 1 && i.findingType !== 'verified_failing_test')
      .length,
    indirect: impactItems.filter((i) => i.depth > 1 && i.findingType !== 'verified_failing_test')
      .length,
    unconfirmed: impactItems.filter((i) => i.findingType === 'inferred').length,
    userConfirmed: impactItems.filter((i) => i.findingType === 'user_confirmed').length,
    behavioral: impactItems.filter((i) => i.findingType === 'potential_behavioral').length,
    verifiedFailingTests: impactItems.filter((i) => i.findingType === 'verified_failing_test')
      .length,
    affectedRoutes: impactItems.filter((i) => i.targetKind === 'route' || i.targetLayer === 'api')
      .length,
    affectedComponents: impactItems.filter((i) => i.targetLayer === 'ui').length,
    affectedServices: impactItems.filter((i) => i.targetLayer === 'service').length,
    affectedDataModels: impactItems.filter(
      (i) => i.targetKind === 'data_model' || i.targetLayer === 'data',
    ).length,
    affectedTests: impactItems.filter((i) => i.targetKind === 'test' || i.targetLayer === 'test')
      .length,
  };

  const priorityMeta = computeReviewPriority(baseSummary);

  return {
    changedItems,
    impactItems,
    summary: {
      ...baseSummary,
      priorityFactors: priorityMeta.priorityFactors,
      priorityScore: priorityMeta.priorityScore,
      formula: priorityMeta.formula,
    },
    limits: {
      maxDepth,
      truncatedByDepth,
      truncatedCount,
      unresolvedItems: options.unresolvedItems ?? [],
      ciStatus: ciFailures.length > 0 ? 'verified' : 'not_verified',
      ciNote:
        ciFailures.length > 0
          ? 'CI check failures were reported by GitHub at this commit. Ripplecite never runs tests and does not prove causation.'
          : 'Not verified — no CI check run data was recorded for this commit. Ripplecite never runs tests.',
    },
    priority: priorityMeta.priority,
    addedEdges,
    removedEdges,
  };
}

export function renderImpactReportMarkdown(params: {
  title: string;
  priority: ImpactReviewPriority;
  summary: ImpactSummary;
  limits: ImpactLimits;
  changedItems: ChangedItem[];
  impactItems: ImpactItem[];
}): string {
  const lines: string[] = [
    `# ${params.title}`,
    '',
    `**Review Priority:** \`${params.priority.toUpperCase()}\` (score: ${params.summary.priorityScore})`,
    `> Formula: ${params.summary.formula}`,
    '',
    '## Summary',
    '',
    `- Changed files: ${params.summary.changedFiles}`,
    `- Changed symbols: ${params.summary.changedSymbols} (cosmetic only skipped: ${params.summary.cosmeticOnly})`,
    `- Direct dependents: ${params.summary.direct}`,
    `- Indirect dependents: ${params.summary.indirect}`,
    `- Potential behavioral: ${params.summary.behavioral}`,
    `- User-confirmed: ${params.summary.userConfirmed}`,
    `- Inferred / unconfirmed: ${params.summary.unconfirmed}`,
    `- Verified failing CI checks: ${params.summary.verifiedFailingTests}`,
    '',
    '## Changed Symbols',
    '',
  ];

  if (params.changedItems.length === 0) {
    lines.push('_No changed symbols recorded._');
  } else {
    for (const c of params.changedItems) {
      lines.push(`- \`${c.nodeKey}\` — **${c.changeType}**${c.filePath ? ` (${c.filePath})` : ''}`);
    }
  }

  lines.push('', '## Impact Findings', '');
  if (params.impactItems.length === 0) {
    lines.push('_No impacted dependents detected within the analyzed graph._');
  } else {
    for (const item of params.impactItems) {
      lines.push(
        `- **[${item.findingType}]** \`${item.targetNodeKey}\` (depth ${item.depth}, confidence: \`${item.confidence}\`)`,
      );
      lines.push(`  - ${item.reason}`);
    }
  }

  lines.push('', '## Analysis Limits', '');
  lines.push(`- Max traversal depth: ${params.limits.maxDepth}`);
  lines.push(
    `- Truncated by depth: ${params.limits.truncatedByDepth ? `yes (${params.limits.truncatedCount} edges cut off)` : 'no'}`,
  );
  lines.push(`- CI verification: ${params.limits.ciStatus} — ${params.limits.ciNote}`);
  if (params.limits.unresolvedItems.length > 0) {
    lines.push('- Unresolved items:');
    for (const u of params.limits.unresolvedItems) {
      lines.push(`  - ${u}`);
    }
  }

  return lines.join('\n');
}
