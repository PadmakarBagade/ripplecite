import type {
  FileDetailResponse,
  FileTreeResponse,
  GraphEdgeDto,
  GraphNodeDto,
  GraphResponse,
  GraphView,
  NodeDetailResponse,
  SearchResponse,
  ShortestPathResponse,
  SymbolEntry,
} from '@ripplecite/shared';
import type { GraphRepository } from './repository.js';

export const DEFAULT_NODE_BUDGET = 300;
export const DEFAULT_EDGE_BUDGET = 600;

export interface GraphQueryOptions {
  view: GraphView;
  focus?: string | undefined;
  depth?: number | undefined;
  edgeKind?: string | undefined;
  layer?: string | undefined;
  confidence?: string | undefined;
  budgetNodes?: number | undefined;
  budgetEdges?: number | undefined;
}

const VIEW_EMPTY_REASONS: Record<GraphView, string> = {
  overview: 'No modules or architectural layers were extracted for this snapshot.',
  files: 'No file import or test dependencies were found in this snapshot.',
  calls: 'No resolved or heuristic function call edges were found in this snapshot.',
  modules: 'No cross-folder module dependencies were found in this snapshot.',
  api_flow:
    'No HTTP routes or route handlers were detected in this snapshot (supports Express, Next.js, FastAPI, Flask).',
  data_models: 'No data models were detected in this snapshot (supports Prisma and SQLAlchemy).',
};

function matchesFilter(node: GraphNodeDto, opts: GraphQueryOptions): boolean {
  if (opts.layer && opts.layer !== 'all' && node.layer !== opts.layer) return false;
  return true;
}

function edgeMatchesFilter(edge: GraphEdgeDto, opts: GraphQueryOptions): boolean {
  if (opts.edgeKind && opts.edgeKind !== 'all' && edge.kind !== opts.edgeKind) return false;
  if (opts.confidence && opts.confidence !== 'all' && edge.confidence !== opts.confidence) {
    return false;
  }
  return true;
}

