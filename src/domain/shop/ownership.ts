import { Prisma } from '@prisma/client';
import { getDb } from '../../lib/db';
import { getConfig } from '../../lib/env';
import { ApiException } from '../../lib/errors';
import { appendAuditEvent } from '../../lib/auth/session';
import { enqueueOutboxEvent } from '../outbox/worker';
import { activeEligibilityWhere } from './lifecycle';

/**
 * GAP-02 & WF-06 / WF-07:
 * Isolated provisional ShopOwnershipTransfer state machine + atomic transfer commit.
 * Also handles 60-day OwnerEligibilityTransition graduation grace period.
 *
 * PENDING APPROVAL:
 * - Former Owner post-transfer role (API-OD-07): defaults to MANAGER (configurable).
 * - Expiry duration (GAP-02): server-derived from OWNERSHIP_TRANSFER_EXPIRY_HOURS.
 */

export async function initiateShopOwnershipTransfer(opts: {
  shopId: string;
  initiatorAccountId: string;
  targetAccountId?: string;
  targetMembershipId?: string;
  note?: string;
  onBeforeCommit?: (tx: Prisma.TransactionClient, transferId: string) => Promise<void>;
}) {
  const db = getDb();
  const cfg = getConfig();

  let resolvedTargetAccountId = opts.targetAccountId;
  let resolvedMembershipId = opts.targetMembershipId;

  if (opts.targetMembershipId) {
    const member = await db.shopMembership.findFirst({
      where: {
        id: opts.targetMembershipId,
        shopId: opts.shopId,
        membershipStatus: 'ACTIVE',
      },
    });
    if (!member) {
      throw new ApiException({
        status: 404,
        code: 'NOT_FOUND',
        message: 'Target shop membership not found.',
      });
    }
    resolvedTargetAccountId = member.accountId;
  } else if (resolvedTargetAccountId) {
    const member = await db.shopMembership.findFirst({
      where: {
        shopId: opts.shopId,
        accountId: resolvedTargetAccountId,
        membershipStatus: 'ACTIVE',
      },
    });
    resolvedMembershipId = member?.id;
  }

  if (!resolvedTargetAccountId || resolvedTargetAccountId === opts.initiatorAccountId) {
    throw new ApiException({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Transfer target must be another eligible DIU account.',
    });
  }

  // Verify target is currently eligible (including validUntil) and does not already own a shop (DATA-005)
  const targetEligibility = await db.eligibilityCase.findFirst({
    where: {
      accountId: resolvedTargetAccountId,
      ...activeEligibilityWhere(),
    },
  });
  if (!targetEligibility) {
    throw new ApiException({
      status: 403,
      code: 'ELIGIBILITY_REQUIRED',
      message: 'Target account must hold verified current DIU eligibility.',
    });
  }

  const expiresAt = new Date(
    Date.now() + cfg.ownershipTransferExpiryHours * 60 * 60 * 1000
  );

  return db.$transaction(async (tx) => {
    const lockedShopRows = await tx.$queryRaw<Array<{ id: string; shop_status: string }>>`
      SELECT id, shop_status::text AS shop_status FROM shop WHERE id = ${opts.shopId}::uuid FOR UPDATE
    `;
    const lockedShop = lockedShopRows[0];
    if (!lockedShop) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Shop not found.' });
    }
    if (
      ['SUSPENDED', 'DELETION_PENDING', 'PERMANENTLY_DELETED'].includes(lockedShop.shop_status)
    ) {
      throw new ApiException({
        status: lockedShop.shop_status === 'PERMANENTLY_DELETED' ? 410 : 409,
        code: lockedShop.shop_status === 'PERMANENTLY_DELETED' ? 'GONE' : 'SHOP_NOT_ACTIVE',
        message: `Ownership transfer is not permitted while shop is ${lockedShop.shop_status}.`,
      });
    }

    const existingOwned = await tx.shopMembership.findFirst({
      where: {
        accountId: resolvedTargetAccountId,
        shopRole: 'OWNER',
        membershipStatus: 'ACTIVE',
      },
    });
    if (existingOwned) {
      throw new ApiException({
        status: 409,
        code: 'SHOP_ALREADY_OWNED',
        message: 'Target account already owns another shop.',
      });
    }

    const existingPending = await tx.shopOwnershipTransfer.findFirst({
      where: { shopId: opts.shopId, transferStatus: 'PENDING' },
    });
    if (existingPending) {
      throw new ApiException({
        status: 409,
        code: 'CONFLICT',
        message: 'A pending ownership transfer already exists for this shop.',
      });
    }

    const transfer = await tx.shopOwnershipTransfer.create({
      data: {
        shopId: opts.shopId,
        initiatorAccountId: opts.initiatorAccountId,
        targetAccountId: resolvedTargetAccountId!,
        targetMembershipId: resolvedMembershipId ?? null,
        transferStatus: 'PENDING',
        note: opts.note ?? null,
        expiresAt,
      },
    });
    if (opts.onBeforeCommit) {
      await opts.onBeforeCommit(tx, transfer.id);
    }
    await appendAuditEvent(tx, {
      actorType: 'ACCOUNT',
      actorAccountId: opts.initiatorAccountId,
      actorRoleSnapshot: 'OWNER',
      actionKey: 'OWNERSHIP_TRANSFER_INITIATED',
      targetType: 'SHOP',
      targetId: opts.shopId,
      redactedMetadata: { transferId: transfer.id, provisional: true },
    });
    await enqueueOutboxEvent(tx, {
      aggregateType: 'SHOP',
      aggregateId: opts.shopId,
      eventType: 'NotificationRequested',
      payloadMinimal: {
        recipientAccountId: resolvedTargetAccountId,
        notificationType: 'OWNERSHIP_TRANSFER',
        templateKey: 'ownership_transfer_invite_v1',
        relatedEntityType: 'SHOP',
        relatedEntityId: opts.shopId,
        safeTitle: 'Shop ownership transfer awaiting your response',
        safeBody: 'You have been nominated as successor Owner for a DIU Marketplace shop.',
        mandatory: true,
      },
    });
    return transfer;
  });
}

