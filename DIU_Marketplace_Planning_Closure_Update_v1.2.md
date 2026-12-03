# DIU Marketplace planning closure update

**Review date:** 2 December 2026  
**Scope:** documentation and contract planning only  
**Disposition:** review drafts prepared; approvals remain pending

## Work completed in this pass

### Explicitly supported by the supplied documents

- The source package includes D-16 Data Structure / ERD / Data Dictionary v1.0, D-17 Workflow / Pipeline Architecture v1.0, D-18 Complete API Contract Specification v1.1 (DOCX/PDF/ZIP), OpenAPI v1.1 and the traceability matrix v1.0. D-16 and D-17 both identify their content as proposed or pending approval; the D-17 approval table does not name Security or Legal reviewers.
- The API inventory reconciles to 89 operation IDs and method/route pairs across 75 path templates between the source matrix and the OpenAPI operation set.
- D-17 defines WF-14 CI/CD and release governance, WF-15 backup/restore/disaster recovery, WF-16 security incident response and WF-17 observability/operational response. The source matrix crosswalk previously stopped at WF-13.
- D-16’s shop status list includes `SUSPENDED`; D-17’s state catalogue omits it and uses `Active` where D-16 uses `PUBLISHED`.
- Applicant routes `/me/eligibility...` use session authentication, while the matrix labeled three corresponding applicant response families as privileged/admin-scoped.
- OpenAPI v1.1 used the ambiguous path templates `/shops/{slug}` and `/shops/{shopId}`, and the corresponding shop-product templates, which Redocly reported as errors.
- OpenAPI response envelopes still reference a generic `ApiResponse.data`; the named response DTO families do not have field-specific payload schemas.

### Draft work prepared

- **Traceability matrix v1.1 draft:** adds D-17 to the source/version metadata; adds WF-14–WF-17 to the crosswalk with operational-evidence boundaries; corrects the applicant eligibility exposure labels; updates two proposed API paths; fixes the D-17/D-18 contract reference; and records GAP-20 (shop-state mismatch) and GAP-21 (missing operational crosswalk). The gap totals are now 21: 2 blocker, 8 high and 11 medium. All remain open or approval-pending.
- **OpenAPI v1.2 draft:** resolves the two ambiguous route-template errors by proposing `/shops/{shopId}/manage/profile` for `updateShop` and `/shops/{shopId}/manage/products` for `createProduct`; adds descriptions to the nine tags and missing 400 responses on three public list operations; and drafts browser-cookie/CSRF plus native-app bearer authentication alternatives. This is a compatibility-affecting proposal and must be approved before clients or servers adopt it.
- **Auth scope:** browser plus native app clients is confirmed by the user. The provider, token/cookie lifecycle, rotation, revocation and freshness policy remain decisions for the Technical Owner and Security Reviewer.
- **Ownership transfer:** a dedicated `ShopOwnershipTransfer` record was approved for drafting. The closure tracker retains the proposed record/state design as a draft pending Founder/Technical Owner/Security approval and D-16/D-18 source updates.
- **Closure tracker v1.2:** records these draft changes and validation results without marking external approvals as complete.

## Validation performed

- Redocly CLI lint on the OpenAPI v1.2 draft completed successfully: **valid, 0 errors, 13 warnings**.
- The 13 warnings are: missing license metadata; conditional-schema warnings for `price`/`currency`; and unused `Money` and `Page` components. The license must come from a legal/owner decision. The conditional warnings need schema/toolchain review; the properties are present at the root of the relevant schemas. The unused schemas should be used by final response/request payloads or removed after contract owners settle the DTO definitions.
- The review-copy spreadsheets were reopened and their changed ranges were inspected/rendered. Original files under Downloads were not changed.
- No Marketplace application source code, database implementation, build configuration or test suite was supplied. Consequently, no application build/tests, runtime API calls, authorization checks, migrations or database interactions were verified.

## Prioritized remaining work

| Priority | Remaining work | Evidence needed to close |
|---|---|---|
| **P0** | Define exact field allowlists, nullability, nesting and exposure for all 56 response families. Separate applicant and reviewer eligibility projections; exclude reviewer notes and restricted evidence from applicant responses. | Updated D-18/OpenAPI schemas; security/privacy review; negative authorization and data-exposure acceptance cases. |
| **P0** | Finalize ownership-transfer lifecycle and persistence. The approved draft direction is a dedicated `ShopOwnershipTransfer` record; specify target, pending/accepted/rejected/cancelled/expired states, expiry authority, concurrency/race handling, and atomic membership/history/event/outbox behavior. | Founder, Technical Owner and Security approval; D-16 and D-18 source revisions; lifecycle and concurrency acceptance cases. |
| **P1** | Reconcile canonical shop states, especially `PUBLISHED` vs `Active` and the missing `SUSPENDED` state. Decide whether publication and moderation/suspension are separate state dimensions. | Approved enum/state registry; matching D-16, D-17, D-18 and OpenAPI mappings; compatibility checks. |
| **P1** | Review/approve OpenAPI v1.2’s two route changes and hybrid auth draft. | Technical Owner and Security Reviewer approval; target client/server generator dry-run; compatibility/versioning decision; final auth ADR. |
| **P1** | Resolve remaining source decisions and contractual gaps, including eligibility source/permission, evidence retention, invitation rules, appeals/deletion/analytics, rate limits and numeric operational targets. The source decision register still has 28 open items. | Named decision owner, decision record and evidence for each item; legal/DIU review where applicable. |
| **P1** | Close operational/security readiness: threat model, measurable NFRs, requirements-to-test plan, CI/CD controls, tested backup restore, incident runbooks, observability/alerts and support ownership. | Approved policies, test results, restore evidence, runbooks, SLO/RPO/RTO values and named on-call owners. |
| **P2** | Re-run standards lint and generator checks after schemas and decisions settle; resolve or document all warnings. | Versioned tool output, generated client/server dry-run results and signed contract review. |
| **P2** | Perform implementation readiness review before coding or deployment. | Approved D-16/D-17/D-18/OpenAPI/matrix versions, closed blockers, assigned workstream owners and recorded go/no-go. |

## Decisions that cannot be closed from these files alone

The source documents require approvals from project owners and, depending on the topic, Security, qualified Bangladesh legal counsel and DIU. The package does not contain those approvals, confirmed institutional integration permission, final provider/vendor choices, numeric SLO/RPO/RTO values, or application implementation evidence. These are explicitly left pending rather than inferred.

## Review files

- `DIU_Marketplace_Data_API_Traceability_Matrix_v1.1-draft.xlsx`
- `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml`
- `DIU_Marketplace_Planning_Closure_Tracker_v1.2.xlsx`

These are review copies. The original v1.0/v1.1 source files remain unchanged; approve and synchronize changes into the authoritative source package before implementation.

The earlier generated `DIU_Marketplace_Planning_Closure_Pack_v1.0.docx/.pdf` predates discovery of D-16 and D-17 and contains a now-outdated source-availability note. Use this v1.2 update and tracker as the current closure status.
