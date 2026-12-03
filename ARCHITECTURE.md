# DIU Marketplace — Architecture Documentation

## 1. System Topology (Modular Monolith)

DIU Marketplace is implemented as a cleanly layered **Next.js App Router + TypeScript Modular Monolith** backed by PostgreSQL (and in-process WebAssembly PostgreSQL via PGlite for zero-Docker local development/testing):

```text
[Browser / Mobile Client]
          |
          v
+-------------------------------------------------------------+
| Next.js 16 App Router (UI Pages + /api/v1/* Route Handlers) |
+-------------------------------------------------------------+
  | Auth & CSRF | Zod Request DTOs | Idempotency | Rate Limit
  v
+-------------------------------------------------------------+
| Domain Layer (src/domain/*)                                 |
| - shop/lifecycle.ts (GAP-20 state machine & visibility)     |
| - shop/ownership.ts (GAP-02 atomic ownership transfer)      |
| - media/pipeline.ts (WF-04 quarantine -> magic -> READY)    |
| - catalogue/projections.ts (GAP-01 allowlist projections)   |
| - outbox/worker.ts (WF-13 idempotent async dispatcher)      |
+-------------------------------------------------------------+
  | Prisma ORM v6 (UUID PKs, UTC timestamps, NUMERIC(12,2))
  v
+-------------------------------------------------------------+
| PostgreSQL 16+ (External pg pool OR PGlite WASM adapter)    |
| Private Quarantine & Approved Derivative Media Storage      |
+-------------------------------------------------------------+
```

---

## 2. Directory Structure

- `prisma/`
  - `schema.prisma`: Complete 53-table D-16 data model (`T01`–`T53`) plus isolated provisional & local-dev auth tables.
  - `migrations/0001_initial_d16_schema/migration.sql`: Base DDL, enums, tables, foreign keys, indexes.
  - `migrations/0002_d16_constraints_and_partial_indexes/migration.sql`: Partial unique indexes and `DATA-002`–`DATA-028` CHECK constraints.
  - `bootstrap-pglite.ts`: Runs SQL migrations safely against local PGlite.
  - `seed.ts`: Deterministic synthetic seed dataset (roles, categories, tags, policies, verified/pending students, shops, approved/rejected products, moderation/appeal examples, local derivative assets).
- `src/lib/`
  - `env.ts`: Runtime environment parser with production secret guards (`disallowInsecureDevFallbackInProd`).
  - `db.ts`: Dual PostgreSQL (`@prisma/adapter-pg`) / PGlite (`pglite-prisma-adapter`) singleton + automatic migration bootstrapper.
  - `crypto.ts`: `scrypt` password hashing, HMAC cursor signing, SHA-256 helpers, opaque token generation.
  - `errors.ts` & `envelope.ts`: RFC-7807 / D-18 compliant uniform `{ data, meta, error }` error and response envelope helpers.
  - `idempotency.ts` & `rate-limit.ts` & `pagination.ts`: Request replay safety, sliding-window throttling, and opaque signed cursor pagination.
  - `validation/`: `parse.ts` and `schemas.ts` (Zod `.strict()` schemas for all 43 OpenAPI request payloads).
  - `dto/allowlists.ts`: Strict field allowlists preventing accidental column/PII exposure across all 56 response DTO families.
  - `auth/session.ts`: Hybrid Cookie+CSRF / Bearer auth resolver, MFA enforcement for admin routes, RBAC checks, and audit event logger.
- `src/domain/`
  - `shop/lifecycle.ts`, `shop/ownership.ts`
  - `media/pipeline.ts`
  - `catalogue/projections.ts`
  - `outbox/worker.ts`
- `src/app/`
  - `api/v1/**`: 89 REST endpoints + `health`, `openapi`, and `media/quarantine-upload/[mediaId]`.
  - Public storefront pages (`/`, `/discover`, `/shops`, `/shops/[slug]`, `/products/[productId]`, `/categories`, `/about`).
  - Auth pages (`/auth/register`, `/auth/login`, `/auth/forgot-password`).
  - Student & Seller dashboard (`/dashboard`, `/dashboard/profile`, `/dashboard/eligibility`, `/dashboard/invitations`, `/dashboard/notifications`, `/dashboard/shops/new`, `/dashboard/shops/[shopId]`).
  - Admin console (`/admin`).
- `src/workers/run-once.ts`: Single-batch transactional outbox and job processor CLI (`npm run worker:outbox`).
- `scripts/next-run.mjs`: Cross-platform wrapper configuring `@next/swc-wasm-nodejs` and `--webpack` on Windows hosts with native addon restrictions.

---

## 3. Architectural Design Decisions & Boundaries

1. **Public Projection Isolation**:
   - Every public shop/product endpoint filters exclusively through published snapshots (`PublishedShopView`, `PublishedProductView`) and explicitly enforces `shopStatus === 'PUBLISHED'`, `productStatus === 'PUBLISHED'`, `assetStatus === 'READY'`.
2. **Privacy-Conscious Campus Analytics**:
   - Daily aggregated `ShopDailyMetric` & `ProductDailyMetric` counters (`contactClickCount`, `productViewCount`) avoid storing individual buyer browsing histories or behavioural visitor profiles.
3. **Fail-Closed Media Pipeline**:
   - Uploads enter private quarantine storage (`QUARANTINED`) with `404` on `/public`. Only after magic-byte signature verification, malware screening, and derivative generation (`READY`) does public serving unlock.
4. **External Integration Isolation**:
   - Local credential auth, email challenges, quarantine upload storage, and AV signature scanning run behind internal adapters with clear environment switches so external institutional DIU SSO, S3/R2, SES/SMTP, or ClamAV can replace them without changing domain routes.