export async function acceptShopOwnershipTransfer(opts: {
  shopId: string;
  transferId: string;
  acceptingAccountId: string;
  formerOwnerRole?: 'MANAGER' | 'EDITOR' | 'REMOVED';
}) {
  const db = getDb();
  const cfg = getConfig();

  return db.$transaction(async (tx) => {
    const lockedShopRows = await tx.$queryRaw<Array<{ id: string; shop_status: string }>>`
      SELECT id, shop_status::text AS shop_status FROM shop WHERE id = ${opts.shopId}::uuid FOR UPDATE
    `;
    const lockedShop = lockedShopRows[0];
    if (!lockedShop) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Shop not found.' });
    }
    if (
      ['SUSPENDED', 'DELETION_PENDING', 'PERMANENTLY_DELETED'].includes(lockedShop.shop_status)
    ) {
      throw new ApiException({
        status: lockedShop.shop_status === 'PERMANENTLY_DELETED' ? 410 : 409,
        code: lockedShop.shop_status === 'PERMANENTLY_DELETED' ? 'GONE' : 'SHOP_NOT_ACTIVE',
        message: `Ownership transfer cannot complete while shop is ${lockedShop.shop_status}.`,
      });
    }

    const transfer = await tx.shopOwnershipTransfer.findFirst({
      where: { id: opts.transferId, shopId: opts.shopId },
    });
    if (!transfer) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Transfer not found.' });
    }
    if (transfer.targetAccountId !== opts.acceptingAccountId) {
      throw new ApiException({ status: 403, code: 'FORBIDDEN', message: 'Only the designated target account may accept this transfer.' });
    }
    if (transfer.transferStatus !== 'PENDING') {
      throw new ApiException({ status: 409, code: 'TRANSITION_ALREADY_COMPLETED', message: 'Transfer is no longer pending.' });
    }
    if (transfer.expiresAt <= new Date()) {
      await tx.shopOwnershipTransfer.update({
        where: { id: transfer.id },
        data: { transferStatus: 'EXPIRED', respondedAt: new Date() },
      });
      throw new ApiException({ status: 410, code: 'GONE', message: 'Ownership transfer window has expired.' });
    }

    // Re-check target eligibility (including validUntil) & one-owned-shop invariant at commit time (WF-06)
    const eligible = await tx.eligibilityCase.findFirst({
      where: { accountId: opts.acceptingAccountId, ...activeEligibilityWhere() },
    });
    if (!eligible) {
      throw new ApiException({ status: 403, code: 'ELIGIBILITY_REQUIRED', message: 'Recipient eligibility is no longer valid.' });
    }

    const otherOwned = await tx.shopMembership.findFirst({
      where: {
        accountId: opts.acceptingAccountId,
        shopRole: 'OWNER',
        membershipStatus: 'ACTIVE',
        shopId: { not: opts.shopId },
      },
    });
    if (otherOwned) {
      throw new ApiException({ status: 409, code: 'SHOP_ALREADY_OWNED', message: 'Recipient already owns another active shop.' });
    }

    const currentOwnerMembership = await tx.shopMembership.findFirst({
      where: { shopId: opts.shopId, shopRole: 'OWNER', membershipStatus: 'ACTIVE' },
    });
    if (!currentOwnerMembership) {
      throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Current shop owner membership missing.' });
    }

    const now = new Date();
    const postRole = opts.formerOwnerRole ?? 'MANAGER';
    const existingTargetMembership = await tx.shopMembership.findFirst({
      where: { shopId: opts.shopId, accountId: opts.acceptingAccountId, membershipStatus: 'ACTIVE' },
    });

    if (!existingTargetMembership && (postRole === 'MANAGER' || postRole === 'EDITOR')) {
      const activeCount = await tx.shopMembership.count({
        where: { shopId: opts.shopId, membershipStatus: 'ACTIVE' },
      });
      if (activeCount >= cfg.shopTeamMaxMembers) {
        throw new ApiException({
          status: 409,
          code: 'TEAM_CAP_REACHED',
          message: 'Shop team member cap reached; demote formerOwnerRole to REMOVED or free a slot.',
        });
      }
    }

    // 1. End previous Owner slot atomically (respects partial unique index DATA-004 / DATA-005)
    await tx.shopMembership.update({
      where: { id: currentOwnerMembership.id },
      data: { membershipStatus: 'TRANSFERRED_OUT', endedAt: now },
    });
    if (postRole === 'MANAGER' || postRole === 'EDITOR') {
      await tx.shopMembership.create({
        data: {
          shopId: opts.shopId,
          accountId: currentOwnerMembership.accountId,
          shopRole: postRole,
          membershipStatus: 'ACTIVE',
          createdByAccountId: opts.acceptingAccountId,
        },
      });
    }

    // 2. Promote target account (end any prior non-owner active membership first per DATA-006)
    if (existingTargetMembership) {
      await tx.shopMembership.update({
        where: { id: existingTargetMembership.id },
        data: { membershipStatus: 'TRANSFERRED_OUT', endedAt: now },
      });
    }
    await tx.shopMembership.create({
      data: {
        shopId: opts.shopId,
        accountId: opts.acceptingAccountId,
        shopRole: 'OWNER',
        membershipStatus: 'ACTIVE',
        createdByAccountId: currentOwnerMembership.accountId,
      },
    });

    // 3. Append immutable ownership history + lifecycle event + resolve open graduation grace
    await tx.shopOwnershipHistory.create({
      data: {
        shopId: opts.shopId,
        previousOwnerAccountId: currentOwnerMembership.accountId,
        newOwnerAccountId: opts.acceptingAccountId,
        initiatedByAccountId: transfer.initiatorAccountId,
        reasonCode: 'CONTROLLED_OWNERSHIP_TRANSFER',
      },
    });
    await tx.shopLifecycleEvent.create({
      data: {
        shopId: opts.shopId,
        fromStatus: 'OWNERSHIP_ACTIVE',
        toStatus: 'OWNERSHIP_TRANSFERRED',
        actorAccountId: opts.acceptingAccountId,
        reasonCode: 'OWNERSHIP_TRANSFER_COMPLETED',
      },
    });
    await tx.ownerEligibilityTransition.updateMany({
      where: { shopId: opts.shopId, transitionStatus: 'OPEN' },
      data: {
        transitionStatus: 'TRANSFERRED',
        resolvedAt: now,
        resolutionReason: 'SUCCESSOR_ACCEPTED',
      },
    });

    const completed = await tx.shopOwnershipTransfer.update({
      where: { id: transfer.id },
      data: {
        transferStatus: 'COMPLETED',
        respondedAt: now,
        completedAt: now,
        rowVersion: { increment: 1 },
      },
    });

    await appendAuditEvent(tx, {
      actorType: 'ACCOUNT',
      actorAccountId: opts.acceptingAccountId,
      actorRoleSnapshot: 'OWNER',
      actionKey: 'OWNERSHIP_TRANSFER_COMPLETED',
      targetType: 'SHOP',
      targetId: opts.shopId,
      redactedMetadata: { transferId: transfer.id, formerOwnerRole: postRole },
    });
    await enqueueOutboxEvent(tx, {
      aggregateType: 'SHOP',
      aggregateId: opts.shopId,
      eventType: 'ShopOwnershipChanged',
      payloadMinimal: { shopId: opts.shopId, transferId: transfer.id },
    });

    return completed;
  });
}