function filterByView(
  view: GraphView,
  allNodes: GraphNodeDto[],
  allEdges: GraphEdgeDto[],
): { nodes: GraphNodeDto[]; edges: GraphEdgeDto[] } {
  const nodeById = new Map(allNodes.map((n) => [n.id, n]));

  if (view === 'overview' || view === 'modules') {
    // Aggregate files by top folder (or layer for overview)
    const groupKey = (n: GraphNodeDto) => {
      if (n.kind === 'data_model') return 'data_models';
      if (n.kind === 'route') return 'api_routes';
      if (n.kind === 'config_key') return 'config';
      if (!n.filePath) return n.layer;
      const parts = n.filePath.split('/');
      return view === 'overview'
        ? n.layer
        : parts.length > 1
          ? parts.slice(0, 2).join('/')
          : parts[0]!;
    };

    const groupNodes = new Map<string, GraphNodeDto>();
    const nodeToGroup = new Map<string, string>();
    for (const n of allNodes) {
      if (n.kind === 'external_package') continue;
      const g = groupKey(n);
      nodeToGroup.set(n.id, g);
      if (!groupNodes.has(g)) {
        groupNodes.set(g, {
          id: `group:${g}`,
          stableKey: `module:${g}:${g}`,
          kind: 'module',
          label: g,
          layer: n.layer,
          layerConfidence: n.layerConfidence,
          fileId: null,
          filePath: null,
          symbolId: null,
          metadata: { memberCount: 0 },
        });
      }
      const grp = groupNodes.get(g)!;
      const count = ((grp.metadata?.memberCount as number) ?? 0) + 1;
      grp.metadata = { ...grp.metadata, memberCount: count };
    }

    const aggEdges = new Map<string, GraphEdgeDto>();
    for (const e of allEdges) {
      if (e.kind === 'contains' || e.kind === 'depends_on_package') continue;
      const sg = nodeToGroup.get(e.sourceId);
      const tg = nodeToGroup.get(e.targetId);
      if (!sg || !tg || sg === tg) continue;
      const aggKey = `${sg}->${tg}:${e.kind}`;
      const existing = aggEdges.get(aggKey);
      if (existing) {
        existing.count = (existing.count ?? 1) + 1;
      } else {
        aggEdges.set(aggKey, {
          id: `agg:${aggKey}`,
          sourceId: `group:${sg}`,
          targetId: `group:${tg}`,
          kind: e.kind,
          confidence: e.confidence,
          extractor: e.extractor,
          evidenceFilePath: e.evidenceFilePath,
          startLine: e.startLine,
          endLine: e.endLine,
          reason: `${sg} -> ${tg} (${e.kind})`,
          count: 1,
        });
      }
    }

    return {
      nodes: [...groupNodes.values()],
      edges: [...aggEdges.values()],
    };
  }

  if (view === 'files') {
    const fileNodes = allNodes.filter((n) => n.kind === 'file');
    const fileIds = new Set(fileNodes.map((n) => n.id));
    const fileEdges = allEdges.filter(
      (e) =>
        (e.kind === 'imports' || e.kind === 're_exports' || e.kind === 'tests') &&
        fileIds.has(e.sourceId) &&
        fileIds.has(e.targetId),
    );
    return { nodes: fileNodes, edges: fileEdges };
  }

  if (view === 'calls') {
    const callEdges = allEdges.filter(
      (e) =>
        e.kind === 'calls' ||
        e.kind === 'renders' ||
        e.kind === 'extends' ||
        e.kind === 'implements',
    );
    const activeIds = new Set<string>();
    for (const e of callEdges) {
      activeIds.add(e.sourceId);
      activeIds.add(e.targetId);
    }
    return {
      nodes: allNodes.filter((n) => activeIds.has(n.id)),
      edges: callEdges,
    };
  }

  if (view === 'api_flow') {
    const flowKinds = new Set([
      'requests_route',
      'handles_route',
      'calls',
      'reads_model',
      'writes_model',
    ]);
    const seedIds = new Set(allNodes.filter((n) => n.kind === 'route').map((n) => n.id));
    if (seedIds.size === 0) return { nodes: [], edges: [] };

    const activeIds = new Set(seedIds);
    const flowEdges: GraphEdgeDto[] = [];
    // Collect 2 hops around routes in either direction
    for (let hop = 0; hop < 2; hop += 1) {
      for (const e of allEdges) {
        if (!flowKinds.has(e.kind)) continue;
        if (activeIds.has(e.sourceId) || activeIds.has(e.targetId)) {
          if (nodeById.has(e.sourceId) && nodeById.has(e.targetId)) {
            flowEdges.push(e);
            activeIds.add(e.sourceId);
            activeIds.add(e.targetId);
          }
        }
      }
    }
    const dedupEdges = [...new Map(flowEdges.map((e) => [e.id, e])).values()];
    return {
      nodes: allNodes.filter((n) => activeIds.has(n.id)),
      edges: dedupEdges,
    };
  }

  // data_models
  const modelIds = new Set(allNodes.filter((n) => n.kind === 'data_model').map((n) => n.id));
  if (modelIds.size === 0) return { nodes: [], edges: [] };
  const modelEdges = allEdges.filter(
    (e) =>
      (e.kind === 'relates_model' || e.kind === 'reads_model' || e.kind === 'writes_model') &&
      (modelIds.has(e.sourceId) || modelIds.has(e.targetId)),
  );
  const activeIds = new Set(modelIds);
  for (const e of modelEdges) {
    activeIds.add(e.sourceId);
    activeIds.add(e.targetId);
  }
  return {
    nodes: allNodes.filter((n) => activeIds.has(n.id)),
    edges: modelEdges,
  };
}

export interface GraphService {
  getGraph(
    userId: string,
    repositoryId: string,
    options: GraphQueryOptions,
  ): Promise<GraphResponse | null>;
  getNodeDetail(
    userId: string,
    repositoryId: string,
    nodeId: string,
  ): Promise<NodeDetailResponse | null>;
  getShortestPath(
    userId: string,
    repositoryId: string,
    fromId: string,
    toId: string,
  ): Promise<ShortestPathResponse | null>;
  getFileTree(userId: string, repositoryId: string): Promise<FileTreeResponse | null>;
  getFileDetail(
    userId: string,
    repositoryId: string,
    fileId: string,
  ): Promise<FileDetailResponse | null>;
  listSymbols(userId: string, repositoryId: string, query?: string): Promise<SymbolEntry[] | null>;
  search(userId: string, repositoryId: string, query: string): Promise<SearchResponse | null>;
}

