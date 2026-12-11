# Project: Name Vitals — US baby name popularity tracker (SSA data, 1880–present) on Cloudflare Pages, D1, and Workers

# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Commands

```bash
# Development
npm run dev:web          # Pages dev server at :8788 (includes local D1)
npm run dev:ingest       # Ingest Worker dev server

# Type checking
npm run typecheck        # Type-check all apps + shared package

# Build
npm run build            # Compile packages/shared only (apps use wrangler bundling)

# Deploy
npm run deploy:web       # Deploy Cloudflare Pages
npm run deploy:ingest    # Deploy Ingest Worker

# Database migrations
npm run migrations:apply:local   # Apply migrations to local D1
npm run migrations:apply         # Apply migrations to remote D1

# Scripts
npm run seed                                    # One-time D1 population from legacy shards (run once pre-deploy)
npm run verify-parity -- --base=<preview-url>  # Validate API parity before DNS cutover

# Test cron trigger
npm run -w @nv/ingest-worker test:scheduled    # Test scheduled handler locally
```

## Architecture

**Name Vitals** — Tracks US baby name popularity using SSA data (1880–present). Monorepo with three deployment units:

| Package              | Type              | Purpose                                             |
| -------------------- | ----------------- | --------------------------------------------------- |
| `apps/web`           | Cloudflare Pages  | Static assets + Pages Functions (API + SSR)         |
| `apps/ingest-worker` | Cloudflare Worker | Weekly SSA data ingestion via cron + queues         |
| `packages/shared`    | npm package       | Shared types, classification, D1 queries, renderers |

### Shared Package (`@nv/shared`)

Path alias `@nv/shared` maps to `packages/shared/src/` in all apps. Key exports:

- **`classify.ts`** — Single source of truth for name status (rising/stable/declining/endangered/extinct) and all trend metrics. Used by ingest at write-time; do not duplicate this logic.
- **`d1-queries.ts`** — Typed D1 query helpers shared by Pages Functions and ingest.
- **`schema.ts`** — TypeScript types mirroring the D1 schema (`NameRow`, `SearchHit`, API contract types).
- **`render-name.ts`** — Full-page SSR renderer for `/name/:name` — used by both edge SSR and client hydration.
- **`viz-payloads.ts`** — Collects/builds the 9 heavy visualization payloads stored in `viz_payloads` (with chunked storage for payloads exceeding `MAX_PAYLOAD_CHUNK_CHARS`).
- **`spark-blob.ts`** — Encodes yearly counts into a 60-byte normalized BLOB (`encodeSpark`/`decodeSpark`). Stored in `names.spark_blob`, used for landing-page sparklines without fetching full series.

### D1 Database (`name-vitals`)

Shared by both apps (same `database_id` in both `wrangler.toml` files). Key tables:

- **`names`** — ~100k rows, one per (name, sex). Holds all pre-classified metrics + `spark_blob`.
- **`name_years`** — ~1.9M rows of (name_id, year, count). Sparse — only years with count > 0.
- **`year_totals`** — Annual total births per sex (~290 rows).
- **`viz_payloads`** — Precomputed JSON (or manifest + `#0`, `#1`, … chunks) for 9 whole-dataset viz API endpoints.
- **`meta`** — Singleton key/value store (min/max year, schema version, `data_version` UUID for cache busting, last SSA ETag).

### Ingest Pipeline

`runIngest()` (uploaded SSA zip in R2 via `/run?r2key=...`, or local dev fetch) → parse `yob*.txt` files → enqueue row chunks → `queue()` consumer inserts into `name_year_raw_staging` → `finalize` staging barrier (`expectedRows` check) → `finalize()` builds `names_staging` / `name_years_staging`, publishes `viz_payloads` & rankings, and swaps staging → live in one transaction. The weekly cron runs analytics/newsletter sweeps since SSA blocks automated Worker downloads directly.

**Zero-downtime swap pattern**: bulk writes go to `names_staging` / `name_years_staging`. At finalize, a single transaction renames staging → live. Indexes are dropped during bulk insert and rebuilt at finalize. The `data_version` UUID in `meta` is updated to bust edge caches.

### Pages Functions Routing (`apps/web/functions/`)

- `_middleware.ts` — CDN caching wrapper, security headers, and `.pages.dev` → `nobodynamed.com` canonical redirects
- `api/search.ts` — `GET /api/search?q=&limit=` prefix autocomplete (range scan on `name_lower`, clamped `limit`)
- `api/name/[name].ts` — `GET /api/name/:name` — full timeseries + precomputed status/metrics
- `api/meta.ts` — `GET /api/meta` — home-page aggregates + top-10 per year
- `api/landing/[kind].ts` — `GET /api/landing/extinct|endangered|rising` (plus `/api/landing/comeback`)
- `api/blog/admin.ts` — Blog admin endpoint gated behind Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`) or bearer secret on all methods
- `name/[name]/index.ts` — `GET /name/:name/` — server-rendered HTML (with `?sex=M|F` switcher support)

### Key Constraints

- SSA publishes new data once per year (typically May) and blocks automated Worker fetches of `ssa.gov`; upload zips to R2 and trigger `/run?r2key=...` via `wrangler dev --remote` (since `workers_dev = false`).
- D1 limit: 10 GB. Current usage ~2 GB. Keep single D1 statements within bound-variable and row-size limits.
- `classify()` runs at ingest time and results are stored — API reads never recompute classification.
