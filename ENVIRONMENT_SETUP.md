# DIU Marketplace — Environment Setup Guide

## 1. Prerequisites

- **Node.js**: 20+ (tested on Windows x64 Node 22/24)
- **npm**: 10+
- **PostgreSQL 16+** *(optional for local dev)*: When no external PostgreSQL server or Docker daemon is available, set `USE_PGLITE=true` to run on in-process WebAssembly PostgreSQL (`@electric-sql/pglite`).

---

## 2. Environment Files

- Template for local development: `.env.example`
- Template for production staging/deployment: `.env.production.example`
- Copy `.env.example` to `.env` (never commit `.env` or real secrets).

### Key Environment Variables

| Variable | Purpose | Local Dev Default | Production Requirement |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Runtime mode | `development` | `production` |
| `APP_URL` | Canonical origin URL | `http://localhost:3000` | Explicit HTTPS origin |
| `USE_PGLITE` | Use local in-process PostgreSQL | `true` | `false` |
| `PGLITE_DATA_DIR` | PGlite directory (or `memory://`) | `./storage/pglite` | N/A |
| `DATABASE_URL` | PostgreSQL connection URL | Local Postgres placeholder | Managed TLS PostgreSQL URL |
| `SESSION_SECRET` | Session/HMAC signing key (`>=16` chars) | Dev fallback (rejected in prod) | 32+ byte secret |
| `CSRF_SECRET` | CSRF signing key (`>=16` chars) | Dev fallback (rejected in prod) | 32+ byte secret |
| `SESSION_TTL_HOURS` | Session lifetime in hours | `168` | Security-reviewed integer |
| `ADMIN_MFA_STEPUP_MINUTES` | Admin MFA step-up timeout | `15` | Security-reviewed integer |
| `MEDIA_STORAGE_ROOT` | Private quarantine + derivative root | `./storage/media` | Object storage / mounted volume |
| `MEDIA_SCANNER_MODE` | `local_signature_and_magic_verifier` or `unavailable` | `local_signature_and_magic_verifier` | Production scanner integration |
| `INVITATION_EXPIRY_HOURS` | Server-derived team invite lifetime | `168` | Policy-approved integer |
| `SHOP_DELETION_RECOVERY_DAYS` | Shop deletion restore window | `30` | Policy/legal-approved integer |

---

## 3. Windows Host Notes (Native Addon Control)

If Windows Smart App Control / WDAC blocks unsigned native `.node` addons in `node_modules`:
- **Next.js build/dev**: `scripts/next-run.mjs` automatically binds `NEXT_TEST_WASM_DIR` to `node_modules/@next/swc-wasm-nodejs` and runs `--webpack` so Next.js compiles without native SWC `.node` binaries.
- **Test runner**: `npm test` uses `npx tsx --test` (`node:test`) instead of native Rollup bindings.
- **Playwright**: `playwright.config.ts` checks for local `ms-playwright/chromium-*` executables when `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` is not explicitly set.

---

## 4. Quick Local Setup Commands

```bash
npm install
npm run db:generate
npm run db:bootstrap:pglite
npm run db:seed
npm run dev
```

For production external PostgreSQL:

```bash
export USE_PGLITE=false
npm run db:migrate
npm run db:seed
npm run build
npm run start
```