export function createGraphService(repo: GraphRepository): GraphService {
  return {
    async getGraph(userId, repositoryId, options) {
      const snapshotId = await repo.getCurrentSnapshotIdForUser(userId, repositoryId);
      if (!snapshotId) return null;

      const data = await repo.getSnapshotGraph(snapshotId);
      const raw = filterByView(options.view, data.nodes, data.edges);

      let nodes = raw.nodes.filter((n) => matchesFilter(n, options));
      let nodeIdSet = new Set(nodes.map((n) => n.id));
      let edges = raw.edges.filter(
        (e) =>
          edgeMatchesFilter(e, options) && nodeIdSet.has(e.sourceId) && nodeIdSet.has(e.targetId),
      );

      // Focus neighborhood BFS with depth control
      if (options.focus && nodeIdSet.has(options.focus)) {
        const maxDepth = Math.min(Math.max(options.depth ?? 2, 1), 6);
        const adj = new Map<string, string[]>();
        for (const e of edges) {
          adj.set(e.sourceId, [...(adj.get(e.sourceId) ?? []), e.targetId]);
          adj.set(e.targetId, [...(adj.get(e.targetId) ?? []), e.sourceId]);
        }
        const visited = new Set<string>([options.focus]);
        const queue: Array<{ id: string; depth: number }> = [{ id: options.focus, depth: 0 }];
        while (queue.length > 0) {
          const curr = queue.shift()!;
          if (curr.depth >= maxDepth) continue;
          for (const next of adj.get(curr.id) ?? []) {
            if (!visited.has(next)) {
              visited.add(next);
              queue.push({ id: next, depth: curr.depth + 1 });
            }
          }
        }
        nodes = nodes.filter((n) => visited.has(n.id));
        nodeIdSet = new Set(nodes.map((n) => n.id));
        edges = edges.filter((e) => nodeIdSet.has(e.sourceId) && nodeIdSet.has(e.targetId));
      }

      const totalNodes = nodes.length;
      const totalEdges = edges.length;
      const budgetNodes = Math.min(Math.max(options.budgetNodes ?? DEFAULT_NODE_BUDGET, 10), 500);
      const budgetEdges = Math.min(Math.max(options.budgetEdges ?? DEFAULT_EDGE_BUDGET, 10), 1000);

      const budgetedNodes = nodes.slice(0, budgetNodes);
      const keptIds = new Set(budgetedNodes.map((n) => n.id));
      const budgetedEdges = edges
        .filter((e) => keptIds.has(e.sourceId) && keptIds.has(e.targetId))
        .slice(0, budgetEdges);

      return {
        view: options.view,
        snapshotId,
        nodes: budgetedNodes,
        edges: budgetedEdges,
        totalNodes,
        totalEdges,
        hiddenNodes: Math.max(0, totalNodes - budgetedNodes.length),
        hiddenEdges: Math.max(0, totalEdges - budgetedEdges.length),
        emptyReason: budgetedNodes.length === 0 ? VIEW_EMPTY_REASONS[options.view] : null,
      };
    },

    async getNodeDetail(userId, repositoryId, nodeId) {
      const snapshotId = await repo.getCurrentSnapshotIdForUser(userId, repositoryId);
      if (!snapshotId) return null;
      const data = await repo.getSnapshotGraph(snapshotId);
      const nodeById = new Map(data.nodes.map((n) => [n.id, n]));
      const node = nodeById.get(nodeId);
      if (!node) return null;

      const incoming = data.edges
        .filter((e) => e.targetId === nodeId && nodeById.has(e.sourceId))
        .map((e) => ({ ...e, otherNode: nodeById.get(e.sourceId)! }));
      const outgoing = data.edges
        .filter((e) => e.sourceId === nodeId && nodeById.has(e.targetId))
        .map((e) => ({ ...e, otherNode: nodeById.get(e.targetId)! }));

      return { node, incoming, outgoing };
    },

    async getShortestPath(userId, repositoryId, fromId, toId) {
      const snapshotId = await repo.getCurrentSnapshotIdForUser(userId, repositoryId);
      if (!snapshotId) return null;
      const data = await repo.getSnapshotGraph(snapshotId);
      const nodeById = new Map(data.nodes.map((n) => [n.id, n]));
      if (!nodeById.has(fromId) || !nodeById.has(toId)) {
        return { found: false, nodes: [], edges: [] };
      }
      if (fromId === toId) {
        return { found: true, nodes: [nodeById.get(fromId)!], edges: [] };
      }

      const adj = new Map<string, Array<{ next: string; edge: GraphEdgeDto }>>();
      for (const e of data.edges) {
        adj.set(e.sourceId, [...(adj.get(e.sourceId) ?? []), { next: e.targetId, edge: e }]);
      }

      const visited = new Set<string>([fromId]);
      const parent = new Map<string, { prev: string; edge: GraphEdgeDto }>();
      const queue: string[] = [fromId];
      let found = false;

      while (queue.length > 0) {
        const curr = queue.shift()!;
        if (curr === toId) {
          found = true;
          break;
        }
        for (const step of adj.get(curr) ?? []) {
          if (!visited.has(step.next)) {
            visited.add(step.next);
            parent.set(step.next, { prev: curr, edge: step.edge });
            queue.push(step.next);
          }
        }
      }

      if (!found) {
        return { found: false, nodes: [], edges: [] };
      }

      const pathNodes: GraphNodeDto[] = [];
      const pathEdges: GraphEdgeDto[] = [];
      let cursor: string | undefined = toId;
      while (cursor) {
        const node = nodeById.get(cursor);
        if (node) pathNodes.unshift(node);
        const step = parent.get(cursor);
        if (step) {
          pathEdges.unshift(step.edge);
          cursor = step.prev;
        } else {
          cursor = undefined;
        }
      }

      return { found: true, nodes: pathNodes, edges: pathEdges };
    },

    async getFileTree(userId, repositoryId) {
      const snapshotId = await repo.getCurrentSnapshotIdForUser(userId, repositoryId);
      if (!snapshotId) return null;
      const items = await repo.listFiles(snapshotId);
      return { snapshotId, items };
    },

    async getFileDetail(userId, repositoryId, fileId) {
      const snapshotId = await repo.getCurrentSnapshotIdForUser(userId, repositoryId);
      if (!snapshotId) return null;
      const fileData = await repo.getFileWithContent(snapshotId, fileId);
      if (!fileData) return null;
      const fileSymbols = await repo.listSymbols(snapshotId, fileId);
      const graphData = await repo.getSnapshotGraph(snapshotId);
      const nodeById = new Map(graphData.nodes.map((n) => [n.id, n]));
      const fileNode = graphData.nodes.find((n) => n.kind === 'file' && n.fileId === fileId);

      const incoming = fileNode
        ? graphData.edges
            .filter(
              (e) =>
                e.targetId === fileNode.id && e.kind !== 'contains' && nodeById.has(e.sourceId),
            )
            .map((e) => ({ ...e, otherNode: nodeById.get(e.sourceId)! }))
        : [];
      const outgoing = fileNode
        ? graphData.edges
            .filter(
              (e) =>
                e.sourceId === fileNode.id && e.kind !== 'contains' && nodeById.has(e.targetId),
            )
            .map((e) => ({ ...e, otherNode: nodeById.get(e.targetId)! }))
        : [];

      return {
        file: fileData.file,
        content: fileData.content,
        symbols: fileSymbols,
        incoming,
        outgoing,
      };
    },

    async listSymbols(userId, repositoryId, query) {
      const snapshotId = await repo.getCurrentSnapshotIdForUser(userId, repositoryId);
      if (!snapshotId) return null;
      const all = await repo.listSymbols(snapshotId);
      const q = query?.trim().toLowerCase();
      if (!q) return all;
      return all.filter(
        (s) => s.name.toLowerCase().includes(q) || s.filePath.toLowerCase().includes(q),
      );
    },

    async search(userId, repositoryId, query) {
      const snapshotId = await repo.getCurrentSnapshotIdForUser(userId, repositoryId);
      if (!snapshotId) return null;
      const q = query.trim().toLowerCase();
      const [allFiles, allSymbols] = await Promise.all([
        repo.listFiles(snapshotId),
        repo.listSymbols(snapshotId),
      ]);
      if (!q) {
        return { files: allFiles.slice(0, 25), symbols: allSymbols.slice(0, 25) };
      }
      return {
        files: allFiles.filter((f) => f.path.toLowerCase().includes(q)).slice(0, 50),
        symbols: allSymbols
          .filter((s) => s.name.toLowerCase().includes(q) || s.filePath.toLowerCase().includes(q))
          .slice(0, 50),
      };
    },
  };
}
