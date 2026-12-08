# DIU Marketplace — Independent Security Audit Report

**Audit Baseline:** `staging/live-acceptance @ 4c01182` | **Verified CI Run:** `#48098932170`  
**Audit Method:** Direct code review + negative unit/integration/container tests + deterministic image fuzzing + dependency vulnerability audit.

---

## 1. Security Control Matrix (Verified)

| Security Control Domain | Implementation Location | Verification Status & Evidence |
| :--- | :--- | :--- |
| **Client IP Extraction & Spoofing Prevention (`F-01`)** | [rate-limit.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/rate-limit.ts), [env.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/env.ts) | **VERIFIED** — Ignores `X-Forwarded-For` unless `TRUSTED_PROXY=true`; peels right-to-left by `TRUSTED_PROXY_HOPS`; optional `TRUSTED_PROXY_CIDRS` fails closed when peer IP is missing/untrusted. |
| **Media Parsing & Sanitization (`F-02`)** | [image-processor.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/image-processor.ts), [next.config.ts](file:///F:/Projects/DIU%20Marketplace/next.config.ts) | **VERIFIED** — `@jsquash/png` WASM + `@jsquash/webp` WASM + `jpeg-js`; `IHDR`-first check, `10 MB` cap, `4096px`/`16 MP` header + pixel validation, `10s` timeout, `250`-input PRNG fuzz (`0` crashes). |
| **Streaming Upload Byte Caps (`F-03`)** | [quarantine-upload/[mediaId]/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/media/quarantine-upload/%5BmediaId%5D/route.ts) | **VERIFIED** — Rejects spoofed `Content-Length` upfront and cancels chunked `req.body.getReader()` streams mid-flight (`413`) without full `arrayBuffer()` buffering. |
| **OIDC Cryptography & Replay (`F-04`)** | [oidc.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/integrations/oidc.ts), [oidc/callback/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/auth/oidc/callback/route.ts) | **VERIFIED** (`Code & Crypto`) / **NOT TESTED** (`Live DIU IdP`) — PKCE S256, `RS256` JWKS cache + rotation refresh, `iss`/`aud`/`azp`/`nonce`/`exp`/`nbf` checks, fail-closed `503` in prod without Redis. |
| **Admin RBAC, MFA & Step-Up (`F-08`)** | [session.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/auth/session.ts), `src/app/api/v1/admin/**` | **VERIFIED** — All admin routes enforce `requireAdminCapability()`, `mfaVerified`, and `stepUpFresh` where required; `/api/v1/admin/roles` tightened from `audit:read` to `roles:read` (`AUDITOR` receives `403`). |
| **MFA Secrets, TOTP Replay & Recovery** | [totp.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/auth/totp.ts) (via `workflows-api.test.ts`) | **VERIFIED** — AES-256-GCM (`totp_enc:v1:`), single-use recovery codes tested under 4-way concurrency (`Promise.all`), Redis `SET NX PX` step lock failing closed `503` on Redis outage. |
| **Session Cookies & CSRF** | [session.ts](file:///F:/Projects/DIU%20Marketplace/src/lib/auth/session.ts), `G3` HTTPS Check | **VERIFIED** — `__Host-diu-session` + `Secure` verified under HTTPS `APP_URL`; `ALLOW_DEV_MFA_STUB` fails closed (`403`) on non-loopback `https://` `APP_URL` in CI `G3`. |
| **Privacy & Residential Guard (`DATA-012`)** | `schemas.ts`, [ContactSellerPanel.tsx](file:///F:/Projects/DIU%20Marketplace/src/components/marketplace/ContactSellerPanel.tsx) | **VERIFIED** — Apartment/flat residential details blocked on shop public location; analytics aggregate counts exclude visitor identity/IP; `GAP-01` DTO allowlists isolate public vs owner vs admin payloads. |
| **Security Headers & CSP** | [next.config.ts](file:///F:/Projects/DIU%20Marketplace/next.config.ts) | **VERIFIED** — Strict `default-src 'self'`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, self-hosted `.woff2` fonts. |
| **Media Isolation & Cache Revocation (`F-11`)** | [public/route.ts](file:///F:/Projects/DIU%20Marketplace/src/app/api/v1/media/%5BmediaId%5D/public/route.ts) | **VERIFIED** — Quarantine buckets stay private; `/public` requires `READY` + `CLEAN` + `PUBLISHED` shop; serves `Cache-Control: public, max-age=60, must-revalidate` + `ETag` (`304`). |

---

## 2. Dependency & Container Image Audit

- **Production Runtime Dependencies (`npm audit --omit=dev --omit=optional`):** **`found 0 vulnerabilities`** verified locally and inside `diu-marketplace:ci-runner` (CI `G1/G2` Run `#48098932170`).
- **Build & Runtime Container Hardening:**
  - `runner` stage runs as unprivileged user `nextjs` (`UID 1001`), excludes Prisma CLI / `tsx` / `typescript` / `eslint` / `@playwright/test` / `.env*` / `prisma/`, and ships only production + non-optional dependencies (`npm ci --omit=dev --omit=optional --ignore-scripts`).
  - Pre-existing dev/migrator CLI advisories isolated inside `deps`/`migrator` are absent from the `runner` production runtime image.

---

## 3. Security Limitations & Required External Actions

1. **`main` Branch Protection (`UNVERIFIED`):** GitHub API query returned `HTTP 403` under the current PAT scope; repository owner must confirm required status checks (`G1/G2`, `G3`, `G4`) and PR approval rules on `main`.
2. **Production `ALLOW_DEV_MFA_STUB` Must Be `false`/Unset:** Code automatically disables dev stub on non-loopback `https://` `APP_URL` (`G3` verified), AND all human administrators must enroll real TOTP authenticators before launch.
3. **Live DIU IdP (`sso.diu.edu.bd`):** Cryptographic/state/replay logic is fully verified locally and in `G4`, while real university OIDC integration remains **`NOT TESTED`** until DIU IT supplies issuer URL, client ID/secret, and callback registration.
4. **ClamAV Signatures & Persistence:** CI `G4` verified live `clamav:1.5.5` `zINSTREAM` detection (clean vs EICAR); production deployment requires scheduled `freshclam` signature updates and monitoring.
