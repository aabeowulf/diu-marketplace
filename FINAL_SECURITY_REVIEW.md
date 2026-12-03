# DIU Marketplace — Final Release Candidate Security Review

## 1. Executive Summary

Independent code, dependency, configuration, and runtime security review completed on Release Candidate `v1.0.0-rc.1` (code commit `a0a41a8ad0d114f13e778af9a972c2eca7712514`).

- **Critical / Moderate / Low Dependencies**: `0 critical`, `0 moderate`, `0 low`.
- **Resolved Production Advisory (`zod` `HIGH`)**:
  - **Advisory**: `GHSA-mrhx-c7xc-m3w5` (`HIGH`, CWE-770 — Uncontrolled Resource Consumption / memory exhaustion via `zod <4.6.6` collection parsing).
  - **Dependency Scope**: Direct production dependency (`zod` in `package.json` `dependencies`), used by API request validation in `src/lib/validation/parse.ts` and `src/lib/validation/schemas.ts`.
  - **Remediation Applied**: Upgraded `zod` from `3.25.76` to `^4.6.7` (resolved `4.6.7`), updated two `z.record(z.string(), z.unknown())` calls in `src/lib/validation/schemas.ts`, and added a `131,072`-byte (`128 KB`) raw JSON body cap in `src/lib/envelope.ts` (`413 PAYLOAD_TOO_LARGE` before JSON/Zod parsing). Verified cleanly across `typecheck`, `lint`, `26/26` unit/integration tests, `next build`, and `4/4` Playwright E2E tests.
- **Remaining High Advisories (`4 high` in `npm audit` & `npm audit --omit=dev`)**:
  1. `deepmerge-ts <8.0.0` (`GHSA-ggr8-5vv4-36mx`, `HIGH` — stack exhaustion when merging recursive object graphs). Chain: `prisma@6.19.3 -> @prisma/config@6.19.3 -> deepmerge-ts`.
  2. `effect <=3.22.0` (`GHSA-7589-6fvf-x4pw`, `HIGH` — ReDoS in `Schema.TemplateLiteral` compiled regex). Chain: `prisma@6.19.3 -> @prisma/config@6.19.3 -> effect`.
  3. `@prisma/config >=6.13.0-dev.1` (dependency chain node carrying `deepmerge-ts` and `effect`).
  4. `prisma 6.13.0-dev.1 - 7.10.0` (dependency chain node depending on `@prisma/config`).
  - **Production vs. Dev Exposure**: `prisma@6.19.3` is declared in `devDependencies` (`package.json#L59`) as CLI/migration tooling (`prisma generate`, `prisma migrate deploy`) — no runtime file in `src/` imports `prisma`, `@prisma/config`, `deepmerge-ts`, or `effect` (runtime uses `@prisma/client@6.19.3` + `@prisma/adapter-pg@6.19.3`). Note that `npm audit --omit=dev` still flags the chain in npm's lockfile metadata, so it is tracked here explicitly rather than suppressed.
  - **Why Not `npm audit fix --force`**: `npm audit` reports `fixAvailable: prisma@7.10.1` (`isSemVerMajor: true`), which breaks `@prisma/client@6.19.3`, `@prisma/adapter-pg@6.19.3`, and `pglite-prisma-adapter@0.6.0` compatibility. Recommended path: schedule a dedicated post-RC1 Prisma v7 migration sprint and re-run full PostgreSQL 16 + PGlite test suites.

---

## 2. Verified Application Security Controls

