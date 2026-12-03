# DIU Marketplace — Final Release Candidate Security Review

## 1. Executive Summary

Independent code, dependency, configuration, and runtime security review completed on the Release Candidate (`v1.0.0-rc.1`).

- **Critical / Moderate Dependencies**: `0 critical`, `0 moderate`, `0 low` (`vitest` / `@vitejs/plugin-react` dev packages removed cleanly).
- **High Advisories Remaining (`npm audit` / `npm audit --omit=dev`)**: `5 high` transitive/semver advisories (`deepmerge-ts <8.0.0` & `effect <=3.22.0` under `@prisma/config` -> `prisma@6.19.3`; `zod <4.6.6` under `zod@3.25.x`). Upgrading `prisma@7+` or `zod@4+` requires breaking major migrations; mitigated in code via strict schema `.max()` collection/string bounds and rejecting oversized payloads prior to parsing.

---

## 2. Verified Application Security Controls

| Domain | Control & File | Verified Behavior |
| :--- | :--- | :--- |
| **Authentication & Sessions** | `src/lib/crypto.ts`, `src/lib/auth/session.ts` | `scrypt` salted password hashing + timing-safe verification; SHA-256 session & reset token storage; revocation on logout/password reset; `__Host-diu-session` + `Secure` cookies enforced automatically whenever `APP_URL` uses HTTPS (`https://`). |
| **Admin MFA Hardening** | `src/lib/auth/session.ts` | Supports real RFC 6238 HMAC-SHA1 6-digit TOTP verification (`totp:<base32>`). `ALLOW_DEV_MFA_STUB=true` is additionally restricted to loopback hosts (`localhost`/`127.0.0.1`); **any non-loopback `NODE_ENV=production` deployment ignores `ALLOW_DEV_MFA_STUB`** and fails closed (`403 MFA_REQUIRED`). |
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
3. **Production Prisma Major Upgrade Planning**: Schedule `prisma` (`v7+`) and `zod` (`v4+`) upgrade window post-RC1 to clear the 5 remaining `high` transitive advisories.
