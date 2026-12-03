# DIU Marketplace documentation bundle

**Bundle date:** 2 December 2026  
**Purpose:** one package containing the supplied source documentation and the latest review drafts prepared during the documentation closeout.

## Status

This bundle is complete as a **documentation review package**. It is not a signed-off production specification. The source D-16 and D-17 files identify approval as pending, and D-18/API decisions still need project-owner, Security, Legal and DIU review where applicable. The updated matrix, OpenAPI and closure tracker are explicitly review drafts.

The earlier generated closure pack v1.0 is intentionally excluded because its source-availability note became outdated after D-16 and D-17 were located. Use the v1.2 closure update and tracker for current status.

## Supplied source documents

| Document | Version | Role |
|---|---:|---|
| `DIU_Marketplace_Complete_Data_Structure_ERD_Data_Dictionary_v1.0.docx` | D-16 v1.0 | Data model, ERD and field dictionary |
| `DIU_Marketplace_Data_Structure_Diagram_Pack_v1.0.zip` | v1.0 | Data structure diagrams |
| `DIU_Marketplace_Workflow_Pipeline_Architecture_Specification_v1.0.docx/.pdf` | D-17 v1.0 | Workflow, security, CI/CD and operations specification |
| `DIU_Marketplace_Workflow_Pipeline_Diagram_Pack_v1.0.zip` and `DIU_Marketplace_Workflow_Pipeline_Master_Diagram_v1.0.png` | v1.0 | Workflow and pipeline diagrams |
| `DIU_Marketplace_Complete_API_Contract_Specification_v1.1.docx/.pdf` | D-18 v1.1 | Complete API contract specification |
| `DIU_Marketplace_API_Contract_Pack_v1.1.zip` | v1.1 | API contract package |
| `DIU_Marketplace_API_Contract_OpenAPI_v1.1.yaml` | v1.1 | Source OpenAPI contract |
| `DIU_Marketplace_Data_API_Traceability_Matrix_v1.0.xlsx` | v1.0 | Source data/API traceability matrix |

## Latest review drafts

| Document | What it contains | Approval status |
|---|---|---|
| `DIU_Marketplace_Planning_Closure_Update_v1.2.md` | Findings, validation, prioritized remaining work and explicit source-vs-analysis distinctions | Current review summary; sign-off pending |
| `DIU_Marketplace_Planning_Closure_Tracker_v1.2.xlsx` | 21 gaps, 28 source decisions and 8 workstreams | Tracks open approvals/evidence; not a sign-off |
| `DIU_Marketplace_Data_API_Traceability_Matrix_v1.1-draft.xlsx` | Adds WF-14–WF-17, corrects applicant eligibility exposure, reconciles route changes and records two new gaps | Draft; owner approval and source synchronization required |
| `DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml` | Proposed route disambiguation, browser/native auth alternatives, tag descriptions and public error responses | Draft; 0 lint errors, 13 warnings; compatibility/security review and generator dry-run remain |

## Key pending items

1. Define field-level payload allowlists for all 56 response families, especially applicant versus reviewer eligibility data.
2. Approve and synchronize the dedicated ownership-transfer lifecycle and persistence model.
3. Reconcile D-16 and D-17 shop lifecycle vocabulary, including `SUSPENDED` and `Active`/`PUBLISHED`.
4. Approve the proposed API route changes and browser/native authentication design; run client/server generator compatibility checks.
5. Complete required Security, legal, DIU, QA, NFR and operations decisions/evidence before implementation readiness.

No application source code or test suite was included in the supplied folder, so this package does not claim application build, runtime or database verification.

The source documents in this bundle are copies. The original files in Downloads were left unchanged.
