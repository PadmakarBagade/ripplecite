import { z } from 'zod';

// Phase 8 — AI Assistant & Retrieval (SPEC.md §10)

export const questionCategorySchema = z.enum([
  'overview',
  'file',
  'function',
  'architecture',
  'dependency',
  'impact',
  'debugging',
  'documentation',
]);
export type QuestionCategory = z.infer<typeof questionCategorySchema>;

export const aiStatusResponseSchema = z.object({
  configured: z.boolean(),
  dataPolicy: z.enum(['free', 'paid']),
  chatModel: z.string().nullable(),
  embeddingModel: z.string().nullable(),
  embeddingDimensions: z.number().int(),
  requiresConsentForPrivate: z.boolean(),
  tokenCapPerUser: z.number().int(),
});
export type AiStatusResponse = z.infer<typeof aiStatusResponseSchema>;

export const citationDtoSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  snapshotId: z.string(),
  path: z.string(),
  startLine: z.number().int(),
  endLine: z.number().int(),
  language: z.string(),
  snippet: z.string(),
  outdated: z.boolean().default(false),
});
export type CitationDto = z.infer<typeof citationDtoSchema>;

export const conversationSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;

export const messageDtoSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  citations: z.array(citationDtoSchema).default([]),
  snapshotId: z.string().nullable(),
  inputTokens: z.number().int(),
  outputTokens: z.number().int(),
  createdAt: z.string(),
});
export type MessageDto = z.infer<typeof messageDtoSchema>;

export const createConversationRequestSchema = z.object({
  repositoryId: z.string().uuid(),
  title: z.string().min(1).max(200).default('New conversation'),
});
export type CreateConversationRequest = z.infer<typeof createConversationRequestSchema>;

export const renameConversationRequestSchema = z.object({
  title: z.string().min(1).max(200),
});
export type RenameConversationRequest = z.infer<typeof renameConversationRequestSchema>;

export const postMessageRequestSchema = z.object({
  content: z.string().min(1).max(4000),
  acceptFreeTierConsent: z.boolean().optional(),
});
export type PostMessageRequest = z.infer<typeof postMessageRequestSchema>;

// Phase 9 — Documentation Generator (SPEC.md §11)

export const documentTypeSchema = z.enum([
  'overview',
  'readme',
  'installation',
  'tech_stack',
  'folder_structure',
  'api_reference',
  'database_schema',
  'architecture',
  'onboarding',
]);
export type DocumentType = z.infer<typeof documentTypeSchema>;

export const documentSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  type: documentTypeSchema,
  title: z.string(),
  snapshotId: z.string().nullable(),
  editedByUser: z.boolean(),
  updatedAt: z.string(),
});
export type DocumentSummary = z.infer<typeof documentSummarySchema>;

export const documentVersionSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  content: z.string(),
  editedByUser: z.boolean(),
  createdAt: z.string(),
});
export type DocumentVersion = z.infer<typeof documentVersionSchema>;

export const documentDetailSchema = documentSummarySchema.extend({
  content: z.string(),
  versions: z.array(documentVersionSchema).default([]),
});
export type DocumentDetail = z.infer<typeof documentDetailSchema>;

export const createDocumentRequestSchema = z.object({
  type: documentTypeSchema,
  title: z.string().min(1).max(200).optional(),
  confirmOverwrite: z.boolean().optional(),
});
export type CreateDocumentRequest = z.infer<typeof createDocumentRequestSchema>;

export const updateDocumentRequestSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  content: z.string().max(200_000),
});
export type UpdateDocumentRequest = z.infer<typeof updateDocumentRequestSchema>;

// Phase 9 — Code Insights (SPEC.md §12)

export const findingSeveritySchema = z.enum(['info', 'low', 'medium', 'high']);
export type FindingSeverity = z.infer<typeof findingSeveritySchema>;

export const insightFindingDtoSchema = z.object({
  id: z.string(),
  rule: z.string(),
  severity: findingSeveritySchema,
  path: z.string(),
  startLine: z.number().int().nullable(),
  endLine: z.number().int().nullable(),
  message: z.string(),
  rationale: z.string(),
  heuristic: z.literal(true).default(true),
  dismissedAt: z.string().nullable(),
});
export type InsightFindingDto = z.infer<typeof insightFindingDtoSchema>;

export const languageStatSchema = z.object({
  language: z.string(),
  files: z.number().int(),
  lines: z.number().int(),
});
export type LanguageStat = z.infer<typeof languageStatSchema>;

export const insightsSummarySchema = z.object({
  snapshotId: z.string().nullable(),
  languages: z.array(languageStatSchema),
  frameworks: z.array(z.object({ name: z.string(), evidenceFile: z.string() })),
  circularDependencies: z.array(z.array(z.string())),
  mostDependedOn: z.array(z.object({ nodeKey: z.string(), dependents: z.number().int() })),
  todoCount: z.number().int(),
  duplicateBlockCount: z.number().int(),
  healthFormula: z.string(),
  healthScore: z.number(),
  findings: z.array(insightFindingDtoSchema),
});
export type InsightsSummary = z.infer<typeof insightsSummarySchema>;

export const dismissFindingRequestSchema = z.object({
  dismissed: z.boolean(),
});
export type DismissFindingRequest = z.infer<typeof dismissFindingRequestSchema>;

