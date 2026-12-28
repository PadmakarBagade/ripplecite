# Ripplecite Development Plan

Tracks every requirement from [`SPEC.md`](SPEC.md).

Statuses: `not started` · `in progress` · `done` (with proving test) · `blocked` (with reason).

## Phase 0 — Plan and scaffold

| Requirement                                                                         | Status  | Notes / Proving Test                                                                               |
| ----------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------- |
| Read `SPEC.md` and audit contradictions/blockers                                    | done    | Documented in Phase 0 plan & `docs/ARCHITECTURE.md`                                                |
| Root `AGENTS.md` (< 5 KB)                                                           | done    | Verified 3,214 bytes (< 5,120 bytes)                                                               |
| `docs/ARCHITECTURE.md` & `docs/DEVELOPMENT_PLAN.md`                                 | done    | Initialized and updated                                                                            |
| `.env.example` with all §19 variables                                               | done    | Matches `SPEC.md` §19; env rules tested in `apps/server/src/app.test.ts`                           |
| `pnpm` monorepo (`apps/web`, `apps/server`, `packages/shared`, `packages/analyzer`) | done    | TypeScript `6.0.3` pinned; `pnpm build` & `pnpm typecheck` exit 0                                  |
| ESLint + Prettier config                                                            | done    | `pnpm lint` & `pnpm format:check` exit 0                                                           |
| Vitest workspace config + unit smoke tests                                          | done    | `pnpm test`: 4 files, 7 tests passed                                                               |
| Playwright config + smoke test                                                      | done    | `pnpm test:e2e`: 1 passed (6.7s) on Chromium v1260                                                 |
| `docker-compose.yml` (`pgvector` Postgres 17)                                       | done    | `docker compose config -q` exits 0 (Compose v5.5.1); live DB container startup deferred to Phase 2 |
| Multi-stage `Dockerfile` (with `git`)                                               | blocked | Authored; `docker build` not yet executed (unverified until Phase 10/11)                           |
| `.github/workflows/ci.yml`                                                          | done    | Authored matching Phase 0 gate commands (not yet run on GitHub Actions)                            |
| Clean install, build, lint, format, test gate                                       | done    | `pnpm install --frozen-lockfile`, `format:check`, `lint`, `typecheck`, `build`, `test`, `test:e2e` |

## Phase 1 — Design system

| Requirement                                                                                                                                                                                                                      | Status | Notes / Proving Test                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| Dark-only CSS variable tokens & Tailwind v4 / shadcn theme                                                                                                                                                                       | done   | `apps/web/src/index.css`; zero raw hex in `.ts`/`.tsx`; contrast checked (>= 4.5:1)                            |
| Geist & JetBrains Mono fonts, original SVG logo + favicon                                                                                                                                                                        | done   | Bundled `@fontsource-variable/geist` & `@fontsource-variable/jetbrains-mono`; `Logo.tsx`, `public/favicon.svg` |
| Shared components (`AppShell`, `PageHeader`, `StatCard`, `DataTable`, `EmptyState`, `ErrorState`, `Skeleton`, `StatusBadge`, `ConfirmDialog`, `Toast`, `CodeViewer`, `CodeRef`, `GraphCanvas`, `EvidencePanel`, `CoverageMeter`) | done   | `apps/web/src/components/components.test.tsx` (7 tests); visual check at 1440 / 768 / 375 px                   |
| Route skeleton & responsive shell (1440 / 768 / 375 px)                                                                                                                                                                          | done   | `apps/web/src/App.test.tsx` (3 tests); `e2e/smoke.spec.ts` (4 tests incl. mobile drawer & `Ctrl+K`)            |

## Phase 2 — Auth and database

| Requirement                                                                           | Status | Notes / Proving Test                                                                                                                                             |
| ------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Full Drizzle schema & migrations (`SPEC.md` §13)                                      | done   | 32 tables generated (`apps/server/drizzle/0000_amazing_karma.sql`), `halfvec(768)` + HNSW, `tsvector` + GIN, partial unique index; `docs/DATABASE_SCHEMA.md`     |
| Better Auth (email/password, verify/reset, GitHub, optional Google, sessions, delete) | done   | `apps/server/src/modules/auth/auth.ts`, wired `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/app/profile`                      |
| AES-256-GCM token encryption, CSRF, strict headers/CSP, rate limiting                 | done   | `apps/server/src/lib/crypto.test.ts` (3 tests), `apps/server/src/security.test.ts` (4 tests)                                                                     |
| `/me`, `/profile`, `/dashboard` & cross-user isolation tests                          | done   | `apps/server/src/modules/auth/auth.test.ts` (2 tests); unit/route tests pass                                                                                     |
| Live PostgreSQL + `pgvector` migration & Better Auth integration test                 | done   | `db:migrate` succeeded (`vector`, `pg_trgm`, 32 tables); `apps/server/src/db/integration.test.ts` passed (9/9 files, 27/27 tests) against live pgvector Postgres |

