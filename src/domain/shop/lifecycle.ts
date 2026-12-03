import { ShopStatus } from '@prisma/client';

/**
 * GAP-20 Reconciliation Module:
 * Preserves D-16 canonical ShopStatus enum (DRAFT, PUBLISHED, PAUSED, SUSPENDED,
 * DELETION_PENDING, PERMANENTLY_DELETED) without silently removing SUSPENDED or
 * renaming PUBLISHED to ACTIVE.
 *
 * Explicitly documents the mapping between D-16 persistence states and D-17
 * conceptual workflow state labels.
 */

export type D17ConceptualShopState =
  | 'Draft'
  | 'Active'
  | 'Paused'
  | 'Suspended (Restricted)'
  | 'Deletion Pending'
  | 'Permanently Deleted';

export function mapD16StatusToD17Concept(status: ShopStatus): D17ConceptualShopState {
  switch (status) {
    case 'DRAFT':
      return 'Draft';
    case 'PUBLISHED':
      return 'Active';
    case 'PAUSED':
      return 'Paused';
    case 'SUSPENDED':
      return 'Suspended (Restricted)';
    case 'DELETION_PENDING':
      return 'Deletion Pending';
    case 'PERMANENTLY_DELETED':
      return 'Permanently Deleted';
  }
}

export function isShopPubliclyAccessibleByDirectUrl(status: ShopStatus): boolean {
  return status === 'PUBLISHED';
}

export function computeDiscoveryEligibility(opts: {
  shopStatus: ShopStatus;
  publishedProductCount: number;
  hasBlockingModerationRestriction?: boolean;
}): boolean {
  return (
    opts.shopStatus === 'PUBLISHED' &&
    opts.publishedProductCount >= 1 &&
    !opts.hasBlockingModerationRestriction
  );
}

const ALLOWED_SHOP_TRANSITIONS: Record<ShopStatus, ShopStatus[]> = {
  DRAFT: ['PUBLISHED', 'DELETION_PENDING'],
  PUBLISHED: ['PAUSED', 'SUSPENDED', 'DELETION_PENDING'],
  PAUSED: ['PUBLISHED', 'SUSPENDED', 'DELETION_PENDING'],
  SUSPENDED: ['PUBLISHED', 'PAUSED', 'DELETION_PENDING'],
  DELETION_PENDING: ['PUBLISHED', 'PAUSED', 'DRAFT', 'PERMANENTLY_DELETED'],
  PERMANENTLY_DELETED: [],
};

export function canTransitionShopStatus(from: ShopStatus, to: ShopStatus): boolean {
  return ALLOWED_SHOP_TRANSITIONS[from].includes(to);
}
