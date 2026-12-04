# DIU Marketplace — Final Release Candidate Security Review

## 1. Executive Summary

Independent code, dependency, configuration, and runtime security review completed on Release Candidate `v1.0.0-rc.1` (code commit `a0a41a8ad0d114f13e778af9a972c2eca7712514`, annotated tag `v1.0.0-rc.1` at `b930c26154873be21c41fb52cdfa890e98308b5e`).

- **Critical / Moderate / Low Dependencies**: `0 critical`, `0 moderate`, `0 low`.
- **Production Runtime Dependencies (`npm audit --omit=dev --omit=optional`)**: **`0 vulnerabilities`** (`found 0 vulnerabilities`).
- **Resolved Production Advisory (`zod` `HIGH`)**:
  - **Advisory**: `GHSA-mrhx-c7xc-m3w5` (`HIGH`, CWE-770 — Uncontrolled Resource Consumption / memory exhaustion via `zod <4.6.6` collection parsing).
  - **Remediation Applied**: Upgraded direct production dependency `zod@3.25.76` -> `zod@4.6.7`, updated `z.record(z.string(), z.unknown())` in `src/lib/validation/schemas.ts`, and added a `131,072`-byte (`128 KB`) raw JSON body cap in `src/lib/envelope.ts` (`413 PAYLOAD_TOO_LARGE` before JSON/Zod parsing).

---

## 2. Empirical Resolution of `npm audit --omit=dev` Discrepancy

Inspection via `npm ls`, `npm explain`, `npm audit --json`, `npm audit --omit=dev --json`, `npm audit --omit=dev --omit=optional`, `pnpm audit`, and `package-lock.json` proved why `npm audit --omit=dev` still reports `4 high` advisories:

1. **Root Cause (`peerOptional` + `devDependencies` overlap)**:
   - Production package `@prisma/client@6.19.3` declares `peerDependencies: { prisma: "*" }` with `peerDependenciesMeta.prisma.optional: true`.
   - Root `package.json` declares `"prisma": "6.19.3"` in `devDependencies`.
   - Because `prisma@6.19.3` satisfies `@prisma/client`'s optional peer dependency, `package-lock.json` sets **`dev: undefined, devOptional: true`** on `node_modules/prisma`, `node_modules/@prisma/config`, `node_modules/deepmerge-ts`, and `node_modules/effect`.
   - `npm audit --omit=dev` omits ONLY `dev: true` entries and **retains `devOptional: true` nodes** (hence `4 high` in both `npm audit` and `npm audit --omit=dev`).
   - Running **`npm audit --omit=dev --omit=optional`** omits `devOptional` CLI/optional-peer nodes and reports **`found 0 vulnerabilities`**.
2. **Workspace `node_modules/.pnpm` & Unused `@hookform/resolvers` Nuance**:
   - Local workspace `node_modules/` carries historical `.pnpm` symlinks alongside npm packages (`npm ls` reports `ELSPROBLEMS` extraneous nodes locally, whereas clean Docker/CI runs `npm ci --ignore-scripts`).
   - Under `pnpm` resolution (`pnpm-lock.yaml`), unused package `@hookform/resolvers@5.9.2` declares optional peer `effect: ^3.10.3`, which links to `effect@3.21.0` (`pnpm audit --prod` flags `.>@hookform/resolvers>effect`). Source search across `src/`, `scripts/`, and `prisma/` confirmed **zero imports** of `@hookform/resolvers`, `effect`, `deepmerge-ts`, `@prisma/config`, or `prisma` in application runtime code.
