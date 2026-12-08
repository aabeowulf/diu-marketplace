# DIU Marketplace — Operations Runbook

Verified against [health/route.ts](./src/app/api/v1/health/route.ts), [logger.ts](./src/lib/logger.ts), [run-once.ts](./src/workers/run-once.ts), [worker.ts](./src/domain/outbox/worker.ts), and [Dockerfile](./Dockerfile).

---

## 1. Runtime Architecture & Process Topology

| Process / Container | Entrypoint | Responsibility | Health Check |
| :--- | :--- | :--- | :--- |
| **Web / API (`--target runner`)** | `npm run start` (`scripts/next-run.mjs start`, port `3000`, UID `1001 nextjs`) | Serves Next.js App Router pages & `/api/v1/*` handlers | `GET /api/v1/health` -> HTTP `200`, `status: "ok"` |
| **Outbox & Analytics Worker (`--target runner`)** | `npm run worker:outbox` (`scripts/worker-run.mjs` -> `dist-worker/workers/run-once.js`) | Processes batches of `50` `PENDING` outbox rows (`FOR UPDATE SKIP LOCKED`), runs daily analytics aggregation, pauses expired graduation-grace shops | Worker exits `0` emitting JSON summary; monitor `deadLetterJobs === 0` via `/api/v1/health` |
| **Schema Migrator (`--target migrator`)** | `npx prisma migrate deploy` | One-shot pre-deploy schema migration runner ONLY (never runs continuously) | Exit code `0` (`No pending migrations to apply.` on Pass 2) |
| **ClamAV Scanner** | `clamav/clamav:1.5.5` (TCP `3310`) | Streams quarantined uploads (`64 KB` `zINSTREAM` chunks, `15s` timeout) | `clamdcheck.sh` |

---

## 2. Health Telemetry & Threshold Alerts

Poll `GET /api/v1/health` (`Cache-Control: no-store`):
- Verify expected runtime modes in non-local staging/production:
  - `database`: `"postgresql"`
  - `rateLimitBackend`: `"redis"`
  - `mediaStorageBackend`: `"s3"`
  - `emailAdapterMode`: `"smtp"`
  - `mediaScannerMode`: `"clamav"`
- **Alert Conditions:**
  - `deadLetterJobs > 0`: Inspect via `GET /api/v1/admin/jobs`; replay after fixing downstream dependency via `POST /api/v1/admin/jobs/{jobId}/replay`. *(Note: permanent errors transition immediately to `DEAD_LETTERED`, while transient failures retry with configurable exponential backoff + jitter [`OUTBOX_RETRY_BASE_MS`, `OUTBOX_RETRY_MAX_MS`, `OUTBOX_JITTER_RATIO`] via `JobExecution.scheduledAt` up to `OUTBOX_MAX_ATTEMPTS` [default `3`]; stale `RUNNING` locks recover automatically after `OUTBOX_STALE_LOCK_MS`.)*
  - `outboxPending` climbing continuously (> 200 across consecutive worker intervals): Inspect worker schedule and SMTP relay latency.
  - Sustained `503` on `/api/v1/auth/login` (with MFA) or `/api/v1/auth/oidc/callback`: Check Redis connectivity/auth (`REDIS_URL`). TOTP and OIDC replay protection intentionally **fail closed (`503`)** on Redis errors.
  - Sustained `503 MEDIA_SCANNER_UNAVAILABLE` on `/api/v1/media/{mediaId}/complete`: Check `clamav` health (`clamdcheck.sh`), memory (`>= 2 GB`), and `freshclam` database state.

---

## 3. Logging, Redaction & Secret Hygiene

- Structured JSON logs (`{ ts, level, msg, ... }`) are written by `logEvent()` ([logger.ts](./src/lib/logger.ts)) to `stdout`/`stderr`.
- Automatic scrubbing redacts `password`, `passwordHash`, `secret`, `token`, `uploadToken`, `bearerToken`, `csrfToken`, `cookie`, `authorization`, `databaseUrl`, `smtpPass`, `s3SecretAccessKey`, `diuOidcClientSecret`, `mfaTotpSecretRef`, `storageObjectRef`, `rawStudentId`, `evidenceReferences`, plus inline `scheme://user:pass@` URLs and `Bearer ...` headers.
- Ship container `stdout`/`stderr` to centralized log storage with access controls and configure retention per institutional compliance policy.

---

## 4. Maintenance & Dependency Update Policy

1. Keep `NODE_ENV=production` dependency surface clean via `npm audit --omit=dev --omit=optional` (currently `0` vulnerabilities).
2. Schedule recurring `freshclam` signature updates on `clamav`.
3. Rotate cryptographic secrets (`SESSION_SECRET`, `CSRF_SECRET`, `S3_*`, `SMTP_PASS`, `DIU_OIDC_CLIENT_SECRET`, DB passwords) per institutional key-rotation cadence ([BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md) & [INCIDENT_RESPONSE.md](./INCIDENT_RESPONSE.md)).
