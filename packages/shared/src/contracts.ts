import { z } from 'zod';
import { whatIfChangeTypeSchema } from './impact.js';

export const contractStatusSchema = z.enum(['draft', 'frozen']);
export type ContractStatus = z.infer<typeof contractStatusSchema>;

export const contractItemRoleSchema = z.enum(['planned', 'protected', 'predicted']);
export type ContractItemRole = z.infer<typeof contractItemRoleSchema>;

/** Five primary reconciliation statuses in precedence order (SPEC.md §9A). */
export const contractResultStatusSchema = z.enum([
  'protected_item_touched',
  'planned_not_found',
  'unplanned_change',
  'possibly_missed',
  'handled',
]);
export type ContractResultStatus = z.infer<typeof contractResultStatusSchema>;

export const contractItemInputSchema = z.object({
  role: z.enum(['planned', 'protected']),
  nodeKey: z.string().min(1),
  changeType: whatIfChangeTypeSchema.optional(),
});
export type ContractItemInput = z.infer<typeof contractItemInputSchema>;

export const contractItemDtoSchema = z.object({
  id: z.string(),
  role: contractItemRoleSchema,
  nodeKey: z.string(),
  changeType: z.string().nullable(),
  evidence: z.record(z.string(), z.unknown()).default({}),
});
export type ContractItemDto = z.infer<typeof contractItemDtoSchema>;

export const contractResultDtoSchema = z.object({
  id: z.string(),
  contractId: z.string(),
  headSnapshotId: z.string(),
  nodeKey: z.string(),
  status: contractResultStatusSchema,
  notes: z.array(z.string()).default([]),
  evidence: z.record(z.string(), z.unknown()).default({}),
  reviewedBy: z.string().nullable(),
  reviewNote: z.string().nullable(),
  reviewedAt: z.string().nullable(),
});
export type ContractResultDto = z.infer<typeof contractResultDtoSchema>;

export const contractSummaryDtoSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  version: z.number().int(),
  parentId: z.string().nullable(),
  title: z.string(),
  goal: z.string().nullable(),
  baseSnapshotId: z.string(),
  status: contractStatusSchema,
  frozenAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ContractSummaryDto = z.infer<typeof contractSummaryDtoSchema>;

export const contractDetailDtoSchema = contractSummaryDtoSchema.extend({
  items: z.array(contractItemDtoSchema),
  results: z.array(contractResultDtoSchema).default([]),
  protectedWarnings: z.array(z.string()).default([]),
  blindSpots: z.array(z.string()).default([]),
});
export type ContractDetailDto = z.infer<typeof contractDetailDtoSchema>;

export const createContractRequestSchema = z.object({
  title: z.string().min(1).max(200),
  goal: z.string().max(1000).optional(),
  baseSnapshotId: z.string().uuid(),
  items: z.array(contractItemInputSchema).min(1),
});
export type CreateContractRequest = z.infer<typeof createContractRequestSchema>;

export const updateContractRequestSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  goal: z.string().max(1000).nullable().optional(),
  items: z.array(contractItemInputSchema).min(1).optional(),
});
export type UpdateContractRequest = z.infer<typeof updateContractRequestSchema>;

export const reconcileContractRequestSchema = z.object({
  headSnapshotId: z.string().uuid(),
});
export type ReconcileContractRequest = z.infer<typeof reconcileContractRequestSchema>;

export const reviewContractResultRequestSchema = z.object({
  reviewNote: z.string().min(3).max(1000),
});
export type ReviewContractResultRequest = z.infer<typeof reviewContractResultRequestSchema>;

// Phase 7B — Human-confirmed links & Trust Score

export const edgeDecisionValueSchema = z.enum(['confirm', 'reject']);
export type EdgeDecisionValue = z.infer<typeof edgeDecisionValueSchema>;

export const putEdgeDecisionRequestSchema = z.object({
  sourceKey: z.string().min(1),
  targetKey: z.string().min(1),
  kind: z.string().min(1).default('calls'),
  decision: edgeDecisionValueSchema,
  sourceHash: z.string().min(1),
  targetHash: z.string().min(1),
  note: z.string().max(500).optional(),
});
export type PutEdgeDecisionRequest = z.infer<typeof putEdgeDecisionRequestSchema>;

export const deleteEdgeDecisionRequestSchema = z.object({
  sourceKey: z.string().min(1),
  targetKey: z.string().min(1),
  kind: z.string().min(1).default('calls'),
});
export type DeleteEdgeDecisionRequest = z.infer<typeof deleteEdgeDecisionRequestSchema>;

export const edgeDecisionDtoSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  userId: z.string(),
  sourceKey: z.string(),
  targetKey: z.string(),
  kind: z.string(),
  decision: edgeDecisionValueSchema,
  sourceHash: z.string(),
  targetHash: z.string(),
  note: z.string().nullable(),
  stale: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EdgeDecisionDto = z.infer<typeof edgeDecisionDtoSchema>;

export const unresolvedLinkCandidateSchema = z.object({
  sourceKey: z.string(),
  targetKey: z.string(),
  kind: z.string(),
  reason: z.string(),
  sourceHash: z.string(),
  targetHash: z.string(),
  confidence: z.enum(['heuristic', 'ai_inferred']),
  existingDecision: edgeDecisionDtoSchema.nullable().default(null),
});
export type UnresolvedLinkCandidate = z.infer<typeof unresolvedLinkCandidateSchema>;

export const backtestRunDtoSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  commitSha: z.string(),
  analyzerVersion: z.string(),
  sampleSize: z.number().int(),
  precision: z.number().nullable(),
  recall: z.number().nullable(),
  dateRange: z.record(z.string(), z.unknown()),
  status: z.enum(['pending', 'running', 'completed', 'not_enough_history', 'failed']),
  errorMessage: z.string().nullable(),
  caveat: z.string(),
  createdAt: z.string(),
});
export type BacktestRunDto = z.infer<typeof backtestRunDtoSchema>;