| Domain | Control & File | Verified Behavior |
| :--- | :--- | :--- |
| **Authentication & Sessions** | `src/lib/crypto.ts`, `src/lib/auth/session.ts` | `scrypt` salted password hashing + timing-safe verification; SHA-256 session & reset token storage; revocation on logout/password reset; `__Host-diu-session` + `Secure` cookies enforced automatically whenever `APP_URL` uses HTTPS (`https://`). |
| **Admin MFA Hardening** | `src/lib/auth/session.ts` | Supports real RFC 6238 HMAC-SHA1 6-digit TOTP verification (`totp:<base32>`). `ALLOW_DEV_MFA_STUB=true` is additionally restricted to loopback hosts (`localhost`/`127.0.0.1`); **any non-loopback `NODE_ENV=production` deployment ignores `ALLOW_DEV_MFA_STUB`** and fails closed (`403 MFA_REQUIRED`). |
| **Request Size & Input Validation** | `src/lib/envelope.ts`, `src/lib/validation/parse.ts`, `src/lib/validation/schemas.ts` | Enforces `128 KB` JSON payload ceiling (`413 PAYLOAD_TOO_LARGE`) before JSON parsing and validates all payloads via `zod@4.6.7` strict schemas. |
| **CSRF & Origin Defense** | `src/lib/auth/session.ts` | Double-submit `X-CSRF-Token` validation against SHA-256 cookie digest + Origin check enforced on all cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` routes. Verified via automated integration suite (`403 CSRF_INVALID`). |
| **RBAC & IDOR Concealment** | `src/lib/auth/session.ts`, `src/app/api/v1/**` | Unverified students blocked (`403 ELIGIBILITY_REQUIRED`); non-admin students blocked (`403 ADMIN_CAPABILITY_REQUIRED`); non-member cross-shop management requests return concealed `404`. |
| **DTO Exposure (`GAP-01`)** | `src/lib/dto/allowlists.ts`, `src/domain/catalogue/projections.ts` | Explicit server allowlists prevent `EligibilityReviewNote` and `RestrictedEvidenceReference.storageObjectRef` from reaching applicant or public payloads. |
| **Media Quarantine & Fail-Closed AV** | `src/domain/media/pipeline.ts`, `src/lib/integrations/clamav.ts`, `src/lib/integrations/image-processor.ts`, `src/lib/integrations/storage.ts` | Private quarantine bucket uploads checked by capability token, magic-byte inspection, live ClamAV `zINSTREAM` scanning (fails closed `503` on daemon unavailability), full-buffer polyglot detection (`<script>`, `<svg>`, `<?php`, EICAR, MZ headers), binary EXIF/`tEXt` metadata stripping, and `READY + CLEAN`-gated `/public` serving (`404` otherwise). |
| **Structured Log Redaction** | `src/lib/logger.ts` | Redacts exact secret/token keys (`passwordHash`, `mfaTotpSecretRef`, `smtpPass`, `s3SecretAccessKey`, `bearerToken`, `devVerificationToken`, `devResetToken`) plus any key matching `/password|secret|token|cookie|authorization|credential|privatekey|apikey|rawstudentid/i`. |
| **Production Env Guard** | `src/lib/env.ts`, `scripts/verify-prod-env.ts` | `validateProductionEnvironment()` fails closed (`exit 1`) on staging/dev defaults, `USE_PGLITE=true`, `ALLOW_DEV_MFA_STUB=true`, HTTP `APP_URL`, or missing Redis/S3/ClamAV/SMTP production configuration. |
| **HTTP Security Headers** | `next.config.ts` | Sets `poweredByHeader: false`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and strict CSP (`frame-ancestors 'none'`). |

---

## 3. Residual Risk & Required Pre-Production Actions

1. **Identity Provider Transition**: Replace `auth_adapter_*` local credentials with live DIU OIDC SSO (`DIU_OIDC_ENABLED=true`) before external rollout.
2. **Real TOTP Enrollment**: Ensure every production admin account holds an encrypted/vaulted `totp:<base32>` reference in `mfaTotpSecretRef` (or hardware SSO MFA).
3. **Production Prisma Major Upgrade Planning**: Schedule a dedicated `prisma@7+` migration window post-RC1 to clear the 4 non-runtime `prisma@6.19.3` CLI transitive `high` advisories (`deepmerge-ts`, `effect`, `@prisma/config`, `prisma`).
