import { memo, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  graphResponseSchema,
  type GraphEdgeDto,
  type GraphNodeDto,
  type GraphResponse,
  type GraphView,
} from '@ripplecite/shared';
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Download, Network, Search } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { EvidencePanel } from '../components/EvidencePanel';
import { GraphCanvas } from '../components/GraphCanvas';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { ApiError, apiFetch } from '../lib/api-client';
import {
  downloadTextFile,
  exportGraphAsMermaid,
  exportGraphAsPng,
  exportGraphAsSvg,
} from '../lib/graph-export';
import { toast } from '../stores/toast-store';

const VIEW_OPTIONS: Array<{ id: GraphView; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'files', label: 'Files' },
  { id: 'calls', label: 'Calls' },
  { id: 'modules', label: 'Modules' },
  { id: 'api_flow', label: 'API Flow' },
  { id: 'data_models', label: 'Data Models' },
];

type FlowNodeData = {
  label: string;
  kind: string;
  layer: string;
  memberCount?: number | undefined;
  selected?: boolean | undefined;
  dimmed?: boolean | undefined;
};

const GraphNodeCard = memo(function GraphNodeCard({ data }: NodeProps<Node<FlowNodeData>>) {
  return (
    <div
      className={[
        'w-[184px] rounded-[var(--radius-control)] border bg-card px-3 py-2 text-left transition-opacity duration-150',
        data.selected ? 'border-brand' : 'border-border',
        data.dimmed ? 'opacity-30' : 'opacity-100',
      ].join(' ')}
    >
      <Handle type="target" position={Position.Left} className="!bg-border-strong" />
      <div className="truncate font-mono text-xs font-medium text-foreground">{data.label}</div>
      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate">{data.kind}</span>
        <span className="rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px]">
          {data.layer}
        </span>
      </div>
      {data.memberCount !== undefined && data.memberCount > 0 && (
        <div className="mt-1 font-mono text-[10px] text-muted-foreground">
          {data.memberCount} items
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!bg-border-strong" />
    </div>
  );
});

const nodeTypes = { rcNode: GraphNodeCard };

function edgeStroke(confidence: GraphEdgeDto['confidence']): {
  stroke: string;
  strokeDasharray?: string;
} {
  if (confidence === 'human_confirmed') return { stroke: 'var(--rc-success)' };
  if (confidence === 'heuristic') return { stroke: 'var(--rc-warning)', strokeDasharray: '6 3' };
  if (confidence === 'ai_inferred')
    return { stroke: 'var(--rc-brand-text)', strokeDasharray: '2 4' };
  return { stroke: 'var(--rc-text-muted)' };
}

export function RepoMapPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const view = (searchParams.get('view') as GraphView) || 'overview';
  const layer = searchParams.get('layer') || 'all';
  const confidence = searchParams.get('confidence') || 'all';
  const focus = searchParams.get('focus') || '';
  const depth = Number(searchParams.get('depth') || '2');

  const [search, setSearch] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const graphQuery = useQuery<GraphResponse>({
    queryKey: ['repo-graph', id, view, layer, confidence, focus, depth],
    queryFn: async () => {
      const qs = new URLSearchParams({ view, depth: String(depth) });
      if (layer !== 'all') qs.set('layer', layer);
      if (confidence !== 'all') qs.set('confidence', confidence);
      if (focus) qs.set('focus', focus);
      return graphResponseSchema.parse(
        await apiFetch<unknown>(`/api/v1/repositories/${id}/graph?${qs.toString()}`),
      );
    },
    enabled: Boolean(id),
    retry: false,
  });

  const graph = graphQuery.data;

  // Compute layout in ELK web worker off the main thread (SPEC §8).
  useEffect(() => {
    if (!graph || graph.nodes.length === 0) return;

    let cancelled = false;
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('../workers/elk-layout.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (
        event: MessageEvent<{ positions: Record<string, { x: number; y: number }> }>,
      ) => {
        if (!cancelled) {
          setPositions(event.data.positions);
        }
        worker?.terminate();
      };
      worker.postMessage({
        nodes: graph.nodes.map((n) => ({ id: n.id, width: 184, height: 56 })),
        edges: graph.edges.map((e) => ({ id: e.id, source: e.sourceId, target: e.targetId })),
        direction: 'RIGHT',
      });
    } catch {
      // flowNodes already falls back to deterministic grid positions when positions[n.id] is unset.
    }

    return () => {
      cancelled = true;
      worker?.terminate();
    };
  }, [graph]);

  const filteredNodeIds = useMemo(() => {
    if (!graph) return new Set<string>();
    const q = search.trim().toLowerCase();
    if (!q) return new Set(graph.nodes.map((n) => n.id));
    return new Set(
      graph.nodes
        .filter((n) => n.label.toLowerCase().includes(q) || n.filePath?.toLowerCase().includes(q))
        .map((n) => n.id),
    );
  }, [graph, search]);

  const neighborIds = useMemo(() => {
    const out = new Set<string>();
    if (!selectedNodeId || !graph) return out;
    out.add(selectedNodeId);
    for (const e of graph.edges) {
      if (e.sourceId === selectedNodeId) out.add(e.targetId);
      if (e.targetId === selectedNodeId) out.add(e.sourceId);
    }
    return out;
  }, [graph, selectedNodeId]);

  const flowNodes = useMemo<Array<Node<FlowNodeData>>>(() => {
    if (!graph) return [];
    return graph.nodes.map((n, idx) => {
      const fallback = { x: (idx % 4) * 230, y: Math.floor(idx / 4) * 90 };
      const dimmed =
        (selectedNodeId !== null && !neighborIds.has(n.id)) ||
        (search.trim().length > 0 && !filteredNodeIds.has(n.id));
      return {
        id: n.id,
        type: 'rcNode',
        position: positions[n.id] ?? fallback,
        data: {
          label: n.label,
          kind: n.kind,
          layer: n.layer,
          memberCount: (n.metadata?.memberCount as number | undefined) ?? undefined,
          selected: n.id === selectedNodeId,
          dimmed,
        },
      };
    });
  }, [filteredNodeIds, graph, neighborIds, positions, search, selectedNodeId]);

  const flowEdges = useMemo<Edge[]>(() => {
    if (!graph) return [];
    return graph.edges.map((e) => {
      const style = edgeStroke(e.confidence);
      const isActive =
        e.id === selectedEdgeId || e.sourceId === selectedNodeId || e.targetId === selectedNodeId;
      return {
        id: e.id,
        source: e.sourceId,
        target: e.targetId,
        label: e.count && e.count > 1 ? `${e.kind} (${e.count})` : e.kind,
        animated: false,
        style: {
          ...style,
          strokeWidth: isActive ? 2.5 : 1.5,
          opacity: selectedNodeId && !isActive ? 0.25 : 1,
        },
      };
    });
  }, [graph, selectedEdgeId, selectedNodeId]);

  const nodeById = useMemo(
    () => new Map<string, GraphNodeDto>((graph?.nodes ?? []).map((n) => [n.id, n])),
    [graph],
  );
  const selectedNode = selectedNodeId ? (nodeById.get(selectedNodeId) ?? null) : null;
  const selectedEdge =
    selectedEdgeId && graph ? (graph.edges.find((e) => e.id === selectedEdgeId) ?? null) : null;

  const listColumns = useMemo<DataTableColumn<GraphEdgeDto>[]>(
    () => [
      {
        id: 'source',
        header: 'Source',
        sortValue: (e) => nodeById.get(e.sourceId)?.label ?? e.sourceId,
        cell: (e) => (
          <span className="font-mono text-xs">{nodeById.get(e.sourceId)?.label ?? e.sourceId}</span>
        ),
      },
      {
        id: 'kind',
        header: 'Relation',
        sortValue: (e) => e.kind,
        cell: (e) => (
          <span className="font-mono text-xs text-muted-foreground">
            {e.kind}
            {e.count && e.count > 1 ? ` (${e.count})` : ''}
          </span>
        ),
      },
      {
        id: 'target',
        header: 'Target',
        sortValue: (e) => nodeById.get(e.targetId)?.label ?? e.targetId,
        cell: (e) => (
          <span className="font-mono text-xs">{nodeById.get(e.targetId)?.label ?? e.targetId}</span>
        ),
      },
      {
        id: 'confidence',
        header: 'Confidence',
        cell: (e) => (
          <StatusBadge
            variant={e.confidence === 'human_confirmed' ? 'user_confirmed' : e.confidence}
            label={e.confidence}
          />
        ),
      },
    ],
    [nodeById],
  );

  if (graphQuery.isLoading) {
    return <Skeleton className="h-[460px] w-full" />;
  }

  if (graphQuery.isError) {
    const apiErr = graphQuery.error instanceof ApiError ? graphQuery.error : null;
    return (
      <EmptyState
        icon={<Network className="h-5 w-5" />}
        title={
          apiErr?.status === 404
            ? 'Brain Map requires a published snapshot'
            : 'Could not load graph'
        }
        description={
          apiErr?.status === 404
            ? 'Index this repository from the Summary tab to build its relationship graph.'
            : graphQuery.error instanceof Error
              ? graphQuery.error.message
              : 'Request failed.'
        }
      />
    );
  }

  if (!graph) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {VIEW_OPTIONS.map((opt) => (
          <Button
            key={opt.id}
            type="button"
            size="sm"
            variant={view === opt.id ? 'default' : 'outline'}
            onClick={() => updateParam('view', opt.id)}
          >
            {opt.label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Highlight node…"
            aria-label="Highlight graph node"
            className="h-8 pl-8 text-xs"
          />
        </div>

        <select
          aria-label="Filter by architectural layer"
          value={layer}
          onChange={(e) => updateParam('layer', e.target.value)}
          className="h-8 rounded-[var(--radius-control)] border border-border bg-card px-2.5 text-xs text-foreground"
        >
          <option value="all">All layers</option>
          <option value="ui">UI</option>
          <option value="api">API</option>
          <option value="service">Service</option>
          <option value="data">Data</option>
          <option value="shared">Shared</option>
          <option value="config">Config</option>
          <option value="test">Test</option>
        </select>

        <select
          aria-label="Filter by edge confidence"
          value={confidence}
          onChange={(e) => updateParam('confidence', e.target.value)}
          className="h-8 rounded-[var(--radius-control)] border border-border bg-card px-2.5 text-xs text-foreground"
        >
          <option value="all">All confidence</option>
          <option value="resolved">Resolved</option>
          <option value="human_confirmed">User-confirmed</option>
          <option value="heuristic">Heuristic</option>
          <option value="ai_inferred">AI-inferred</option>
        </select>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            downloadTextFile(
              `ripplecite-${view}.mmd`,
              exportGraphAsMermaid(graph.nodes, graph.edges),
              'text/plain',
            );
            toast({ tone: 'success', title: 'Exported Mermaid diagram' });
          }}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Mermaid</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            downloadTextFile(
              `ripplecite-${view}.svg`,
              exportGraphAsSvg(graph.nodes, graph.edges, positions),
              'image/svg+xml',
            );
            toast({ tone: 'success', title: 'Exported SVG diagram' });
          }}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>SVG</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void exportGraphAsPng(`ripplecite-${view}.png`, graph.nodes, graph.edges, positions)
              .then(() => toast({ tone: 'success', title: 'Exported PNG diagram' }))
              .catch((err: unknown) =>
                toast({
                  tone: 'danger',
                  title: 'PNG export failed',
                  description: err instanceof Error ? err.message : 'Unable to export PNG',
                }),
              );
          }}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>PNG</span>
        </Button>
      </div>

      {graph.emptyReason ? (
        <ErrorState title="Nothing to show in this view" message={graph.emptyReason} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <GraphCanvas
            title={`Brain Map — ${VIEW_OPTIONS.find((v) => v.id === view)?.label ?? view}`}
            hiddenCount={graph.hiddenNodes}
            canvasContent={
              <div className="h-[480px] w-full rounded-[var(--radius-control)] border border-border bg-surface-secondary">
                <ReactFlow
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={nodeTypes}
                  fitView
                  onNodeClick={(_ev, node) => {
                    setSelectedNodeId(node.id);
                    setSelectedEdgeId(null);
                  }}
                  onEdgeClick={(_ev, edge) => {
                    setSelectedEdgeId(edge.id);
                    setSelectedNodeId(null);
                  }}
                  onPaneClick={() => {
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                  }}
                >
                  <Background color="var(--rc-border)" gap={20} />
                  <Controls />
                  <MiniMap pannable zoomable />
                </ReactFlow>
              </div>
            }
            listContent={
              <DataTable
                caption="Graph edges list view"
                columns={listColumns}
                rows={graph.edges}
                rowKey={(e) => e.id}
              />
            }
          />

          <aside className="space-y-4">
            {selectedEdge ? (
              <EvidencePanel
                sourceLabel={nodeById.get(selectedEdge.sourceId)?.label ?? selectedEdge.sourceId}
                targetLabel={nodeById.get(selectedEdge.targetId)?.label ?? selectedEdge.targetId}
                edgeKind={selectedEdge.kind}
                confidence={
                  selectedEdge.confidence === 'human_confirmed'
                    ? 'user_confirmed'
                    : selectedEdge.confidence
                }
                extractor={selectedEdge.extractor}
                reason={selectedEdge.reason}
                evidencePath={selectedEdge.evidenceFilePath ?? 'unknown'}
                startLine={selectedEdge.startLine ?? 1}
                {...(selectedEdge.endLine !== null ? { endLine: selectedEdge.endLine } : {})}
              />
            ) : selectedNode ? (
              <Card>
                <CardHeader>
                  <CardTitle className="font-mono text-sm">{selectedNode.label}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="flex flex-wrap gap-2">
                    <StatusBadge variant="neutral" label={selectedNode.kind} />
                    <StatusBadge variant="brand" label={selectedNode.layer} />
                  </div>
                  {selectedNode.filePath && (
                    <p className="font-mono text-muted-foreground break-all">
                      {selectedNode.filePath}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-2">
                    {selectedNode.fileId && (
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/app/repos/${id}/explorer?file=${selectedNode.fileId}`}>
                          Open in Explorer
                        </Link>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => updateParam('focus', selectedNode.id)}
                    >
                      Focus
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link to={`/app/repos/${id}/impact`}>Analyze impact</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Inspector</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs text-muted-foreground">
                  <p>Select a node or edge to inspect evidence, layer, and actions.</p>
                  <p className="font-mono tabular-nums">
                    Showing {graph.nodes.length}/{graph.totalNodes} nodes · {graph.edges.length}/
                    {graph.totalEdges} edges
                  </p>
                  {focus && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => updateParam('focus', '')}
                    >
                      Clear focus
                    </Button>
                  )}
                </CardContent>
              </Card>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
