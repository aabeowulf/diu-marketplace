# DIU Marketplace — Database Schema, Constraints & Reliability Audit

**Engine Verified:** PostgreSQL `16.16` (`postgres:16-alpine` in CI `G3`/`G4` Run `#48098932170`) & PGlite `0.3.15` (local fast suite)  
**Prisma Version:** `6.19.3` (`npx prisma validate` passed cleanly)  
**Schema Migrations:** `0001_initial_d16_schema`, `0002_d16_constraints_and_partial_indexes`, `0003_policy_scope_uniqueness_and_nan_guards`, `0004_mfa_recovery_codes`

---

## 1. Migration Idempotency & Data Preservation (`VERIFIED`)

- **Clean Empty PostgreSQL 16 Migration (`G3` & `G4` Run `#48098932170`):**
  - Pass 1 applied `0001` through `0004` sequentially on a fresh `diu_marketplace_staging` database.
  - Pass 2 immediately returned `No pending migrations to apply.`
- **Additive Remediation Safety:** Zero destructive DDL (`DROP TABLE`, `DROP COLUMN`, `TRUNCATE`) was added. `F-07` outbox scheduling used the existing [JobExecution.scheduledAt](file:///F:/Projects/DIU%20Marketplace/prisma/schema.prisma) column and `@@index([jobStatus, scheduledAt])` index without altering table schemas.
- **Seed Safety (`F-08` & Recovery Guard):** [prisma/seed.ts](file:///F:/Projects/DIU%20Marketplace/prisma/seed.ts) now seeds `roles:read` mapped to `CONFIGURATION_ADMIN`, enforces atomic full-transaction writes, skips idempotently on repeat execution, and aborts cleanly if incomplete partial state exists without modifying non-seed media assets.

---

## 2. Database-Boundary Constraints & Partial Unique Indexes (`F-06` & `F-10` — `VERIFIED`)

Verified directly against live `pg_constraint` (`contype = 'c'`) and `pg_indexes` on **PostgreSQL 16.16** in [postgres-staging.test.ts](file:///F:/Projects/DIU%20Marketplace/tests/integration/postgres-staging.test.ts):

### Partial Unique Indexes (`0002`)
1. `uq_account_email_primary_verified`
2. `uq_eligibility_case_current`
3. `uq_eligibility_case_open_recheck`
4. `uq_shop_membership_active_owner_per_shop`
5. `uq_shop_membership_active_owner_per_account`
6. `uq_shop_membership_active_account_shop`
7. `uq_shop_invitation_pending_account`
8. `uq_shop_slug_history_current`
9. `uq_product_revision_pending`
10. `uq_product_media_primary`
11. `uq_admin_role_assignment_active`
12. `uq_provisional_ownership_transfer_pending`

### `NULLS NOT DISTINCT` Scope Index (`0003`)
- `platform_policy_policy_key_scope_type_scope_id_version_key` (`UNIQUE ... NULLS NOT DISTINCT` prevents duplicate `GLOBAL` policies with `scope_id IS NULL` while allowing distinct scoped category policies).

### Named `CHECK` Constraints (`0002` + `0003 NaN` hardening)
1. `chk_product_price_mode` (includes `<> 'NaN'::numeric` and enforces `FIXED_PRICE > 0` vs `PRICE_ON_REQUEST` `base_price IS NULL`)
2. `chk_product_variant_price_positive` (includes `<> 'NaN'::numeric`)
3. `chk_media_asset_size_positive`
4. `chk_media_derivative_size_positive`
5. `chk_moderation_report_exactly_one_target`
6. `chk_moderation_case_exactly_one_target`
7. `chk_analytics_event_shape`
8. `chk_shop_daily_aggregate_non_negative`
9. `chk_product_daily_aggregate_non_negative`
10. `chk_job_execution_attempt_non_negative`

---

## 3. Outbox Concurrency, Backoff & Crash Recovery (`F-07` — `VERIFIED`)

- **Locking Mechanism:** [processPendingOutboxBatch](file:///F:/Projects/DIU%20Marketplace/src/domain/outbox/worker.ts) claims rows using `SELECT ... FROM outbox_event o LEFT JOIN job_execution j ON j.idempotency_key = ('outbox:' || o.event_key) ... ORDER BY o.created_at ASC LIMIT $limit FOR UPDATE OF o SKIP LOCKED`. Locking explicitly `OF o` avoids PostgreSQL outer-join locking errors while eliminating multi-worker race conditions.
- **Schedule Filtering & Backoff:** Only unclaimed (`j.id IS NULL`), due retry/queued (`j.scheduled_at <= NOW()`), reconciled (`SUCCEEDED`), or stale `RUNNING` locks (`started_at <= staleCutoff`) are claimed. Transient errors write `RETRY_WAIT` + exponential `scheduledAt` with jitter; permanent errors or `attemptNum % OUTBOX_MAX_ATTEMPTS === 0` transition directly to `DEAD_LETTERED`.
- **Execution Plans (`EXPLAIN` on seeded PostgreSQL engine):**
  - `shop` published listing query -> `Bitmap Index Scan on shop_shop_status_primary_category_id_created_at_idx`
  - `product` published listing query -> `Index Scan using product_product_category_id_product_status_published_at_idx`
  - `outbox_event` pending claim query -> `Index Scan using outbox_event_delivery_status_created_at_idx`