## Phase 3 — GitHub

| Requirement                                                                                | Status | Notes / Proving Test                                                                                                                  |
| ------------------------------------------------------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub App integration, on-demand in-memory tokens, `docs/GITHUB_APP_SETUP.md`             | done   | `apps/server/src/modules/github/client.ts` (RS256 JWT + in-memory token cache); `github.test.ts`                                      |
| Verified installation linking (never trust raw callback `installation_id`)                 | done   | `GET /api/v1/github/setup` checks `GET /user/installations`; spoof blocked test in `github.test.ts`                                   |
| Repository discovery, pagination, size pre-check, public URL import (SSRF-safe)            | done   | `packages/shared/src/github.test.ts`, `github.test.ts`, `RepoDiscoveryPage.tsx`, `RepoSummaryPage.tsx`                                |
| Webhook signature verification (raw body, constant-time), delivery dedupe, uninstall purge | done   | `apps/server/src/modules/github/webhook.ts`, `POST /api/v1/webhooks/github`; signature/dedupe/suspend-purge tests in `github.test.ts` |

## Phase 4 — Indexing pipeline

| Requirement                                                                             | Status | Notes / Proving Test                                                                                           |
| --------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| `pg-boss` worker pipeline, SSE progress stream, cancel, stalled-job sweep               | done   | `apps/server/src/worker.ts`, `modules/indexing/routes.ts`, `RepoSummaryPage.tsx`, `indexing.test.ts`           |
| Safe git fetch (no hooks/submodules/LFS/symlinks, path traversal guard, cleanup)        | done   | `apps/server/src/modules/indexing/git.ts`; temp dir cleanup & force-push fallback tested in `indexing.test.ts` |
| Filtering (`.gitignore`, `.rippleciteignore`, excludes, limits) & secret scan/redaction | done   | `packages/analyzer/src/filter.ts`, `redact.ts`; `packages/analyzer/src/pipeline.test.ts`                       |
| Symbol-aware chunking, incremental content-hash reuse, atomic snapshot publish          | done   | `packages/analyzer/src/chunk.ts`, `modules/indexing/repository.ts`; failure resilience in `indexing.test.ts`   |
| Coverage report per snapshot & snapshot retention cleanup                               | done   | `GET /api/v1/repositories/:id/coverage`, `CoverageMeter` on `RepoSummaryPage.tsx`, `cleanupSnapshotRetention`  |

## Phase 5 — Relationship engine

| Requirement                                                                                     | Status | Notes / Proving Test                                                                                                       |
| ----------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------- |
| Ground-truth fixtures (Express+React+Prisma & FastAPI) written first                            | done   | `packages/analyzer/fixtures/*` + `expected.json`; proved by `packages/analyzer/src/fixtures.test.ts` (100% imports/calls)  |
| Deep TS/TSX/JS/JSX analyzer (`ts-morph` + TS 6.0)                                               | done   | `packages/analyzer/src/tsAnalyzer.ts`; imports, re-exports, path aliases, calls, JSX renders, extends/implements           |
| Structural Python analyzer & basic fallback                                                     | done   | `packages/analyzer/src/pythonAnalyzer.ts`; classes, functions, imports, heuristic calls, FastAPI/Flask routes, config keys |
| Framework extractors (Express, Next.js, FastAPI, Flask, fetch/axios, Prisma, env/config, tests) | done   | `tsAnalyzer.ts`, `prisma.ts`, `pythonAnalyzer.ts`; verified in `fixtures.test.ts`                                          |
| Stable node keys, architectural layers, edge evidence & DB persistence                          | done   | `packages/analyzer/src/graph.ts`, `pipeline.ts`, `apps/server/src/modules/indexing/repository.ts`                          |

## Phase 6 — Brain Map and Explorer

| Requirement                                                                                                         | Status | Notes / Proving Test                                                                             |
| ------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| Explorer (file tree, tabs, lazy read-only Monaco + fallback, search, outline, relations)                            | done   | `apps/web/src/pages/RepoExplorerPage.tsx`, `GET /tree`, `/files/:fileId`, `/symbols`, `/search`  |
| Brain Map (6 views, React Flow + ELK worker, budget ~300/600, list view, legend, shortest path, Mermaid/SVG export) | done   | `apps/web/src/pages/RepoMapPage.tsx`, `elk-layout.worker.ts`, `graph-export.ts`, `graph.test.ts` |

## Phase 7 — Change impact analysis

