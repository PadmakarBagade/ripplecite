import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  customType,
  halfvec,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';

const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

export const githubInstallations = pgTable(
  'github_installations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    installationId: bigint('installation_id', { mode: 'number' }).notNull(),
    accountLogin: text('account_login').notNull(),
    accountType: text('account_type').notNull().default('User'),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('github_installations_user_install_idx').on(table.userId, table.installationId),
  ],
);

export const repositories = pgTable(
  'repositories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    installationId: uuid('installation_id').references(() => githubInstallations.id, {
      onDelete: 'set null',
    }),
    githubRepoId: bigint('github_repo_id', { mode: 'number' }).notNull(),
    fullName: text('full_name').notNull(),
    isPrivate: boolean('private').notNull().default(false),
    defaultBranch: text('default_branch').notNull().default('main'),
    trackedBranch: text('tracked_branch').notNull().default('main'),
    currentSnapshotId: uuid('current_snapshot_id'),
    status: text('status').notNull().default('pending'),
    excludePatterns: jsonb('exclude_patterns').$type<string[]>().notNull().default([]),
    aiConsentAt: timestamp('ai_consent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('repositories_user_github_repo_idx').on(table.userId, table.githubRepoId),
    index('repositories_user_idx').on(table.userId),
  ],
);

export const indexJobs = pgTable(
  'index_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    status: text('status').notNull().default('pending'),
    stage: text('stage'),
    progress: integer('progress').notNull().default(0),
    commitSha: text('commit_sha'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('index_jobs_repo_idx').on(table.repositoryId),
    uniqueIndex('index_jobs_one_active_per_repo_idx')
      .on(table.repositoryId)
      .where(sql`${table.status} IN ('pending', 'processing')`),
  ],
);

export const snapshots = pgTable(
  'snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    commitSha: text('commit_sha').notNull(),
    analyzerVersion: text('analyzer_version').notNull(),
    status: text('status').notNull().default('building'),
    coverage: jsonb('coverage').$type<Record<string, unknown>>().notNull().default({}),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('snapshots_repo_commit_analyzer_idx').on(
      table.repositoryId,
      table.commitSha,
      table.analyzerVersion,
    ),
    index('snapshots_repo_idx').on(table.repositoryId),
  ],
);

export const blobs = pgTable(
  'blobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    contentHash: text('content_hash').notNull(),
    content: text('content').notNull(),
    bytes: integer('bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('blobs_repo_hash_idx').on(table.repositoryId, table.contentHash)],
);

export const files = pgTable(
  'files',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    snapshotId: uuid('snapshot_id')
      .notNull()
      .references(() => snapshots.id, { onDelete: 'cascade' }),
    blobId: uuid('blob_id').references(() => blobs.id, { onDelete: 'set null' }),
    path: text('path').notNull(),
    language: text('language').notNull().default('unknown'),
    lines: integer('lines').notNull().default(0),
    supportLevel: text('support_level').notNull().default('basic'),
    skipReason: text('skip_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('files_snapshot_path_idx').on(table.snapshotId, table.path),
    index('files_snapshot_idx').on(table.snapshotId),
  ],
);

export const symbols = pgTable(
  'symbols',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    snapshotId: uuid('snapshot_id')
      .notNull()
      .references(() => snapshots.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    stableKey: text('stable_key').notNull(),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    signature: text('signature'),
    contentHash: text('content_hash'),
    startLine: integer('start_line').notNull(),
    endLine: integer('end_line').notNull(),
    exported: boolean('exported').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('symbols_snapshot_key_idx').on(table.snapshotId, table.stableKey),
    index('symbols_file_idx').on(table.fileId),
  ],
);

export const graphNodes = pgTable(
  'graph_nodes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    snapshotId: uuid('snapshot_id')
      .notNull()
      .references(() => snapshots.id, { onDelete: 'cascade' }),
    stableKey: text('stable_key').notNull(),
    kind: text('kind').notNull(),
    label: text('label').notNull(),
    layer: text('layer').notNull().default('shared'),
    layerConfidence: text('layer_confidence').notNull().default('heuristic'),
    fileId: uuid('file_id').references(() => files.id, { onDelete: 'cascade' }),
    symbolId: uuid('symbol_id').references(() => symbols.id, { onDelete: 'cascade' }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('graph_nodes_snapshot_key_idx').on(table.snapshotId, table.stableKey)],
);

export const graphEdges = pgTable(
  'graph_edges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    snapshotId: uuid('snapshot_id')
      .notNull()
      .references(() => snapshots.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => graphNodes.id, { onDelete: 'cascade' }),
    targetId: uuid('target_id')
      .notNull()
      .references(() => graphNodes.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    confidence: text('confidence').notNull(),
    extractor: text('extractor').notNull(),
    evidenceFileId: uuid('evidence_file_id').references(() => files.id, { onDelete: 'set null' }),
    startLine: integer('start_line'),
    endLine: integer('end_line'),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('graph_edges_snapshot_source_idx').on(table.snapshotId, table.sourceId),
    index('graph_edges_snapshot_target_idx').on(table.snapshotId, table.targetId),
  ],
);

export const chunks = pgTable(
  'chunks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    blobId: uuid('blob_id')
      .notNull()
      .references(() => blobs.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    symbolName: text('symbol_name'),
    startLine: integer('start_line').notNull(),
    endLine: integer('end_line').notNull(),
    text: text('text').notNull(),
    searchVector: tsvector('tsv'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('chunks_repo_blob_idx').on(table.repositoryId, table.blobId),
    index('chunks_tsv_gin_idx').using('gin', table.searchVector),
  ],
);

export const embeddings = pgTable(
  'embeddings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    chunkId: uuid('chunk_id')
      .notNull()
      .references(() => chunks.id, { onDelete: 'cascade' }),
    model: text('model').notNull(),
    dimensions: integer('dimensions').notNull().default(768),
    vector: halfvec('vector', { dimensions: 768 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('embeddings_chunk_model_idx').on(table.chunkId, table.model),
    index('embeddings_vector_hnsw_idx').using('hnsw', table.vector.op('halfvec_cosine_ops')),
  ],
);
