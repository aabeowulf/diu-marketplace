import { InvitationStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, parseEnumParam, validateRequestBody } from '@/lib/validation/parse';
import { CreateShopInvitationRequestSchema } from '@/lib/validation/schemas';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { checkIdempotency } from '@/lib/idempotency';
import { generateOpaqueToken, sha256Hex } from '@/lib/crypto';
import { getConfig } from '@/lib/env';
import { ApiException } from '@/lib/errors';
import { toInvitationDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    await requireShopRole(req, shopId, ['OWNER']);

    const status = parseEnumParam(
      req.nextUrl.searchParams.get('status'),
      ['PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED'] as const,
      'status'
    ) as InvitationStatus | undefined;
    const db = getDb();
    const { limit, offset } = parsePaginationParams(req, `listShopInvitations:${shopId}`);
    const rows = await db.shopInvitation.findMany({
      where: { shopId, ...(status ? { invitationStatus: status } : {}) },
      orderBy: { createdAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const paged = buildPageResult(rows.map(toInvitationDto), limit, offset, `listShopInvitations:${shopId}`);
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/invitations');
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER']);
    const body = await validateRequestBody(req, CreateShopInvitationRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `createShopInvitation:${shopId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    const cfg = getConfig();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.shopInvitation.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(toInvitationDto(existing), { requestId, status: 201 });
      }
    }

    const activeCount = await db.shopMembership.count({
      where: { shopId, membershipStatus: 'ACTIVE' },
    });
    if (activeCount >= cfg.shopTeamMaxMembers) {
      throw new ApiException({
        status: 409,
        code: 'TEAM_CAP_REACHED',
        message: `Shop team maximum (${cfg.shopTeamMaxMembers}) has been reached.`,
      });
    }

    let invitedAccountId: string | null = body.accountId ?? null;
    let invitedEmailHash: string | null = null;
    if (body.email) {
      const norm = body.email.trim().toLowerCase();
      invitedEmailHash = sha256Hex(norm);
      const emailRec = await db.accountEmail.findUnique({ where: { emailNormalized: norm } });
      if (emailRec) invitedAccountId = emailRec.accountId;
    }

    if (invitedAccountId) {
      const alreadyMember = await db.shopMembership.findFirst({
        where: { shopId, accountId: invitedAccountId, membershipStatus: 'ACTIVE' },
      });
      if (alreadyMember) {
        throw new ApiException({ status: 409, code: 'CONFLICT', message: 'User is already an active shop member.' });
      }
      const existingPending = await db.shopInvitation.findFirst({
        where: { shopId, invitedAccountId, invitationStatus: 'PENDING' },
      });
      if (existingPending) {
        throw new ApiException({ status: 409, code: 'INVITATION_ALREADY_EXISTS', message: 'A pending invitation already exists.' });
      }
    }

    // GAP-06: Expiry is derived strictly server-side from policy, never trusted from client
    const expiresAt = new Date(Date.now() + cfg.invitationExpiryHours * 60 * 60 * 1000);
    const rawToken = generateOpaqueToken(24);

    const created = await db.$transaction(async (tx) => {
      const inv = await tx.shopInvitation.create({
        data: {
          shopId,
          invitedAccountId,
          invitedEmailHash,
          invitedByAccountId: auth.accountId,
          invitationTokenHash: sha256Hex(rawToken),
          invitedRole: body.role,
          invitationStatus: 'PENDING',
          expiresAt,
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_INVITATION_CREATED',
        targetType: 'SHOP_INVITATION',
        targetId: inv.id,
      });
      if (invitedAccountId) {
        await enqueueOutboxEvent(tx, {
          aggregateType: 'SHOP_INVITATION',
          aggregateId: inv.id,
          eventType: 'NotificationRequested',
          payloadMinimal: {
            recipientAccountId: invitedAccountId,
            notificationType: 'TEAM_INVITATION',
            templateKey: 'shop_invitation_v1',
            relatedEntityType: 'SHOP_INVITATION',
            relatedEntityId: inv.id,
            safeTitle: 'You have been invited to join a DIU Marketplace shop',
            safeBody: `Role offered: ${body.role}. Review in your dashboard invitations.`,
          },
        });
      }
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'SHOP_INVITATION',
          resourceId: inv.id,
        });
      }
      return inv;
    });

    return jsonSuccess(toInvitationDto(created), { requestId, status: 201 });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/invitations');
  }
}
