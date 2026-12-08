# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Public Shoppers & Visitors (Campus & General Public):** Anyone may browse public shops, categories, tags, and published product listings without an account, and initiate direct off-platform contact (WhatsApp, phone, Facebook, Instagram, email, etc.) to inspect and arrange campus meetups.
- **Verified DIU Student Sellers & Shop Teams:** Current verified Daffodil International University (DIU) students may own at most one shop at a time, invite other verified DIU students as `MANAGER` or `EDITOR`, manage listings/revisions, and transfer shop ownership.
- **Platform Administrators & Moderators:** Verified administrative staff (`SUPER_ADMIN`, `ELIGIBILITY_REVIEWER`, `MODERATOR`, `TAXONOMY_ADMIN`, `POLICY_ADMIN`, `AUDIT_VIEWER`) operating with mandatory MFA verification.

## Product Purpose

DIU Marketplace provides a structured, trusted campus discovery directory where verified DIU student businesses publish structured listings and connect directly with buyers for on-campus inspection and trade. Success means reliable discovery of active verified student shops, fraud-resistant direct seller contact, clear moderation and eligibility accountability, and zero platform intermediation in financial transactions.

## Positioning

Unlike general e-commerce sites or unverified campus social groups, DIU Marketplace combines **institutional student eligibility verification** (separating email control from DIU student eligibility), **strict direct-contact discovery** (no platform cart, checkout, payment processing, courier fulfillment, or inventory ledgers), and **shop-team succession governance** (single-shop ownership per student, Maker/Checker listing revisions, and a graduation transition path).

## Operating Context

- **Primary Campus Environment:** Daffodil International University (Ashulia campus pickup points and public campus meetup workflows); offline inspection precedes any transaction between buyer and seller.
- **Public Visibility Invariant:** Only `PUBLISHED` shops with at least one `PUBLISHED` product appear in public discovery directories (`/discover`, `/shops`), while direct shop URLs work for published shops.
- **Contact & Discovery Ritual:** Public product and shop views expose verified seller contact channels and log privacy-minimized daily analytics aggregates (no visitor tracking profiles or stored IPs).
- **Content Moderation & Appeals:** Public users can submit reports against shops, products, contact methods, or media; admins act and sellers may appeal decisions.
- **Institutional Status:** Source D-16/D-17/D-18 documentation drafts, live institutional DIU OIDC SSO registration/routes, and production analytics retention TTL remain subject to institutional legal, security, and DIU approval before production cutover.

## Capabilities and Constraints

- **Permanent Scope Exclusion (Confirmed Non-Negotiable):** No shopping carts, online checkout, payment processing, refunds, courier delivery tracking, or stock/inventory quantity ledgers. Price modes are strictly `FIXED_PRICE` (BDT) or `PRICE_ON_REQUEST`.
- **Two-Stage Identity & Eligibility (Codebase Invariant):** Email verification proves email control only; creating a shop or holding shop membership requires an approved current DIU student eligibility decision (`ELIGIBLE` within `validUntil`).
- **Privacy & Anti-Doxxing (Codebase Invariant):** Public shop locations allow curated campus pickup/meetup labels only; residential apartment/house patterns are rejected (`SetShopPublicLocationRequestSchema`). Analytics store daily shop/product aggregate counts only (`ANALYTICS_RAW_TTL_DAYS` defaults to `30` in code and `14` in `.env.production.example`; final retention policy requires legal approval).
- **Media Safety (Fail-Closed):** Uploads go into private quarantine, require image signature verification, metadata stripping (PNG/JPEG/WebP), and malware scanning before public exposure; approved media for non-`PUBLISHED` shops is withheld (`404`).
- **Role Governance:** Shop `EDITOR` changes to published products require a `ProductRevision` approved by an `OWNER` or `MANAGER` against matching `basePublishedVersion`. Shop deletions have a recovery window (`SHOP_DELETION_RECOVERY_DAYS`, default `30`), and ownership transfers use server-derived expiry (`OWNERSHIP_TRANSFER_EXPIRY_HOURS`, default `72`; invitations `168`).
- **Undecided / Pending Institutional Decisions:** Live DIU OIDC provider registration and login/callback route wiring remain unimplemented pending DIU identity team sign-off; full Bangla UI localization beyond bilingual catalog metadata is deferred past v1.

## Brand Commitments

- **Product Name:** DIU Marketplace
- **Tagline (Present in Codebase):** `Campus First. Expand Later.` (kept in [About page](file:///F:/Projects/DIU%20Marketplace/src/app/about/page.tsx); not separately mandated by user outside permanent scope exclusion).
- **Tone:** Clear, trustworthy, direct, and institutional-grade rather than promotional e-commerce hype.

## Evidence on Hand

- **Working Web Application & API:** Full Next.js App Router frontend (public landing, `/discover`, `/shops`, `/categories`, `/about`, `/products/[productId]`, `/shops/[slug]`, auth, seller `/dashboard/*`, and `/admin`) plus 89 OpenAPI v1.2-draft operations, Prisma PostgreSQL schema (`prisma/schema.prisma`), and compiled outbox worker.
- **Seeded Demonstration Dataset:** Synthetic DIU campus shops (`DIU Tech Corner`, etc.), categories, tags, sample products, eligibility/moderation records, and demo credentials configured in `prisma/seed.ts`.
- **Visual Assets:** Campus hero photograph at `public/images/diu-campus-building.png` and vector icon at `src/app/icon.svg`. No real merchant testimonials, press coverage, or live usage metrics exist in the repository — future UI must never fabricate them.

## Product Principles

1. **Direct Connection Over Intermediation:** Keep discovery and verified contact effortless while refusing cart, checkout, payment, or fulfillment flows.
2. **Trust Before Exposure:** Never expose unverified sellers in public discovery directories or unverified/quarantined media assets to the public.
3. **Safety & Privacy by Default:** Prevent seller doxxing via residential address blocks and protect buyer privacy through cookie/token minimization and non-identifying aggregate analytics.
4. **Clear Operational Accountability:** Separate public browsing, student seller operations, Maker/Checker revisions, and admin governance without blurring permissions.

## Accessibility & Inclusion

- **Target Compliance (Confirmed):** WCAG 2.1 Level AA for the English v1 web interface, with support for English and Bangla catalog fields (`nameEn` / `nameBn`) stored and displayed cleanly; full Bangla UI localization is deferred post-v1.