3. **Container Packaging Note ([Dockerfile](file:///F:/Projects/DIU%20Marketplace/Dockerfile))**:
   - `Dockerfile` currently installs with `npm ci --ignore-scripts` and copies `/app/node_modules` into the `runner` stage, meaning `prisma`, `@prisma/config`, `deepmerge-ts`, and `effect` reside on disk inside the container image (unused at HTTP request runtime) until pruned (`npm prune --omit=dev --omit=optional`) or upgraded post-RC1.

---

## 3. Security Exception Register (Unresolved `HIGH` Advisories — NOT Fixed in RC1)

| GHSA Identifier | Affected Package & Version | Dependency Classification | Runtime Exposure | Mitigation | Residual Risk | Responsible Reviewer | Required Approval |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`GHSA-ggr8-5vv4-36mx`** | `deepmerge-ts@7.1.5` (`<8.0.0`, CWE-674 stack exhaustion) | Transitive via `prisma@6.19.3` (`devDependencies` & optional peer of `@prisma/client` -> `devOptional: true` in `package-lock.json`) | **None** in Next.js handlers (`src/` imports `@prisma/client` & `@prisma/adapter-pg` only). Present on disk in builder `node_modules`. | Invoked only by deploy-time `prisma` CLI against trusted local `schema.prisma`; `npm audit --omit=dev --omit=optional` reports `0`. | CLI recursion DoS only if fed untrusted Prisma config; unused bytes in container image until pruned. | Security Administrator & Technical Infrastructure Owner | Signed Security Exception for RC1; resolve in post-RC1 Prisma/Dockerfile sprint |
| **`GHSA-7589-6fvf-x4pw`** | `effect@3.21.0` (`<=3.22.0`, CWE-1333 ReDoS in `Schema.TemplateLiteral`) | Transitive via `prisma@6.19.3 -> @prisma/config@6.19.3` (`devOptional: true`); also optional peer link from unused `@hookform/resolvers@5.9.2` in `pnpm-lock.yaml` | **None** in `src/`, `scripts/`, or `prisma/seed.ts` (zero imports of `effect` or `@hookform/resolvers`). | Zero runtime execution of `effect`; CI/Docker builds isolate CLI execution to trusted configs. | Residual CLI/lockfile advisory (`@prisma/config@7.10.1` itself still pins `effect@3.20.0`). | Security Administrator & Technical Infrastructure Owner | Signed Security Exception for RC1; resolve when Prisma/deps support `effect >= 3.22.1` |
| **`GHSA-ggr8-5vv4-36mx` / `GHSA-7589-6fvf-x4pw` (npm chain nodes)** | `@prisma/config@6.19.3` & `prisma@6.19.3` (`6.13.0-dev.1 - 7.10.0`) | `prisma` in `devDependencies` + optional peer of `@prisma/client` (`devOptional: true`) | Deploy-time CLI (`prisma generate` / `migrate deploy`) only; zero runtime HTTP exposure. | Hold Prisma `6.19.3` for RC1 stability; never execute `npm audit fix --force`. | Audit flag remains visible in full/omit-dev scans until Prisma v7+/v8+ & `effect >= 3.22.1` upgrade. | Security Administrator & Technical Infrastructure Owner | Signed Security Exception for RC1 |

---

## 4. Prisma v7 Upgrade Assessment & Post-RC1 Plan

Empirical inspection of registry packages (`prisma@7.10.1`, `@prisma/config@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pglite-prisma-adapter@0.7.2`) confirms **Prisma v7 is NOT safe for `v1.0.0-rc.1`**:
1. **Incomplete Security Fix in `7.10.1`**: `npm audit fix --force` targets `prisma@7.10.1`, whose `@prisma/config@7.10.1` upgrades `deepmerge-ts` to `8.0.2` **but still pins `effect@3.20.0`** (`<=3.22.0`), leaving `GHSA-7589-6fvf-x4pw` unresolved!
2. **Breaking Schema & Config Contract**: Prisma 7 removes `url = env("DATABASE_URL")` from `prisma/schema.prisma`, requiring `prisma.config.ts` and updated TypeScript/client generation configuration across all 59 models.
3. **Breaking Driver & PGlite Adapter Coupling**: `pglite-prisma-adapter@0.6.0` requires `@prisma/driver-adapter-utils@6.10.1` (`@prisma/client >= 6.10.0`); Prisma v7 forces simultaneous upgrades to `@prisma/client@7+`, `@prisma/adapter-pg@7+`, and `pglite-prisma-adapter@0.7.2` (`@prisma/client >= 7.1.0`, `@prisma/driver-adapter-utils@7.2.0`), risking runtime and test regressions across [db.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/db.ts) and PGlite bootstrap scripts.
4. **Post-RC1 Upgrade Plan**:
   - Execute on a dedicated post-RC1 branch targeting a Prisma release whose `@prisma/config` resolves both `deepmerge-ts >= 8.0.0` AND `effect >= 3.22.1` (and remove unused `@hookform/resolvers` or confirm `effect >= 3.22.1`).
   - Migrate `schema.prisma` + add `prisma.config.ts`, bump `prisma`, `@prisma/client`, `@prisma/adapter-pg`, and `pglite-prisma-adapter` in lockstep, update `Dockerfile` to prune dev/optional CLI deps from the `runner` stage, and re-run full PostgreSQL 16 + PGlite + Playwright verification suites.

---

## 5. Verified Application Security Controls

| Domain | Control & File | Verified Behavior |
| :--- | :--- | :--- |
| **Authentication & Sessions** | `src/lib/crypto.ts`, `src/lib/auth/session.ts` | `scrypt` salted password hashing + timing-safe verification; SHA-256 session & reset token storage; revocation on logout/password reset; `__Host-diu-session` + `Secure` cookies enforced automatically whenever `APP_URL` uses HTTPS (`https://`). |
| **Admin MFA Hardening** | `src/lib/auth/session.ts` | Supports real RFC 6238 HMAC-SHA1 6-digit TOTP verification (`totp:<base32>`). `ALLOW_DEV_MFA_STUB=true` is restricted to loopback hosts (`localhost`/`127.0.0.1`); **any non-loopback `NODE_ENV=production` deployment ignores `ALLOW_DEV_MFA_STUB`** and fails closed (`403 MFA_REQUIRED`). |
| **Request Size & Input Validation** | `src/lib/envelope.ts`, `src/lib/validation/parse.ts`, `src/lib/validation/schemas.ts` | Enforces `128 KB` JSON payload ceiling (`413 PAYLOAD_TOO_LARGE`) before JSON parsing and validates all payloads via `zod@4.6.7` strict schemas. |
| **CSRF & Origin Defense** | `src/lib/auth/session.ts` | Double-submit `X-CSRF-Token` validation against SHA-256 cookie digest + Origin check enforced on all cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` routes. |
| **RBAC & IDOR Concealment** | `src/lib/auth/session.ts`, `src/app/api/v1/**` | Unverified students blocked (`403 ELIGIBILITY_REQUIRED`); non-admin students blocked (`403 ADMIN_CAPABILITY_REQUIRED`); non-member cross-shop management requests return concealed `404`. |
| **DTO Exposure (`GAP-01`)** | `src/lib/dto/allowlists.ts`, `src/domain/catalogue/projections.ts` | Explicit server allowlists prevent `EligibilityReviewNote` and `RestrictedEvidenceReference.storageObjectRef` from reaching applicant or public payloads. |
| **Media Quarantine & Fail-Closed AV** | `src/domain/media/pipeline.ts`, `src/lib/integrations/clamav.ts`, `src/lib/integrations/image-processor.ts`, `src/lib/integrations/storage.ts` | Private quarantine bucket uploads checked by capability token, magic-byte inspection, live ClamAV `zINSTREAM` scanning (fails closed `503` on daemon unavailability), full-buffer polyglot detection (`<script>`, `<svg>`, `<?php`, EICAR, MZ headers), binary EXIF/`tEXt` metadata stripping, and `READY + CLEAN`-gated `/public` serving (`404` otherwise). |
| **Structured Log Redaction** | `src/lib/logger.ts` | Redacts exact secret/token keys plus any key matching `/password|secret|token|cookie|authorization|credential|privatekey|apikey|rawstudentid/i`. |
| **Production Env Guard** | `src/lib/env.ts`, `scripts/verify-prod-env.ts` | `validateProductionEnvironment()` fails closed (`exit 1`) on staging/dev defaults, `USE_PGLITE=true`, `ALLOW_DEV_MFA_STUB=true`, HTTP `APP_URL`, or missing Redis/S3/ClamAV/SMTP production configuration. |
| **HTTP Security Headers** | `next.config.ts` | Sets `poweredByHeader: false`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and strict CSP (`frame-ancestors 'none'`). |
