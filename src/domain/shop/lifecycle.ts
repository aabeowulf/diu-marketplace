import { Prisma, ShopStatus } from '@prisma/client';
import { ApiException } from '../../lib/errors';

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

export const RESERVED_SHOP_SLUGS = new Set([
  'admin',
  'api',
  'auth',
  'me',
  'shops',
  'products',
  'categories',
  'tags',
  'about',
  'dashboard',
  'settings',
  'media',
  'reports',
  'health',
]);

export function activeEligibilityWhere(now = new Date()) {
  return {
    isCurrent: true,
    caseStatus: 'ELIGIBLE' as const,
    OR: [{ validUntil: null }, { validUntil: { gt: now } }],
  };
}

export async function applyModerationTargetAction(
  tx: Prisma.TransactionClient,
  target: {
    targetShopId: string | null;
    targetProductId: string | null;
    targetContactMethodId: string | null;
    targetMediaAssetId: string | null;
  },
  actionType: 'HIDE' | 'RESTRICT' | 'REMOVE' | 'RESTORE' | 'ESCALATE' | 'WARN' | 'REQUEST_INFORMATION',
  expectedVersion?: number
): Promise<void> {
  if (actionType === 'WARN' || actionType === 'ESCALATE' || actionType === 'REQUEST_INFORMATION') return;

  if (actionType === 'RESTORE') {
    if (target.targetShopId) {
      const shop = await tx.shop.findUnique({ where: { id: target.targetShopId } });
      if (!shop || shop.shopStatus === 'PERMANENTLY_DELETED' || shop.shopStatus === 'DELETION_PENDING') {
        throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Cannot restore a shop pending deletion or permanently deleted.' });
      }
      if (shop.shopStatus === 'SUSPENDED') {
        await tx.shop.update({
          where: { id: shop.id },
          data: { shopStatus: 'PUBLISHED', rowVersion: { increment: 1 } },
        });
      }
    } else if (target.targetProductId) {
      const prod = await tx.product.findUnique({ where: { id: target.targetProductId } });
      if (!prod || prod.archivedAt !== null) {
        throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Cannot restore an archived product.' });
      }
      await tx.product.update({
        where: { id: prod.id },
        data: { productStatus: 'PUBLISHED', rowVersion: { increment: 1 } },
      });
    } else if (target.targetContactMethodId) {
      await tx.shopContactMethod.updateMany({
        where: { id: target.targetContactMethodId, validationStatus: 'REVOKED' },
        data: { isPublic: true, validationStatus: 'VALID' },
      });
    } else if (target.targetMediaAssetId) {
      await tx.mediaAsset.updateMany({
        where: { id: target.targetMediaAssetId, assetStatus: 'REJECTED', scanResult: 'CLEAN' },
        data: { assetStatus: 'READY' },
      });
    }
    return;
  }

  // Enforcement actions: HIDE | RESTRICT | REMOVE
  if (target.targetShopId) {
    const shop = await tx.shop.findUnique({ where: { id: target.targetShopId } });
    if (!shop) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Target shop not found.' });
    }
    if (shop.shopStatus === 'PERMANENTLY_DELETED' || shop.shopStatus === 'DELETION_PENDING') {
      throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Shop is already deleted or pending deletion.' });
    }
    if (expectedVersion !== undefined && shop.rowVersion !== BigInt(expectedVersion)) {
      throw new ApiException({ status: 409, code: 'VERSION_CONFLICT', message: 'Target shop version changed.' });
    }
    await tx.shop.update({
      where: { id: shop.id },
      data: { shopStatus: 'SUSPENDED', rowVersion: { increment: 1 } },
    });
  } else if (target.targetProductId) {
    const prod = await tx.product.findUnique({ where: { id: target.targetProductId } });
    if (!prod) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Target product not found.' });
    }
    if (
      expectedVersion !== undefined &&
      prod.rowVersion !== BigInt(expectedVersion) &&
      prod.publishedVersion !== expectedVersion
    ) {
      throw new ApiException({ status: 409, code: 'VERSION_CONFLICT', message: 'Target product version changed.' });
    }
    await tx.product.update({
      where: { id: prod.id },
      data: {
        productStatus: actionType === 'REMOVE' ? 'ARCHIVED' : 'DRAFT',
        rowVersion: { increment: 1 },
      },
    });
  } else if (target.targetContactMethodId) {
    await tx.shopContactMethod.update({
      where: { id: target.targetContactMethodId },
      data: { isPublic: false, validationStatus: 'REVOKED' },
    });
  } else if (target.targetMediaAssetId) {
    await tx.mediaAsset.update({
      where: { id: target.targetMediaAssetId },
      data: { assetStatus: 'REJECTED' },
    });
  }
}
