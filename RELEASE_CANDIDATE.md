# DIU Marketplace — Release Candidate `v1.0.0-rc.2`

**Candidate Version**: `v1.0.0-rc.2`  
**Release Date**: `2026-12-04`  
**Workspace**: `F:/Projects/DIU Marketplace`  
**Git Branch / Tags**: `main` -> latest CI/container-verification commit `70007e6f84643d7ae4540a6a1ec3d30803f1b986`; prior annotated tags **`v1.0.0-rc.1`** (`b930c26154873be21c41fb52cdfa890e98308b5e`) and **`v1.0.0-rc.2`** (`adf10706b8f55579538eb2d52b633c18f5c79e2d`) preserved untouched locally (not pushed remotely)  
**Canonical Package Manager & Lockfile**: `npm@11.19.1` (`package-lock.json` SHA-256: `BE09068492FA0F4A648137BDFB29A933B10721B76E42EBF08545FA3894E62720`; conflicting `pnpm-lock.yaml` & `pnpm-workspace.yaml` removed)

---

## 1. Runtime Hardening Summary (`v1.0.0-rc.1` -> `v1.0.0-rc.2`)

1. **Production Container Dependency Isolation ([Dockerfile](file:///F:/Projects/DIU%20Marketplace/Dockerfile))**:
   - Separated schema migrations into a dedicated **`migrator`** target (`FROM deps AS migrator`) containing `prisma/`, generated `.prisma/client`, and `prisma` CLI (`npx prisma migrate deploy`).
   - Added a clean **`prod-deps`** stage running `npm ci --omit=dev --omit=optional --ignore-scripts` (`90` packages, **`0` vulnerabilities**) and copying only the build-generated `node_modules/.prisma` runtime client from `builder`.
   - Final **`runner`** stage excludes `prisma`, `@prisma/config`, `deepmerge-ts`, `effect`, `tsx`, `typescript`, `eslint`, and `@playwright/test`, and adds [.dockerignore](file:///F:/Projects/DIU%20Marketplace/.dockerignore) to keep secrets, build outputs, docs, and local storage out of container contexts.
2. **Zero-`tsx` Compiled Outbox Worker ([tsconfig.worker.json](file:///F:/Projects/DIU%20Marketplace/tsconfig.worker.json), [worker-run.mjs](file:///F:/Projects/DIU%20Marketplace/scripts/worker-run.mjs))**:
   - Compiled `src/workers/run-once.ts` cleanly via `npm run build:worker` into `dist-worker/workers/run-once.js` so `npm run worker:outbox` runs natively in Node 22 inside `runner` containers with zero `tsx` devDependencies.
3. **Single Canonical Lockfile & CI Verification ([package.json](file:///F:/Projects/DIU%20Marketplace/package.json), [ci.yml](file:///F:/Projects/DIU%20Marketplace/.github/workflows/ci.yml))**:
   - Declared `"packageManager": "npm@11.19.1"`, removed conflicting `pnpm-lock.yaml` and `pnpm-workspace.yaml`, re-installed cleanly via `npm ci`, and updated CI to verify `npm audit --omit=dev --omit=optional`, `npm run build:worker`, `migrator`/`runner` Docker builds, and runtime container package absence.

---

## 2. Verification Evidence (`v1.0.0-rc.2`)

| Gate | Environment | Observed Result |
| :--- | :--- | :--- |
| **Clean Lockfile Install** | Host `npm ci --ignore-scripts` | `added 478 packages` cleanly; `npm ls` tree clean with zero `ELSPROBLEMS` |
| **Isolated Runtime Dependency Tree** | Simulated `prod-deps` (`npm ci --omit=dev --omit=optional --ignore-scripts` + copied `.prisma/client`) | **`90` packages**, **`found 0 vulnerabilities`**, `PrismaClient` verified functional; `prisma`, `@prisma/config`, `deepmerge-ts`, `effect`, `tsx`, `typescript`, `eslint`, `@playwright/test` confirmed absent |
| **Migrator/Dev Audit** | `npm audit` | `0 critical, 0 moderate, 0 low, 4 high` (`prisma@6.19.3` `devOptional` CLI tree; documented exceptions) |
| **Prod Env Guard** | `npm run verify:prod-env` | Fail-closed exit `1` rejecting non-prod `NODE_ENV`, HTTP `APP_URL`, missing secrets, staging backends |
| **Static Analysis** | TypeScript 5.8.3 + ESLint 9.26.0 | `npm run typecheck` (`0` errors); `npm run lint` (`0` errors, `0` warnings) |
| **Production Build & Compiled Worker** | `Next.js 16.5.0` webpack + `tsc -p tsconfig.worker.json` | Next build passed (`12.7s`, `48/48` static pages); `worker:outbox` ran compiled JS cleanly (`exit 0`) |
| **Live HTTP API & Security Smoke** | [ci-smoke-http.mjs](file:///F:/Projects/DIU%20Marketplace/scripts/ci-smoke-http.mjs) vs `next start` (`PGlite`) | Passed (`4` products, `2` shops, `401`/`403`/CSRF/upload-intent, admin MFA) |
| **Automated Unit & Integration Suites** | `npm test` (host PGlite fallback; Docker daemon offline) | **`21 pass, 0 fail`** across `4` executed suites (`1` suite `Live Docker Staging External Services` **skipped** due to offline Docker daemon) |
| **Playwright Chromium E2E** | Live `next start` backed by PGlite | **`4/4 passed`** (`13.9s`) |
| **GitHub Actions CI Container Verification** | Local Docker daemon offline; no remote GitHub repo configured | **Prepared in [.github/workflows/ci.yml](file:///F:/Projects/DIU%20Marketplace/.github/workflows/ci.yml), NOT yet executed** (requires authorized `git remote` + `git push` to trigger `quality-and-tests` and `postgres16-staging-integration`) |

---

## 3. Release Artifacts

- [RELEASE_MANIFEST.json](file:///F:/Projects/DIU%20Marketplace/RELEASE_MANIFEST.json)
- [PRODUCTION_HANDOFF_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_HANDOFF_CHECKLIST.md)
- [FINAL_SECURITY_REVIEW.md](file:///F:/Projects/DIU%20Marketplace/FINAL_SECURITY_REVIEW.md)
- [DEPLOYMENT_GUIDE.md](file:///F:/Projects/DIU%20Marketplace/DEPLOYMENT_GUIDE.md)
- [ROLLBACK_RUNBOOK.md](file:///F:/Projects/DIU%20Marketplace/ROLLBACK_RUNBOOK.md)
- [PRODUCTION_GO_LIVE_CHECKLIST.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_GO_LIVE_CHECKLIST.md)
- [PRODUCTION_ENVIRONMENT_TEMPLATE.md](file:///F:/Projects/DIU%20Marketplace/PRODUCTION_ENVIRONMENT_TEMPLATE.md)
- [KNOWN_LIMITATIONS.md](file:///F:/Projects/DIU%20Marketplace/KNOWN_LIMITATIONS.md)