| Requirement                                                                                | Status | Notes / Proving Test                                                                                  |
| ------------------------------------------------------------------------------------------ | ------ | ----------------------------------------------------------------------------------------------------- |
| Symbol-level git diff, cosmetic filtering, cycle-safe BFS, path provenance                 | done   | `packages/analyzer/src/impact.ts` (`diffSnapshots`, `analyzeImpact`, `isCosmeticOnlyChange`)          |
| Behavioral rules & 5 distinct finding types + CI check-run ingestion                       | done   | `confirmed_structural`, `user_confirmed`, `potential_behavioral`, `inferred`, `verified_failing_test` |
| What-if, commit/branch comparisons, before/after graph diff, review priority, export `.md` | done   | `apps/server/src/modules/impact/*`, `apps/web/src/pages/RepoImpactPage.tsx`, `impact.test.ts`         |
| All 12 impact scenarios passing                                                            | done   | `packages/analyzer/src/impact.test.ts` (12 scenarios per `SPEC.md` §17)                               |

## Phase 7A — Change Contract

| Requirement                                                                    | Status | Notes / Proving Test                                                                     |
| ------------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------- |
| Create, edit draft, freeze (immutable + versioning), warn on protected overlap | done   | `apps/server/src/modules/contracts/*`, `apps/web/src/pages/RepoContractsPage.tsx`        |
| Reconcile with 5-status precedence, review notes, blind spots, export `.md`    | done   | `packages/analyzer/src/contracts.ts`, `contracts.test.ts`                                |
| All contract status & immutability tests                                       | done   | `packages/analyzer/src/contracts.test.ts`, `apps/server/src/modules/contracts/*.test.ts` |

## Phase 7B — Human-confirmed links and Trust Score

| Requirement                                                                          | Status | Notes / Proving Test                                                                 |
| ------------------------------------------------------------------------------------ | ------ | ------------------------------------------------------------------------------------ |
| Unresolved link candidates, confirm/reject/undo, persistence & staleness on re-index | done   | `packages/analyzer/src/trust.ts`, `apps/server/src/modules/trust/*`, `trust.test.ts` |
| On-demand Trust Score backtest (parent-only, 20-commit min, caveats)                 | done   | `packages/analyzer/src/trust.test.ts`, `apps/server/src/modules/trust/trust.test.ts` |

## Phase 8 — AI and assistant

| Requirement                                                                             | Status | Notes / Proving Test                                                                   |
| --------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------- |
| Gemini provider (`@google/genai`), `AI_DATA_POLICY` privacy gate, token caps            | done   | `apps/server/src/modules/assistant/routes.ts` (honest `not configured` & consent gate) |
| Hybrid retrieval (pgvector `halfvec(768)` HNSW iterative + FTS + trigram + RRF + 1-hop) | done   | `packages/analyzer/src/retrieval.ts`, `ai-workspace.test.ts`                           |
| Streaming SSE assistant, ID-only citation validation, refusal on weak evidence, history | done   | `packages/analyzer/src/retrieval.ts`, `apps/web/src/pages/RepoAssistantPage.tsx`       |

## Phase 9 — Documentation and insights

| Requirement                                                                              | Status | Notes / Proving Test                                                           |
| ---------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------ |
| Doc generator (9 types, background job, edit/version, Mermaid, export `.md`/zip)         | done   | `packages/analyzer/src/docs.ts`, `apps/web/src/pages/RepoDocsPage.tsx`         |
| Code insights (complexity, duplicates, TODOs, unused, risky patterns, cycles, dismissal) | done   | `packages/analyzer/src/insights.ts`, `apps/web/src/pages/RepoInsightsPage.tsx` |

## Phase 10 — Hardening

| Requirement                                                                     | Status | Notes / Proving Test                                                                    |
| ------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------- |
| Full E2E suite, security review, accessibility audit, 500/2000-file perf checks | done   | `e2e/smoke.spec.ts` (7 tests), `security.test.ts`, `packages/analyzer/src/perf.test.ts` |
| Real running app screenshots embedded on Landing page                           | done   | `apps/web/public/screenshots/*.png`, `apps/web/src/pages/LandingPage.tsx`               |

## Phase 11 — Deployment and documentation

| Requirement                                                                                         | Status      | Notes / Proving Test    |
| --------------------------------------------------------------------------------------------------- | ----------- | ----------------------- |
| `docs/API_DOCUMENTATION.md`, `docs/DATABASE_SCHEMA.md`, `docs/DEPLOYMENT.md`, `docs/LIMITATIONS.md` | not started | `SPEC.md` §14, §19, §20 |
| Render + Neon Postgres deployment guide & acceptance criteria report                                | not started | `SPEC.md` §18, §19      |
