import type { GraphEdgeDto, GraphNodeDto } from '@ripplecite/shared';

function safeId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_]/g, '_');
}

function escapeLabel(raw: string): string {
  return raw.replace(/"/g, "'");
}

export function exportGraphAsMermaid(
  nodes: readonly GraphNodeDto[],
  edges: readonly GraphEdgeDto[],
): string {
  const lines: string[] = ['flowchart LR'];
  for (const n of nodes) {
    lines.push(`  ${safeId(n.id)}["${escapeLabel(n.label)}"]`);
  }
  for (const e of edges) {
    const label = e.count && e.count > 1 ? `${e.kind} (${e.count})` : e.kind;
    lines.push(`  ${safeId(e.sourceId)} -->|"${escapeLabel(label)}"| ${safeId(e.targetId)}`);
  }
  return lines.join('\n');
}

export function exportGraphAsSvg(
  nodes: readonly GraphNodeDto[],
  edges: readonly GraphEdgeDto[],
  positions: Record<string, { x: number; y: number }>,
): string {
  let maxX = 400;
  let maxY = 240;
  for (const n of nodes) {
    const p = positions[n.id] ?? { x: 0, y: 0 };
    maxX = Math.max(maxX, p.x + 220);
    maxY = Math.max(maxY, p.y + 80);
  }

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX + 40}" height="${maxY + 40}" viewBox="0 0 ${maxX + 40} ${maxY + 40}">`,
    `<rect width="100%" height="100%" fill="#0B0D14" />`,
  ];

  for (const e of edges) {
    const sp = positions[e.sourceId];
    const tp = positions[e.targetId];
    if (!sp || !tp) continue;
    const stroke =
      e.confidence === 'human_confirmed'
        ? '#34D399'
        : e.confidence === 'heuristic'
          ? '#F59E0B'
          : e.confidence === 'ai_inferred'
            ? '#C4B5FD'
            : '#94A3B8';
    const dash =
      e.confidence === 'heuristic'
        ? ' stroke-dasharray="6 3"'
        : e.confidence === 'ai_inferred'
          ? ' stroke-dasharray="2 4"'
          : '';
    parts.push(
      `<line x1="${sp.x + 190}" y1="${sp.y + 28}" x2="${tp.x + 10}" y2="${tp.y + 28}" stroke="${stroke}" stroke-width="1.5"${dash} />`,
    );
  }

  for (const n of nodes) {
    const p = positions[n.id] ?? { x: 0, y: 0 };
    parts.push(
      `<g transform="translate(${p.x + 20},${p.y + 20})">`,
      `<rect width="180" height="44" rx="6" fill="#151A29" stroke="#252C40" />`,
      `<text x="10" y="20" fill="#F8FAFC" font-family="monospace" font-size="11">${escapeLabel(n.label).slice(0, 24)}</text>`,
      `<text x="10" y="34" fill="#94A3B8" font-family="sans-serif" font-size="9">${escapeLabel(n.kind)} · ${escapeLabel(n.layer)}</text>`,
      `</g>`,
    );
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
