import { createHash } from 'node:crypto';
import {
  classifyLayer,
  makeNodeKey,
  type ExtractedSymbol,
  type GraphEdge,
  type GraphNode,
} from './graph.js';

export interface PrismaExtractResult {
  symbols: ExtractedSymbol[];
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export function extractPrismaSchema(filePath: string, content: string): PrismaExtractResult {
  const symbols: ExtractedSymbol[] = [];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const modelNames = new Set<string>();
  const modelBlocks: Array<{ name: string; startLine: number; endLine: number; body: string }> = [];

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const match = line.match(/^\s*model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/);
    if (match && match[1]) {
      const name = match[1];
      const startLine = i + 1;
      let depth = (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
      const bodyLines: string[] = [];
      i += 1;
      while (i < lines.length && depth > 0) {
        const cur = lines[i] ?? '';
        depth += (cur.match(/\{/g)?.length ?? 0) - (cur.match(/\}/g)?.length ?? 0);
        if (depth > 0) bodyLines.push(cur);
        i += 1;
      }
      const endLine = i;
      modelNames.add(name);
      modelBlocks.push({ name, startLine, endLine, body: bodyLines.join('\n') });
      continue;
    }
    i += 1;
  }

  const fileKey = makeNodeKey('file', filePath, filePath);
  for (const block of modelBlocks) {
    const modelKey = makeNodeKey('data_model', filePath, block.name);
    const layer = classifyLayer(filePath, 'data_model');
    symbols.push({
      stableKey: modelKey,
      filePath,
      kind: 'data_model',
      name: block.name,
      signature: `model ${block.name}`,
      contentHash: createHash('sha256').update(block.body, 'utf8').digest('hex'),
      startLine: block.startLine,
      endLine: block.endLine,
      exported: true,
    });
    nodes.push({
      stableKey: modelKey,
      kind: 'data_model',
      label: block.name,
      layer: layer.layer,
      layerConfidence: layer.confidence,
      filePath,
      symbolKey: modelKey,
      metadata: { orm: 'prisma' },
    });
    edges.push({
      sourceKey: fileKey,
      targetKey: modelKey,
      kind: 'contains',
      confidence: 'resolved',
      extractor: 'prisma-schema',
      evidenceFile: filePath,
      startLine: block.startLine,
      endLine: block.endLine,
      reason: `Schema defines Prisma model ${block.name}`,
    });
  }

  // Relations
  for (const block of modelBlocks) {
    const sourceKey = makeNodeKey('data_model', filePath, block.name);
    const bodyLines = block.body.split('\n');
    for (let idx = 0; idx < bodyLines.length; idx += 1) {
      const line = bodyLines[idx] ?? '';
      const fieldMatch = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (!fieldMatch || !fieldMatch[2]) continue;
      const targetName = fieldMatch[2];
      if (!modelNames.has(targetName) || targetName === block.name) continue;
      const targetBlock = modelBlocks.find((m) => m.name === targetName);
      if (!targetBlock) continue;
      edges.push({
        sourceKey,
        targetKey: makeNodeKey('data_model', filePath, targetName),
        kind: 'relates_model',
        confidence: 'resolved',
        extractor: 'prisma-schema',
        evidenceFile: filePath,
        startLine: block.startLine + idx + 1,
        endLine: block.startLine + idx + 1,
        reason: `Prisma model ${block.name} references ${targetName} via field ${fieldMatch[1]}`,
      });
    }
  }

  return { symbols, nodes, edges };
}

