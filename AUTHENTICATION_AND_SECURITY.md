# DIU Marketplace — Authentication & Security Architecture

## 1. Hybrid Authentication Contract (D-18)

The platform supports both browser-based cookie sessions and native/API Bearer tokens through `src/lib/auth/session.ts`:

1. **Web Cookie Mode (`webCookie`)**:
   - Sets an `HttpOnly`, `SameSite=Lax`, `Path=/` signed session cookie (`__Host-diu-session` with `Secure` whenever `APP_URL` is HTTPS or `COOKIE_SECURE=true`; `diu_session` on local HTTP dev).
   - Enforces CSRF double-submit / header verification (`X-CSRF-Token` matching cookie/session CSRF secret) on all mutating `POST`/`PATCH`/`PUT`/`DELETE` requests authenticated via cookies.
2. **Native Bearer Mode (`nativeBearer`)**:
   - Activated by sending `X-Client-Type: native` on `/api/v1/auth/login` or `/api/v1/auth/register`.
   - Authenticates requests via `Authorization: Bearer <token>` without requiring browser CSRF cookies.
3. **Public Routes**:
   - Anonymous read access is limited strictly to published shops, published products, public categories/tags, approved `READY` media derivatives, `/api/v1/health`, `/api/v1/openapi`, and `POST /api/v1/shops/{shopId}/contact-clicks`.

---

## 2. Password Storage, Sessions & Recovery

- **Hashing (`src/lib/crypto.ts`)**: Passwords are hashed using Node's native `crypto.scryptSync` with random 16-byte salts (`N=16384`, 64-byte derived key) and verified via `crypto.timingSafeEqual`. Plaintext passwords are never persisted or logged.
- **Session Lifecycle**: Sessions store cryptographic SHA-256 token digests (`local_dev_auth_session.tokenHash`) with explicit expiry timestamps and revocation timestamps (`revokedAt`).
- **Password Reset**: `POST /api/v1/auth/password-reset/request` generates short-lived hashed reset tokens and never leaks account existence (`202` uniform acknowledgement in public flow; deterministic challenge in dev/outbox). Confirming reset rotates credentials and revokes prior sessions.

---

## 3. Admin RBAC & Mandatory MFA Step-Up

- Every `/api/v1/admin/*` route calls `requireAdminCapability(req, requiredPermission, opts)` ([src/lib/auth/session.ts](./src/lib/auth/session.ts)).
- **Strict Rules**:
  - Account must hold an active `AdminRoleAssignment` with permissions matching the required capability (seeded roles in [prisma/seed.ts](./prisma/seed.ts): `ELIGIBILITY_REVIEWER`, `MODERATOR`, `CONFIGURATION_ADMIN`, `AUDITOR`).
  - Session **must** have `mfaVerified: true` (and `stepUpFresh: true` where `requireStepUp: true` is enforced, e.g. admin MFA reset).
  - Unverified or normal student accounts receive `403 FORBIDDEN` (`MFA_REQUIRED` or `INSUFFICIENT_ROLE`) server-side regardless of client UI state.
  - Every admin adjudication, moderation action, policy mutation, role grant/revoke, or background job replay writes an append-only `AuditEvent` record (`T46`).

---

## 4. Critical Data & API Security Controls

1. **DTO Projection Allowlists (`GAP-01`)**:
   - `src/lib/dto/allowlists.ts` and `src/domain/catalogue/projections.ts` explicitly enumerate allowed fields for every public, seller, applicant, and admin response DTO.
   - `EligibilityReviewNote` and `RestrictedEvidenceReference.storageObjectRef` cannot appear in applicant or public JSON payloads.
2. **Input Validation (`src/lib/validation/schemas.ts`)**:
   - All request bodies use Zod `.strict()` schemas, rejecting unknown/disallowed fields such as inventory/stock quantities (`DATA-017` / excluded commerce domain), client-supplied `expiresAt` on invitations (`GAP-06` / `DATA-007`), or residential apartment/unit markers in public shop meetup locations (`DATA-012`).
   - UUID path parameters are validated via `assertUuid` (rejecting malformed IDs cleanly with `400`).
