import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { repositories, snapshots } from './core.js';

export const comparisons = pgTable(
  'comparisons',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    baseSnapshotId: uuid('base_snapshot_id')
      .notNull()
      .references(() => snapshots.id, { onDelete: 'cascade' }),
    headSnapshotId: uuid('head_snapshot_id')
      .notNull()
      .references(() => snapshots.id, { onDelete: 'cascade' }),
    trigger: text('trigger').notNull(),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('comparisons_repo_idx').on(table.repositoryId)],
);

export const changeContracts = pgTable(
  'change_contracts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    version: integer('version').notNull().default(1),
    parentId: uuid('parent_id'),
    title: text('title').notNull(),
    goal: text('goal'),
    baseSnapshotId: uuid('base_snapshot_id')
      .notNull()
      .references(() => snapshots.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('draft'),
    frozenAt: timestamp('frozen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('change_contracts_repo_idx').on(table.repositoryId)],
);

export const contractItems = pgTable(
  'contract_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => changeContracts.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // planned | protected | predicted
    nodeKey: text('node_key').notNull(),
    changeType: text('change_type'),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('contract_items_contract_idx').on(table.contractId)],
);

export const contractResults = pgTable(
  'contract_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => changeContracts.id, { onDelete: 'cascade' }),
    headSnapshotId: uuid('head_snapshot_id')
      .notNull()
      .references(() => snapshots.id, { onDelete: 'cascade' }),
    nodeKey: text('node_key').notNull(),
    status: text('status').notNull(),
    notes: jsonb('notes').$type<string[]>().notNull().default([]),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    reviewedBy: text('reviewed_by').references(() => user.id, { onDelete: 'set null' }),
    reviewNote: text('review_note'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('contract_results_contract_idx').on(table.contractId)],
);

export const edgeDecisions = pgTable(
  'edge_decisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    sourceKey: text('source_key').notNull(),
    targetKey: text('target_key').notNull(),
    kind: text('kind').notNull(),
    decision: text('decision').notNull(), // confirm | reject
    sourceHash: text('source_hash').notNull(),
    targetHash: text('target_hash').notNull(),
    note: text('note'),
    stale: boolean('stale').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('edge_decisions_repo_idx').on(table.repositoryId)],
);

export const backtestRuns = pgTable(
  'backtest_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    commitSha: text('commit_sha').notNull(),
    analyzerVersion: text('analyzer_version').notNull(),
    sampleSize: integer('sample_size').notNull().default(0),
    precision: numeric('precision', { precision: 6, scale: 4 }),
    recall: numeric('recall', { precision: 6, scale: 4 }),
    dateRange: jsonb('date_range').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('pending'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('backtest_runs_repo_idx').on(table.repositoryId)],
);

export const impactReports = pgTable(
  'impact_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    comparisonId: uuid('comparison_id').references(() => comparisons.id, { onDelete: 'cascade' }),
    whatIfInput: jsonb('what_if_input').$type<Record<string, unknown>>(),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    limits: jsonb('limits').$type<Record<string, unknown>>().notNull().default({}),
    priority: text('priority'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('impact_reports_repo_idx').on(table.repositoryId)],
);

export const changedItems = pgTable(
  'changed_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => impactReports.id, { onDelete: 'cascade' }),
    nodeKey: text('node_key').notNull(),
    changeType: text('change_type').notNull(),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('changed_items_report_idx').on(table.reportId)],
);

export const impactItems = pgTable(
  'impact_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => impactReports.id, { onDelete: 'cascade' }),
    sourceNodeKey: text('source_node_key').notNull(),
    targetNodeKey: text('target_node_key').notNull(),
    findingType: text('finding_type').notNull(),
    confidence: text('confidence').notNull(),
    depth: integer('depth').notNull(),
    paths: jsonb('paths').$type<unknown[]>().notNull().default([]),
    reason: text('reason').notNull(),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('impact_items_report_idx').on(table.reportId)],
);

export const ciResults = pgTable(
  'ci_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    commitSha: text('commit_sha').notNull(),
    checkName: text('check_name').notNull(),
    conclusion: text('conclusion'),
    annotations: jsonb('annotations').$type<unknown[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ci_results_repo_commit_idx').on(table.repositoryId, table.commitSha)],
);