/**
 * WF-07: Open 60-day graduation/ineligibility grace transition or pause overdue shops.
 */
export async function processExpiredGraduationTransitions(
  tx?: Prisma.TransactionClient
): Promise<number> {
  const db = tx ?? getDb();
  const now = new Date();
  const expired = await db.ownerEligibilityTransition.findMany({
    where: {
      transitionStatus: 'OPEN',
      graceDeadlineAt: { lte: now },
    },
    take: 200,
  });

  let pausedCount = 0;
  for (const tr of expired) {
    const updated = await db.shop.updateMany({
      where: { id: tr.shopId, shopStatus: 'PUBLISHED' },
      data: { shopStatus: 'PAUSED', pausedAt: now, rowVersion: { increment: 1 } },
    });
    await db.ownerEligibilityTransition.update({
      where: { id: tr.id },
      data: {
        transitionStatus: 'PAUSED',
        resolvedAt: now,
        resolutionReason: 'GRACE_DEADLINE_EXPIRED',
      },
    });
    if (updated.count > 0) {
      await db.shopLifecycleEvent.create({
        data: {
          shopId: tr.shopId,
          fromStatus: 'PUBLISHED',
          toStatus: 'PAUSED',
          reasonCode: 'GRADUATION_GRACE_EXPIRED',
        },
      });
      pausedCount++;
    }
  }
  return pausedCount;
}
