# DIU Marketplace — Institutional Action Tracker

**Tracker Version:** 1.0  
**Last Verified:** 2026-12-08  
**Repository & Branch:** `https://github.com/aabeowulf/diu-marketplace` — `staging/live-acceptance` (`main` untouched at `c51e442`)  
**Verified Commit Baseline:** `d942ea2` (preceded by `591091f` and `6f165e1`)  
**Verified CI Run:** [`#48116042683`](https://github.com/aabeowulf/diu-marketplace/actions/runs/48116042683) (`G1/G2`, `G3`, `G4` all `completed / success`)

---

## 1. Phase A — Verified Current Baseline & Workspace Probes

| Dimension | Verified Result (`2026-12-08`) | Authoritative Reference |
| :--- | :--- | :--- |
| **Git State** | `staging/live-acceptance @ d942ea2`; `.impeccable/` and `AGENTS.md` untracked; zero modified tracked files | Local Git verification |
| **CI Containerized Staging** | Run `#48116042683`: `G1/G2` (`found 0 vulnerabilities`), `G3` (`RUNNER_DB_QUERY=[{"pg_version":"16.16","account_count":14}]`, `HTTPS_FAIL_CLOSED_AND_COOKIE_CHECK=PASS`, Playwright `8 passed (13.7s)`), `G4` (5-service Compose + `No pending migrations to apply.`) | [RELEASE_READINESS_REPORT.md](./RELEASE_READINESS_REPORT.md) |
| **GitHub Environments** | `gh api repos/aabeowulf/diu-marketplace/environments` -> `{"total_count":0,"environments":[]}` | Workspace GitHub API check |
| **GitHub PAT Scope** | `gh secret list`, `gh variable list`, & `branches/main/protection` -> `HTTP 403` (PAT lacks repo admin/secrets read scope) | Workspace GitHub API check |
| **Cloud & Host Access** | `list_plugin_accounts`: none; `NO_SSH_CONFIG`; no `aws`/`gcloud`/`az`/`vercel`/`doctl`/`flyctl` CLI configured; no live `.env.staging`/`.env.production` | Workspace environment probe |
| **Local Container Daemon** | `dockerDesktopLinuxEngine` offline (`npipe:////./pipe/dockerDesktopLinuxEngine`); CI Linux runners remain sole container engine | Workspace Docker probe |

---

## 2. Phase G — Nine Separate Acceptance Decisions

| # | Decision Area | Status | Basis & Gate Rule |
| :-: | :--- | :--- | :--- |
| 1 | **Engineering** | **COMPLETED** | Code, Prisma schema (`0001`–`0004`), `107/107` OpenAPI HTTP ops (`0` drift), `18/18` admin handlers enforcing `requireAdminCapability`, and `F-01`–`F-12` verified. |
| 2 | **CI Containerized Staging** | **PASSED** | Verified cleanly on `d942ea2` in [CI Run `#48116042683`](https://github.com/aabeowulf/diu-marketplace/actions/runs/48116042683) (`G1/G2`, `G3`, `G4` all `success`). |
| 3 | **Persistent Staging** | **PENDING** | Blocked on external Linux host, managed services, TLS/DNS ingress, and GitHub `staging` environment (`EXT-02`, `EXT-04`). |
| 4 | **DIU OIDC** | **NOT TESTED** | PKCE `S256`, JWKS rotation, claim checks, and Redis fail-closed `503` verified locally; live `sso.diu.edu.bd` flow awaits DIU IT (`EXT-01`). |
| 5 | **Security** | **CONDITIONAL** | App/containers `PASSED` (`0` prod vulns, `verify:prod-env` blocks `ALLOW_DEV_MFA_STUB='true'`); conditional on `EXT-01` live IdP, `EXT-03` admin `totp_enc:v1:` enrollment (`ALLOW_DEV_MFA_STUB=false`), and `EXT-04` `main` branch protection verification. |
| 6 | **Human UAT** | **PENDING** | Automated `5`-role suite passes in CI; `12`-scenario human UAT package (`UAT-01`–`UAT-12`) in [UAT_EXECUTION_PACKAGE.md](./UAT_EXECUTION_PACKAGE.md) awaits authorized testers (`EXT-05`). |
| 7 | **Operational Readiness** | **PENDING** | Runbooks & code failure modes verified; live PITR restore, stateless rollback, worker recovery, external SMTP/S3/ClamAV checks, & alerts await persistent staging (`EXT-07`). |
| 8 | **Governance** | **PENDING** | Formal sign-offs from DIU IT, Cloud Ops, Security Admin, Legal/Owner (`ANALYTICS_RAW_TTL_DAYS`, `GAP-02/06/20`, `migrator` exception), and Repo Admin unexecuted (`EXT-04`, `EXT-06`). |
| 9 | **Production Readiness** | **`NO-GO`** | Forbidden until Decisions 3–8 turn **PASSED** / **APPROVED**, `NODE_ENV=production npm run verify:prod-env` succeeds against prod secrets, and owner issues `APPROVED: deploy to production`. |

---

## 3. Master Action Register (`EXT-01`–`EXT-07`, `OPS-01`)

| Action ID | Owner | Blocker Summary | Detailed Package & Runbook | Exit / Verification Criteria | Current Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`EXT-01`** | DIU IT Services | Confidential staging/prod OIDC client, issuer URL, secret (in Secret Manager), callback registration, scopes, test accounts, claim confirmation | [STAKEHOLDER_PROVISIONING_REQUESTS.md](./STAKEHOLDER_PROVISIONING_REQUESTS.md#ext-01--diu-it-services) & [PERSISTENT_STAGING_EXECUTION_RUNBOOK.md](./PERSISTENT_STAGING_EXECUTION_RUNBOOK.md#5-phase-e--institutional-oidc-authentication-verification) | Real IdP authorize -> callback -> token exchange -> JWKS verify -> `SUBMITTED` eligibility case -> `{state}:{nonce}` replay rejection (`UAT-04`) | **BLOCKED (External)** / `NOT TESTED` |
| **`EXT-02`** | Infrastructure / Cloud Ops | Persistent Linux host, Managed PG16 (TLS+PITR), Redis 7 (`rediss://`, `noeviction`), Private S3/R2 buckets + IAM, ClamAV + `freshclam`, TLS SMTP relay (`SPF`/`DKIM`/`DMARC`), DNS/HTTPS + `TRUSTED_PROXY`, centralized logs & alerts, GitHub `staging` environment | [STAKEHOLDER_PROVISIONING_REQUESTS.md](./STAKEHOLDER_PROVISIONING_REQUESTS.md#ext-02--infrastructure--cloud-operations), [STAGING_ACCESS_AND_SECRETS_SETUP.md](./STAGING_ACCESS_AND_SECRETS_SETUP.md), & [INSTITUTIONAL_STAGING_PROVISIONING.md](./INSTITUTIONAL_STAGING_PROVISIONING.md) | `NODE_ENV=production npm run verify:prod-env` exits `0`; `/api/v1/health` returns `200`; `STAGING_SERVICES_LIVE=true RUN_PG_INTEGRATION_TESTS=true npm run test:pg` & `staging-services.test.ts` pass | **BLOCKED (External)** / `PENDING` |
| **`EXT-03`** | Security Admin | `ALLOW_DEV_MFA_STUB=false`, human admin TOTP `totp_enc:v1:` enrollment & recovery codes, step-up & audit verify, purge of `6` synthetic seed accounts prior to prod | [STAKEHOLDER_PROVISIONING_REQUESTS.md](./STAKEHOLDER_PROVISIONING_REQUESTS.md#ext-03--security-administrator) | `verify:prod-env` rejects `ALLOW_DEV_MFA_STUB=true` (`exit 1`); real authenticator `UAT-10` & `UAT-11` (`roles:read`) pass; zero `@diu.edu.bd` seed accounts in prod | **PENDING STAGING** |
| **`EXT-04`** | Repository Admin | Confirm & enforce `main` branch protection (`G1/G2`, `G3`, `G4` required, no force-push/deletion, PR reviews) + configure GitHub `staging`/`production` Environments | [STAKEHOLDER_PROVISIONING_REQUESTS.md](./STAKEHOLDER_PROVISIONING_REQUESTS.md#ext-04--repository-administrator) & [STAGING_ACCESS_AND_SECRETS_SETUP.md](./STAGING_ACCESS_AND_SECRETS_SETUP.md#4-repository-administrator-setup-guide) | API readout or Settings screenshot confirming `main` protection rules and environment protection reviewers | **UNVERIFIED (`HTTP 403`)** |
| **`EXT-05`** | Product / Campus QA | Execute `12`-scenario human UAT (`UAT-01`–`UAT-12`) across all `5` roles & multi-user load test on persistent staging | [STAKEHOLDER_PROVISIONING_REQUESTS.md](./STAKEHOLDER_PROVISIONING_REQUESTS.md#ext-05--product--campus-qa) & [UAT_EXECUTION_PACKAGE.md](./UAT_EXECUTION_PACKAGE.md) | Signed Human UAT Worksheet (`UAT-01`–`UAT-12`) + measured P95 latency & error-budget report | **PENDING STAGING** |
| **`EXT-06`** | Legal / Project Owner | Ratify `ANALYTICS_RAW_TTL_DAYS` (`30` vs `14`), `GAP-02` (`ShopOwnershipTransfer` + `MANAGER` role + `72h`), `GAP-06` (`168h` invite + `10` cap), `GAP-20` lifecycle, evidence retention, anti-doxxing terms, `migrator`-only dependency exception (`deepmerge-ts`, `effect`), & Phase 10 launch sign-off | [STAKEHOLDER_PROVISIONING_REQUESTS.md](./STAKEHOLDER_PROVISIONING_REQUESTS.md#ext-06--legal--project-owner) & [DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md](./DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md) | Signed Governance Decision Table + written `APPROVED: deploy to production` authorization when ready | **PENDING EXTERNAL APPROVAL** |
| **`EXT-07`** | Infrastructure / SRE | Live backup, PITR restore drill to isolated DB, stateless `runner` rollback drill, `worker:outbox` crash restart, Redis `503` & SMTP/S3/ClamAV alerts, redacted log ingest, RTO/RPO measurement | [STAKEHOLDER_PROVISIONING_REQUESTS.md](./STAKEHOLDER_PROVISIONING_REQUESTS.md#ext-07--infrastructure--sre) & [PERSISTENT_STAGING_EXECUTION_RUNBOOK.md](./PERSISTENT_STAGING_EXECUTION_RUNBOOK.md#4-operational--observability-drills-ext-07) | Recorded restore/rollback drill log with actual timestamps, measured RTO/RPO, and alert test screenshots | **PENDING STAGING** |
| **`OPS-01`** | Maintainers | Optional removal/archival of `3` superseded `208,822`-byte OpenAPI `v1.1` YAML copies | [STAKEHOLDER_PROVISIONING_REQUESTS.md](./STAKEHOLDER_PROVISIONING_REQUESTS.md#ops-01--optional-api-specification-cleanup) | Explicit owner `APPROVED:` sign-off (note: `npm run verify:openapi` already enforces `107/107` parity against `v1.2-draft.yaml`) | **DEFERRED** |

---

## 4. Phase A Documentation Reconciliation Log

Resolved or explicitly flagged inconsistencies across repository documentation:
1. **Baseline Alignment:** Updated [RELEASE_READINESS_REPORT.md](./RELEASE_READINESS_REPORT.md), [EVIDENCE_TO_REQUIREMENT_MATRIX.md](./EVIDENCE_TO_REQUIREMENT_MATRIX.md), and [FINAL_PROJECT_COMPLETION_REPORT.md](./FINAL_PROJECT_COMPLETION_REPORT.md) to reflect commit `d942ea2` and CI Run `#48116042683` (`8 passed (13.7s)` Playwright E2E) while preserving historical traceability (`6f165e1`/`#48100319640`, `591091f`/`#48108821014`).
2. **Migration List in `DIU_INSTITUTIONAL_PRODUCTION_HANDOFF.md`:** Corrected stale Section 3 reference listing only `0001`/`0002` migrations so it matches all `4` deployed migrations (`0001`–`0004`) verified in CI and [DATABASE_AUDIT.md](./DATABASE_AUDIT.md).
3. **`ANALYTICS_RAW_TTL_DAYS` Policy Mismatch (`30` vs `14` Days):** Explicitly retained as an unresolved Legal decision (`EXT-06`): `src/lib/env.ts` defaults to `30` days whereas `.env.production.example` uses `14` days; operators must inject the Legal-approved integer explicitly.
4. **Local Script vs Manual Check Alignment:** Confirmed `package.json` exposes `npm test`, `npm run test:pg`, `npm run test:e2e`, `npm run verify:openapi`, `npm run verify:prod-env`, and `npm run worker:outbox`; `PRODUCTION_GO_LIVE_CHECKLIST.md` still links cleanly to operational targets alongside [PERSISTENT_STAGING_EXECUTION_RUNBOOK.md](./PERSISTENT_STAGING_EXECUTION_RUNBOOK.md).
