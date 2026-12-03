# DIU Marketplace — Project Implementation Plan

## 1. Product Vision & Scope

**DIU Marketplace** is a **Campus-First Discovery & Direct-Contact Marketplace** for Daffodil International University (DIU) students (*"Campus First. Expand Later."*).

It connects verified DIU students who create and manage campus shops with buyers who browse listings and contact sellers directly through verified contact channels (`PHONE`, `WHATSAPP`, `MESSENGER`, `EMAIL`, `INSTAGRAM`).

### Explicitly Excluded Features

By architectural invariant (D-16 §1, D-17, D-18), the following are intentionally **not implemented** anywhere in schema, API contracts, or UI:

- Shopping cart
- Checkout flows
- Online payment processing or payment instruments
- Refunds or order management
- Courier and delivery fulfilment
- Per-variant inventory / stock quantity tracking
- Individual visitor behavioural tracking profiles

---

## 2. Authoritative Specification Traceability

| Spec ID | Source Document | Role in Implementation |
| :--- | :--- | :--- |
| **D-16** | `DIU_Marketplace_Complete_Data_Structure_ERD_Data_Dictionary_v1.0.docx` | Authoritative 53 logical tables (`T01`–`T53`), 447 fields, 30 integrity invariants (`DATA-001`–`DATA-030`) |
| **D-17** | `DIU_Marketplace_Workflow_Pipeline_Architecture_Specification_v1.0.docx` | Authoritative 17 operational & failure workflows (`WF-01`–`WF-17`), state machines, release criteria |
| **D-18** | `DIU_Marketplace_Complete_API_Contract_Specification_v1.1.docx` & `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml` | Authoritative 89 `/api/v1` operations across Domains `A`–`I`, DTO schemas, security schemes, error envelope |
| **Matrix** | `DIU_Marketplace_Data_API_Traceability_Matrix_v1.1-draft.xlsx` | Operation-to-DTO-to-constraint traceability |
| **Closure** | `DIU_Marketplace_Planning_Closure_Update_v1.2.md` & `Tracker_v1.2.xlsx` | Open gaps (`GAP-01`, `GAP-02`, `GAP-06`, `GAP-20`), Redocly lint closure, P0–P2 delivery priorities |

Original specification documents remain untouched as historical design baselines.

---

## 3. Critical Architectural Blockers & Provisional Resolutions

1. **GAP-01 (Internal PII / Reviewer Note Projection Bleed)**:
   - Solved via strict TypeScript DTO allowlist mappers in `src/lib/dto/allowlists.ts` and `src/domain/catalogue/projections.ts`.
   - `EligibilityReviewNote` and `RestrictedEvidenceReference.storageObjectRef` are filtered at server projection time and never returned to applicant or public endpoints.
2. **GAP-02 (Shop Ownership Transfer Aggregate Missing in D-16)**:
   - Isolated provisional `ShopOwnershipTransfer` model (`provisional_shop_ownership_transfer` table in `prisma/schema.prisma`) and state machine (`PENDING_ACCEPTANCE` -> `COMPLETED` / `CANCELLED` / `DECLINED` / `EXPIRED`) in `src/domain/shop/ownership.ts`.
   - Never mutates ownership solely via `ShopOwnershipHistory`; executes an atomic transaction transferring `ShopMembership.roleKey` (`OWNER` <-> `MANAGER`), inserting an immutable `ShopOwnershipHistory` audit entry, and emitting outbox + audit events.
3. **GAP-06 (Server-Derived Invitation Expiry)**:
   - Invitations ignore/reject any client-supplied `expiresAt` (`DATA-007` + Zod `.strict()` schema rejection). Expiry is derived server-side using `INVITATION_EXPIRY_HOURS`.
4. **GAP-20 (Shop Lifecycle State Reconciliation D-16 vs D-17)**:
   - Reconciled cleanly in `src/domain/shop/lifecycle.ts` without renaming `PUBLISHED` or dropping `SUSPENDED`:
     - Canonical D-16 persisted `ShopStatus`: `DRAFT`, `PUBLISHED`, `PAUSED`, `SUSPENDED`, `DELETION_PENDING`, `PERMANENTLY_DELETED`.
     - Canonical transition matrix governs valid role/admin transitions and public visibility gates.

---

## 4. Phased Modular-Monolith Delivery Architecture

1. **Phase 1 — Database & Migration Layer**:
   - PostgreSQL 16+ target schema via Prisma ORM (`prisma/schema.prisma`) + explicit SQL migrations (`0001_initial_d16_schema`, `0002_d16_constraints_and_partial_indexes`) enforcing partial unique indexes and CHECK constraints.
   - Local zero-Docker fallback via WebAssembly PostgreSQL (`@electric-sql/pglite`) controlled by `USE_PGLITE=true`.
2. **Phase 2 — Core Runtime, Auth & Validation**:
   - Hybrid authentication (`webCookie` + CSRF token on mutations + `nativeBearer` token), MFA/step-up check on `/api/v1/admin/*`, `scrypt` password hashing, HMAC-signed opaque pagination cursors, idempotency replay guard, and rate limiting.
3. **Phase 3 — Domain Services & Background Outbox Worker**:
   - Shop lifecycle & ownership transfer (`src/domain/shop/*`), fail-closed media quarantine pipeline (`src/domain/media/pipeline.ts`), public projections (`src/domain/catalogue/projections.ts`), transactional outbox dispatcher (`src/domain/outbox/worker.ts`).
4. **Phase 4 — Complete REST API (`/api/v1/*`)**:
   - All 89 documented endpoints across Domains `A`–`I` plus `health`, `openapi`, and local `quarantine-upload`.
5. **Phase 5 — Full-Stack Web UI**:
   - Public discovery, shop/product pages, direct contact panel, student registration/login/recovery, student & seller workspace (`dashboard/*`), and MFA-gated Admin console (`/admin`).
6. **Phase 6 — Verification, Testing & Release Separation**:
   - Automated unit, API/DB integration, ESLint, TypeScript check, production Next.js build, and Playwright E2E suite.
   - Delivery reports **A. Implementation Complete** vs **B. Production Release Approved** separately so unresolved external institutional/legal/infrastructure approvals remain explicit.
