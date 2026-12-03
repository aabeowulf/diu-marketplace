# DIU Marketplace — Real PostgreSQL 16 Staging Verification Status

## 1. Staging Execution Verdict: **VERIFIED READY FOR STAGING**

All core services in [docker-compose.staging.yml](file:///F:/Projects/DIU%20Marketplace/docker-compose.staging.yml) were booted locally via Docker Desktop (`29.9.2` / WSL2) and verified end-to-end with `USE_PGLITE=false`:

| Component / Gate | Runtime Executed | Observed Result |
| :--- | :--- | :--- |
| **PostgreSQL Database Engine** | Docker `postgres:16-alpine` (`PostgreSQL 16.16 on x86_64-pc-linux-musl`) | `healthy`; UTC timezone; `60` public base tables (`53` authoritative D-16 + `6` provisional/adapter + `_prisma_migrations`) |
| **Prisma Migrations (`0001`, `0002`)** | `npx prisma migrate deploy` (Pass 1 & Pass 2) | Pass 1 applied both migrations cleanly; Pass 2 reported `No pending migrations to apply.` (idempotent) |
| **Distributed Rate Limiting** | Docker `redis:7-alpine` (`127.0.0.1:6379`) | `healthy`; live `INCR` + `PEXPIRE` enforcement verified (`429` on threshold breach) |
| **S3-Compatible Object Storage** | Docker `chrislusf/seaweedfs:latest` (`127.0.0.1:9000`, `9333`) | `healthy`; AWS SigV4 private bucket creation, quarantine `PUT`/`GET`, EXIF-stripped derivative `PUT`/`GET`, `DELETE` verified |
| **SMTP Email Delivery** | Docker `axllent/mailpit:latest` (`1025` SMTP / `8025` UI) | `healthy`; real RFC 5321 delivery confirmed via Mailpit `/api/v1/messages` |
| **Antivirus Scanning & EXIF Stripping** | Docker `clamav/clamav:stable` (`--profile clamav`, `3310`) | `healthy` (`PONG`); `zINSTREAM` clean PNG (`OK`) and EICAR test virus rejection (`FOUND`) + PNG/JPEG binary EXIF stripping verified |
| **Automated Test Suites (`npm test` + live)** | `tsx --test` (`USE_PGLITE=false`, all 5 live containers) | **`25 pass, 0 fail`** across 5 suites (`adapters` 6, `postgres-staging` 4, `staging-services` 5, `workflows-api` 2, `domain-rules` 8) |
| **Production Build & Playwright E2E** | `USE_PGLITE=false npm run build` + `npm run test:e2e` | Compiled `48/48` routes cleanly; **`4/4` Playwright specs passed (`15.7s`)** against live PostgreSQL 16 + S3 + Redis + Mailpit + ClamAV |
| **TypeScript & ESLint** | `npm run typecheck` & `npm run lint` | `0` TS errors, `0` ESLint errors/warnings |

---

## 2. Production Release Status: **HOLD (External Institutional Credentials & Governance Pending)**

While staging execution is fully verified, public production rollout awaits:
1. Live DIU institutional OIDC/SSO client registration (`DIU_OIDC_ENABLED=true`, `@diu.edu.bd` trust agreement).
2. Live institutional SMTP/SES transport credentials (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`).
3. Cloud production secrets (`SESSION_SECRET`, `CSRF_SECRET`, `DATABASE_URL` with TLS, real per-admin `totp:<base32>` secrets with `ALLOW_DEV_MFA_STUB` disabled).
4. Governance sign-off on isolated provisional elements (`GAP-02` `provisional_shop_ownership_transfer`, `GAP-20` canonical lifecycle, `SHOP_DELETION_RECOVERY_DAYS`).
