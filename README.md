# Ripplecite

**See the Ripple. Cite the Evidence. Close the Loop.**

Ripplecite connects to a GitHub repository, analyzes it statically, and shows how files, symbols, routes, services, and data models connect — before or after a change — culminating in verifiable **Change Contracts**.

Specification: [docs/SPEC.md](docs/SPEC.md) · Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Progress: [docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md)

## Status

Currently in **Phase 0 (Plan and scaffold)**. No product features are implemented yet.

## Prerequisites

- **Node.js** `>=24.22.0` (Node 24 LTS)
- **pnpm** `10.x`
- **Git** `>=2.30`
- **Docker** with Compose v2 (for local PostgreSQL + `pgvector`)

## Getting Started

```bash
# 1. Install dependencies
pnpm install --frozen-lockfile

# 2. Configure environment
cp .env.example .env

# 3. Start local Postgres (pgvector)
docker compose up -d postgres

# 4. Run quality gates
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm test:e2e
```

## Workspace Layout

- `apps/web` — React + Vite + Tailwind CSS v4 frontend
- `apps/server` — Express 5 API (`src/api.ts`) and background worker (`src/worker.ts`)
- `packages/analyzer` — Pure static analysis library (no DB or network access)
- `packages/shared` — Shared Zod schemas and TypeScript types
- `e2e` — Playwright end-to-end tests

## Scripts

| Command             | Description                               |
| ------------------- | ----------------------------------------- |
| `pnpm dev:api`      | Start the API server in watch mode        |
| `pnpm dev:worker`   | Start the background worker in watch mode |
| `pnpm dev:web`      | Start the Vite dev server                 |
| `pnpm build`        | Build all packages and apps               |
| `pnpm typecheck`    | Run TypeScript type checks                |
| `pnpm lint`         | Run ESLint                                |
| `pnpm format:check` | Check Prettier formatting                 |
| `pnpm format`       | Apply Prettier formatting                 |
| `pnpm test`         | Run Vitest unit tests                     |
| `pnpm test:e2e`     | Run Playwright smoke tests                |

## Key Technical Notes

- TypeScript is intentionally pinned to `~6.0` because the static analyzer uses the TypeScript compiler API via `ts-morph`.
- No Redis is used; PostgreSQL (`pgvector` + `pg_trgm`) backs both data storage and `pg-boss` job queues.
- All structural features (indexing, graph, impact analysis, Change Contracts, Trust Score) work with AI switched off.