3. **Fail-Closed Media Safety (`src/domain/media/pipeline.ts`)**:
   - Private quarantine uploads validate HMAC capability tokens, enforce maximum byte limits, inspect magic bytes (PNG/JPEG/WebP), check payload signatures (blocking EICAR, embedded `<script>`, `<svg>`, `<?php`, and PE executables), and fail closed (`503 MEDIA_SCANNER_UNAVAILABLE`) when `MEDIA_SCANNER_MODE=unavailable`.
   - Public asset route `/api/v1/media/{mediaId}/public` serves **only** `READY` sanitized derivative bytes with `X-Content-Type-Options: nosniff`, never raw quarantined originals.
4. **Abuse, Replay & Secret Guards**:
   - Sliding-window rate limiting (`src/lib/rate-limit.ts`) on auth, uploads, reports, and contact clicks.
   - Idempotency key deduplication (`Idempotency-Key` header) on financial-adjacent state transitions (shop creation, moderation actions, appeals, ownership transfers, deletion requests).
   - `src/lib/env.ts` rejects missing `SESSION_SECRET` / `CSRF_SECRET` (`< 16` chars) when `NODE_ENV=production` rather than falling back to development secrets.

---

## 5. Institutional OIDC Authentication & TOTP Enrollment Architecture

- **OIDC Endpoints (`src/app/api/v1/auth/oidc/{login,callback}/route.ts`, `src/lib/integrations/oidc.ts`)**:
  - Disabled by default (`DIU_OIDC_ENABLED=false`) failing closed (`503 ELIGIBILITY_SOURCE_UNAVAILABLE`).
  - `GET /api/v1/auth/oidc/login` generates PKCE `S256` (`code_verifier`/`code_challenge`), `state`, and `nonce`, sealing the transaction in an `HttpOnly`, `SameSite=Lax`, AES-256-GCM cookie (`diu_oidc_tx`) scoped to `/api/v1/auth/oidc`.
  - `GET /api/v1/auth/oidc/callback` rejects provider errors safely without reflecting raw tokens/secrets, validates `state` (`timingSafeEqual`), consumes `{state}:{nonce}` atomically via `consumeOidcTransactionOnce()` before token exchange, exchanges authorization code, cryptographically verifies the JWT `id_token` against cached/rotated HTTPS JWKS (`RS*`/`PS*`/`ES*`, rejecting `alg=none`, with automatic single cache-bypass retry on unknown `kid`), and enforces `iss`, `aud`/`azp`, `nonce`, `exp`, `nbf`, `iat`, and `sub`.
  - **Account Linking & Non-Automatic Eligibility Policy**: Unmatched emails create a new `Account` + `ExternalIdentityLink` (`provider_key='diu_oidc'`) and open an `EligibilityCase` in `SUBMITTED` (`AUTHORIZED_INTEGRATION`) — **an `@diu.edu.bd` domain claim alone never auto-grants `ELIGIBLE`**. Existing accounts only link when **both** local `AccountEmail` and OIDC `email_verified` are verified (failing `409 CONFLICT` otherwise to block pre-hijacking), and admin accounts still require MFA step-up after OIDC sign-in.
- **TOTP Enrollment, AES-256-GCM Secret Storage & Multi-Instance Replay Protection (`src/lib/auth/session.ts`)**:
  - `POST /api/v1/me/mfa/totp/enroll` & `/confirm` & `/disable`, `GET /api/v1/me/mfa/totp`, and `POST /api/v1/admin/accounts/{accountId}/mfa/reset` (requires `ops:jobs` + `requireStepUp: true`).
  - Secrets are encrypted at rest with AES-256-GCM (`totp_enc:v1:...` derived via HKDF-SHA256 from `SESSION_SECRET`); 8 single-use recovery backup codes (`HMAC-SHA256` digested in `auth_adapter_mfa_recovery_code`) are issued once on enrollment and redeemed atomically (`WHERE consumed_at IS NULL`).
  - Time-step replay protection claims steps atomically across instances & restarts via Redis `SET NX PX 120000` when `RATE_LIMIT_BACKEND=redis` (failing closed `503` if Redis errors/unreachable), or PostgreSQL unique index enforcement in `api_idempotency_record` when Redis is disabled.
