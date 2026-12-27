import { z } from 'zod';

export const graphViewSchema = z.enum([
  'overview',
  'files',
  'calls',
  'modules',
  'api_flow',
  'data_models',
]);
export type GraphView = z.infer<typeof graphViewSchema>;

export const edgeConfidenceSchema = z.enum([
  'resolved',
  'human_confirmed',
  'heuristic',
  'ai_inferred',
]);
export type SharedEdgeConfidence = z.infer<typeof edgeConfidenceSchema>;

export const graphNodeDtoSchema = z.object({
  id: z.string(),
  stableKey: z.string(),
  kind: z.string(),
  label: z.string(),
  layer: z.string(),
  layerConfidence: z.string(),
  fileId: z.string().nullable(),
  filePath: z.string().nullable(),
  symbolId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type GraphNodeDto = z.infer<typeof graphNodeDtoSchema>;

export const graphEdgeDtoSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  targetId: z.string(),
  kind: z.string(),
  confidence: edgeConfidenceSchema,
  extractor: z.string(),
  evidenceFilePath: z.string().nullable(),
  startLine: z.number().int().nullable(),
  endLine: z.number().int().nullable(),
  reason: z.string(),
  count: z.number().int().positive().optional(),
});
export type GraphEdgeDto = z.infer<typeof graphEdgeDtoSchema>;

export const graphResponseSchema = z.object({
  view: graphViewSchema,
  snapshotId: z.string(),
  nodes: z.array(graphNodeDtoSchema),
  edges: z.array(graphEdgeDtoSchema),
  totalNodes: z.number().int().nonnegative(),
  totalEdges: z.number().int().nonnegative(),
  hiddenNodes: z.number().int().nonnegative(),
  hiddenEdges: z.number().int().nonnegative(),
  emptyReason: z.string().nullable(),
});
export type GraphResponse = z.infer<typeof graphResponseSchema>;

export const nodeDetailResponseSchema = z.object({
  node: graphNodeDtoSchema,
  incoming: z.array(graphEdgeDtoSchema.extend({ otherNode: graphNodeDtoSchema })),
  outgoing: z.array(graphEdgeDtoSchema.extend({ otherNode: graphNodeDtoSchema })),
});
export type NodeDetailResponse = z.infer<typeof nodeDetailResponseSchema>;

export const shortestPathResponseSchema = z.object({
  found: z.boolean(),
  nodes: z.array(graphNodeDtoSchema),
  edges: z.array(graphEdgeDtoSchema),
});
export type ShortestPathResponse = z.infer<typeof shortestPathResponseSchema>;

export const fileTreeEntrySchema = z.object({
  id: z.string(),
  path: z.string(),
  language: z.string(),
  lines: z.number().int().nonnegative(),
  supportLevel: z.string(),
});
export type FileTreeEntry = z.infer<typeof fileTreeEntrySchema>;

export const fileTreeResponseSchema = z.object({
  snapshotId: z.string(),
  items: z.array(fileTreeEntrySchema),
});
export type FileTreeResponse = z.infer<typeof fileTreeResponseSchema>;

export const symbolEntrySchema = z.object({
  id: z.string(),
  fileId: z.string(),
  filePath: z.string(),
  stableKey: z.string(),
  kind: z.string(),
  name: z.string(),
  signature: z.string().nullable(),
  startLine: z.number().int(),
  endLine: z.number().int(),
  exported: z.boolean(),
});
export type SymbolEntry = z.infer<typeof symbolEntrySchema>;

export const fileDetailResponseSchema = z.object({
  file: fileTreeEntrySchema,
  content: z.string(),
  symbols: z.array(symbolEntrySchema),
  incoming: z.array(graphEdgeDtoSchema.extend({ otherNode: graphNodeDtoSchema })),
  outgoing: z.array(graphEdgeDtoSchema.extend({ otherNode: graphNodeDtoSchema })),
});
export type FileDetailResponse = z.infer<typeof fileDetailResponseSchema>;

export const searchResponseSchema = z.object({
  files: z.array(fileTreeEntrySchema),
  symbols: z.array(symbolEntrySchema),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;
