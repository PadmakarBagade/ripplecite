import { z } from 'zod';
import { edgeConfidenceSchema } from './graph.js';

export const whatIfChangeTypeSchema = z.enum(['body', 'signature', 'rename', 'delete']);
export type WhatIfChangeType = z.infer<typeof whatIfChangeTypeSchema>;

export const symbolChangeTypeSchema = z.enum([
  'added',
  'removed',
  'renamed',
  'signature_changed',
  'body_changed',
  'export_changed',
  'import_changed',
  'contract_changed',
  'cosmetic_only',
]);
export type SymbolChangeType = z.infer<typeof symbolChangeTypeSchema>;

export const findingTypeSchema = z.enum([
  'confirmed_structural',
  'user_confirmed',
  'potential_behavioral',
  'inferred',
  'verified_failing_test',
]);
export type FindingType = z.infer<typeof findingTypeSchema>;

export const reviewPrioritySchema = z.enum(['low', 'medium', 'high']);
export type ReviewPriority = z.infer<typeof reviewPrioritySchema>;

export const impactPathStepSchema = z.object({
  sourceKey: z.string(),
  targetKey: z.string(),
  kind: z.string(),
  confidence: edgeConfidenceSchema,
  evidenceFilePath: z.string().nullable(),
  startLine: z.number().int().nullable(),
  endLine: z.number().int().nullable(),
});
export type ImpactPathStep = z.infer<typeof impactPathStepSchema>;

export const impactPathSchema = z.array(impactPathStepSchema);
export type ImpactPath = z.infer<typeof impactPathSchema>;

export const changedItemDtoSchema = z.object({
  nodeKey: z.string(),
  filePath: z.string().nullable(),
  symbolName: z.string().nullable(),
  changeType: symbolChangeTypeSchema,
  evidence: z.record(z.string(), z.unknown()).default({}),
});
export type ChangedItemDto = z.infer<typeof changedItemDtoSchema>;

export const impactItemDtoSchema = z.object({
  sourceNodeKey: z.string(),
  sourceFilePath: z.string().nullable(),
  sourceSymbolName: z.string().nullable(),
  targetNodeKey: z.string(),
  targetFilePath: z.string().nullable(),
  targetSymbolName: z.string().nullable(),
  targetKind: z.string(),
  targetLayer: z.string(),
  changeType: symbolChangeTypeSchema,
  findingType: findingTypeSchema,
  confidence: edgeConfidenceSchema,
  depth: z.number().int().min(1),
  edgeKinds: z.array(z.string()),
  paths: z.array(impactPathSchema),
  reason: z.string(),
  behavioralRule: z.string().nullable().default(null),
  evidence: z.record(z.string(), z.unknown()).default({}),
});
export type ImpactItemDto = z.infer<typeof impactItemDtoSchema>;

export const priorityFactorSchema = z.object({
  label: z.string(),
  weight: z.number(),
  count: z.number(),
  contribution: z.number(),
});
export type PriorityFactor = z.infer<typeof priorityFactorSchema>;

export const impactSummarySchema = z.object({
  changedFiles: z.number().int().min(0),
  changedSymbols: z.number().int().min(0),
  cosmeticOnly: z.number().int().min(0),
  direct: z.number().int().min(0),
  indirect: z.number().int().min(0),
  unconfirmed: z.number().int().min(0),
  userConfirmed: z.number().int().min(0),
  behavioral: z.number().int().min(0),
  verifiedFailingTests: z.number().int().min(0),
  affectedRoutes: z.number().int().min(0),
  affectedComponents: z.number().int().min(0),
  affectedServices: z.number().int().min(0),
  affectedDataModels: z.number().int().min(0),
  affectedTests: z.number().int().min(0),
  priorityFactors: z.array(priorityFactorSchema).default([]),
  priorityScore: z.number().default(0),
  formula: z.string().default(''),
});
export type ImpactSummary = z.infer<typeof impactSummarySchema>;

export const impactLimitsSchema = z.object({
  maxDepth: z.number().int(),
  truncatedByDepth: z.boolean(),
  truncatedCount: z.number().int().min(0),
  unresolvedItems: z.array(z.string()),
  ciStatus: z.enum(['verified', 'not_verified']),
  ciNote: z.string(),
});
export type ImpactLimits = z.infer<typeof impactLimitsSchema>;

export const whatIfRequestSchema = z.object({
  nodeKey: z.string().min(1),
  changeType: whatIfChangeTypeSchema,
  maxDepth: z.number().int().min(1).max(8).default(4),
  newName: z.string().min(1).max(200).optional(),
  signatureDelta: z
    .object({
      requiredParamDelta: z.number().int().optional(),
      newRequiredParams: z.number().int().min(0).optional(),
    })
    .optional(),
});
export type WhatIfRequest = z.infer<typeof whatIfRequestSchema>;

export const createComparisonRequestSchema = z.object({
  baseSnapshotId: z.string().uuid(),
  headSnapshotId: z.string().uuid(),
  maxDepth: z.number().int().min(1).max(8).default(4),
  trigger: z.enum(['manual', 'push', 'pr', 'sync']).default('manual'),
});
export type CreateComparisonRequest = z.infer<typeof createComparisonRequestSchema>;

export const ciResultDtoSchema = z.object({
  id: z.string(),
  commitSha: z.string(),
  checkName: z.string(),
  conclusion: z.string().nullable(),
  annotations: z.array(z.unknown()),
});
export type CiResultDto = z.infer<typeof ciResultDtoSchema>;

export const impactReportSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  comparisonId: z.string().nullable(),
  whatIfInput: z.record(z.string(), z.unknown()).nullable(),
  summary: impactSummarySchema,
  limits: impactLimitsSchema,
  priority: reviewPrioritySchema,
  createdAt: z.string(),
});
export type ImpactReportSummary = z.infer<typeof impactReportSummarySchema>;

export const impactReportDetailSchema = impactReportSummarySchema.extend({
  changedItems: z.array(changedItemDtoSchema),
  impactItems: z.array(impactItemDtoSchema),
  ciResults: z.array(ciResultDtoSchema).default([]),
});
export type ImpactReportDetail = z.infer<typeof impactReportDetailSchema>;

export const graphDiffEdgeSchema = z.object({
  sourceKey: z.string(),
  targetKey: z.string(),
  kind: z.string(),
  confidence: edgeConfidenceSchema,
  change: z.enum(['added', 'removed']),
});
export type GraphDiffEdge = z.infer<typeof graphDiffEdgeSchema>;

export const graphDiffResponseSchema = z.object({
  reportId: z.string(),
  baseSnapshotId: z.string().nullable(),
  headSnapshotId: z.string().nullable(),
  addedEdges: z.array(graphDiffEdgeSchema),
  removedEdges: z.array(graphDiffEdgeSchema),
});
export type GraphDiffResponse = z.infer<typeof graphDiffResponseSchema>;

export const impactReportsListResponseSchema = z.object({
  reports: z.array(impactReportSummarySchema),
});
export type ImpactReportsListResponse = z.infer<typeof impactReportsListResponseSchema>;

export const snapshotOptionSchema = z.object({
  id: z.string(),
  commitSha: z.string(),
  analyzerVersion: z.string(),
  status: z.string(),
  publishedAt: z.string().nullable(),
});
export type SnapshotOption = z.infer<typeof snapshotOptionSchema>;
