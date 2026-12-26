# Ripplecite Architecture

Source of truth: [`SPEC.md`](SPEC.md).

## 1. High-Level Topology

Ripplecite is a `pnpm` monorepo built as a **modular monolith** backed by a single PostgreSQL 17 database (`pgvector` + `pg_trgm`). No Redis is used.

```text
┌───────────────────────────┐        HTTPS / SSE / JSON        ┌──────────────────────────┐
│  apps/web                 │ ◄──────────────────────────────► │  apps/server (api.ts)    │
│  React + Vite + Tailwind  │                                  │  Express 5 + Zod + pino  │
│  React Flow + ELK Worker  │                                  │  Serves dist + /api/v1   │
└───────────────────────────┘                                  └────────────┬─────────────┘
                                                                            │ pg-boss (direct)
                                                                            ▼
┌───────────────────────────┐                                  ┌──────────────────────────┐
│  packages/shared          │                                  │  apps/server (worker.ts) │
│  Zod schemas & TS types   │                                  │  Indexing, AI, backtests │
└───────────────────────────┘                                  └────────────┬─────────────┘
                                                                            │ invokes
                                                                            ▼
┌────────────────────────────────────┐                         ┌──────────────────────────┐
│  PostgreSQL 17 + pgvector + pg_trgm│                         │  packages/analyzer       │
│  Data, graph, chunks, halfvec(768) │ ◄── API & worker read/  │  Pure static analysis    │
│  pg-boss job queues                │     write via Drizzle   │  Zero DB / network I/O   │
└────────────────────────────────────┘                         └──────────────────────────┘
```

In small / single-service deployments, `RUN_WORKER_IN_API=true` starts the worker loop inside `api.ts`. For larger deployments, set `RUN_WORKER_IN_API=false` and run `worker.ts` as a separate container from the same Docker image.

## 2. Workspaces

| Package                | Path                | Responsibility                                                                                                                                                              | Constraints                                                             |
| ---------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `@ripplecite/web`      | `apps/web`          | Dark-only SPA (React, Vite, Tailwind v4, shadcn/ui, React Router, TanStack Query, Zustand for UI/graph state only, `@xyflow/react`, `elkjs` worker, lazy read-only Monaco). | No raw hex in components; no secrets in bundle.                         |
| `@ripplecite/server`   | `apps/server`       | Modular monolith Express 5 API (`src/api.ts`), background worker (`src/worker.ts`), Better Auth, Drizzle ORM, `pg-boss`, `pino`.                                            | Modules communicate via services only, never cross-table queries.       |
| `@ripplecite/analyzer` | `packages/analyzer` | Pure static analysis library: input is directory + options; output is files, symbols, edges, chunks, diagnostics.                                                           | **Zero** database, HTTP, or network access. Never executes target code. |
| `@ripplecite/shared`   | `packages/shared`   | Zod schemas and TypeScript types shared between web and server.                                                                                                             | Pure runtime-safe package (no Node-only APIs).                          |

## 3. Server Modules (Target Modular Monolith)

Modules added progressively in Phases 2–9 under `apps/server/src/modules/`:

`auth`, `github`, `repositories`, `indexing`, `graph`, `impact`, `contracts`, `trust`, `search`, `ai`, `conversations`, `docs`, `insights`.

Each module owns its `routes`, `service`, `repository` (data access), and `tests`. Cross-module interaction goes through exported service functions only.

## 4. API & Route Conventions

- REST endpoints live under `/api/v1` and validate inputs/outputs with Zod.
- Error envelope: `{ "error": { "code": string, "message": string, "details"?: unknown, "requestId": string } }`.
- Operational probes live at root: `GET /health` (liveness) and `GET /ready` (readiness; checks Postgres starting Phase 2).
- GitHub webhooks live at `POST /api/v1/webhooks/github` and verify `X-Hub-Signature-256` against the raw request body prior to JSON parsing.
- Auth routes (Better Auth) live under `/api/auth`.
- Every query is scoped to the authenticated user; accessing another user's resource returns `404`.

## 5. Key Technical Invariants

1. **TypeScript `~6.0` pin:** Pinned to `6.0.3` because `ts-morph` relies on the TypeScript compiler API, which TypeScript 7.0 does not expose.
2. **Untrusted repo isolation:** Indexing fetches via `git` into an isolated temp directory with hooks disabled, no submodules, no LFS, no symlink following, and path traversal rejected. Target code is never executed or installed. Temp directories are always deleted.
3. **Deterministic structure over AI:** Only static analysis (`resolved`) and explicit user decisions (`human_confirmed`) establish structural edges. AI never creates confirmed edges.
4. **Vector dimensions:** `embeddings.vector` uses `halfvec(768)` matching `gemini-embedding-2` (768 dims). Changing `EMBEDDING_DIMENSIONS` requires a coordinated schema migration and full re-embedding.
5. **No Redis:** `pg-boss` runs directly against PostgreSQL using a non-transaction-pooled connection string.
6. **AI privacy gate:** `AI_DATA_POLICY=free` blocks sending private repo content to Gemini without explicit per-repository owner consent. All structural workflows operate with AI disabled.
7. **Production container:** Single multi-stage Docker image containing `git` and the built `apps/web/dist` served by Express alongside `/api`. The same image executes either `api.js` or `worker.js`.

## 6. Verification Notes (Phase 0)

- Target runtime: **Node 24 LTS** (`>=24.22.0`). Node 26 became Active LTS in Oct 2026; local environment currently runs Node `v24.22.1`.
- Database image: `pgvector/pgvector:0.8.7-pg17` (PostgreSQL 17 + pgvector 0.8.7 supporting `halfvec` and HNSW iterative scans; broad parity with Neon Postgres).
- Default AI env placeholders: `GEMINI_EMBEDDING_MODEL=gemini-embedding-2`, `GEMINI_CHAT_MODEL=gemini-helium` (configurable; verify against live `/v1beta/models` in Phase 8).
