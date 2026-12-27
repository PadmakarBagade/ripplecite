import ELK from 'elkjs/lib/elk.bundled.js';

export interface ElkLayoutInput {
  nodes: Array<{ id: string; width: number; height: number }>;
  edges: Array<{ id: string; source: string; target: string }>;
  direction?: 'RIGHT' | 'DOWN';
}

export interface ElkLayoutOutput {
  positions: Record<string, { x: number; y: number }>;
}

const elk = new ELK();

self.onmessage = async (event: MessageEvent<ElkLayoutInput>) => {
  const { nodes, edges, direction = 'RIGHT' } = event.data;
  try {
    const layout = await elk.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': direction,
        'elk.spacing.nodeNode': '40',
        'elk.layered.spacing.nodeNodeBetweenLayers': '80',
      },
      children: nodes.map((n) => ({ id: n.id, width: n.width, height: n.height })),
      edges: edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
    });

    const positions: Record<string, { x: number; y: number }> = {};
    for (const child of layout.children ?? []) {
      positions[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
    }
    self.postMessage({ positions } satisfies ElkLayoutOutput);
  } catch {
    // Fallback deterministic grid if ELK fails
    const positions: Record<string, { x: number; y: number }> = {};
    const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
    nodes.forEach((n, idx) => {
      positions[n.id] = {
        x: (idx % cols) * 240,
        y: Math.floor(idx / cols) * 100,
      };
    });
    self.postMessage({ positions } satisfies ElkLayoutOutput);
  }
};
