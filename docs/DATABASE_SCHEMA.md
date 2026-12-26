# Ripplecite Database Schema

Source of truth: [`SPEC.md`](SPEC.md) §13. Implementation: `apps/server/src/db/schema/` with Drizzle ORM migrations in `apps/server/drizzle/`.

## Extensions

Created automatically before migrations run in `apps/server/src/db/migrate.ts`:

- `vector` (`pgvector`) — enables `halfvec(768)` and HNSW cosine indexes with iterative scans.
- `pg_trgm` — enables trigram matching on symbols and file paths.

## Tables (32)

### Better Auth (`schema/auth.ts`)

Uses Better Auth `text` primary keys with cascade deletion from `user`.

| Table          | Purpose                                                                     |
| -------------- | --------------------------------------------------------------------------- |
| `user`         | Authenticated user accounts (`email` unique, `email_verified`, `image`).    |
| `session`      | Active sessions (`token` unique, `expires_at`, `ip_address`, `user_agent`). |
| `account`      | Credential hashes and OAuth provider links.                                 |
| `verification` | Email verification and password reset tokens.                               |

### Core Repository & Graph (`schema/core.ts`)

UUID primary keys, timestamps, and foreign-key cascades on repository and account deletion.

| Table                  | Key constraints / indexes                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `github_installations` | unique `(user_id, installation_id)`                                                                                        |
| `repositories`         | unique `(user_id, github_repo_id)`, index `(user_id)`                                                                      |
| `index_jobs`           | partial unique index `index_jobs_one_active_per_repo_idx` on `(repository_id)` where status in `('pending', 'processing')` |
| `snapshots`            | unique `(repository_id, commit_sha, analyzer_version)`                                                                     |
| `blobs`                | unique `(repository_id, content_hash)` (redacted content only)                                                             |
| `files`                | unique `(snapshot_id, path)`                                                                                               |
| `symbols`              | index `(snapshot_id, stable_key)`, `(file_id)`                                                                             |
| `graph_nodes`          | unique `(snapshot_id, stable_key)`                                                                                         |
| `graph_edges`          | indexes `(snapshot_id, source_id)` and `(snapshot_id, target_id)`                                                          |
| `chunks`               | `tsv` (`tsvector`) with GIN index `chunks_tsv_gin_idx`                                                                     |
| `embeddings`           | `halfvec(768)` with HNSW `halfvec_cosine_ops` index, unique `(chunk_id, model)`                                            |

### Impact, Contracts, Links & Trust (`schema/analysis.ts`)

| Table              | Purpose                                                                              |
| ------------------ | ------------------------------------------------------------------------------------ |
| `comparisons`      | Base vs head snapshot comparison records.                                            |
| `change_contracts` | Versioned contracts (`draft` / `frozen`, `parent_id`).                               |
| `contract_items`   | Planned, protected, and predicted items.                                             |
| `contract_results` | Reconciled statuses, notes, evidence, and manual review notes.                       |
| `edge_decisions`   | Human-confirmed/rejected link decisions with symbol content hashes and `stale` flag. |
| `backtest_runs`    | Trust Score historical backtest metrics (`precision`, `recall`, `sample_size`).      |
| `impact_reports`   | Stored what-if and comparison reports with limits and priority.                      |
| `changed_items`    | Symbols/files changed in a report.                                                   |
| `impact_items`     | Impacted targets, finding type, confidence, depth, paths, reason, evidence.          |
| `ci_results`       | GitHub check run conclusions and annotations per commit.                             |

### Conversations, Docs, Insights & Audit (`schema/workspace.ts`)

| Table                | Purpose                                                                       |
| -------------------- | ----------------------------------------------------------------------------- |
| `conversations`      | Per-repository chat threads scoped to `user_id`.                              |
| `messages`           | Persisted messages with validated citations, `snapshot_id`, and token counts. |
| `documents`          | Generated repository documentation with `edited_by_user` flag.                |
| `document_versions`  | Version history snapshots for generated documents.                            |
| `findings`           | Heuristic code insights findings with `dismissed_at`.                         |
| `webhook_deliveries` | Unique `delivery_id` deduplication table for GitHub webhooks.                 |
| `audit_events`       | Security-relevant actions (`profile.updated`, `account.deleted`, etc.).       |

## Commands

```bash
pnpm --filter @ripplecite/server db:generate   # Generate SQL migrations from schema
pnpm --filter @ripplecite/server db:migrate    # Create extensions + apply migrations
```
