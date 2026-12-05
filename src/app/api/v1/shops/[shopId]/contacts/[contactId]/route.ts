import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { UpdateShopContactRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; contactId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, contactId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(contactId, 'contactId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);
    const body = await validateRequestBody(req, UpdateShopContactRequestSchema);

    const db = getDb();
    const contact = await db.shopContactMethod.findFirst({ where: { id: contactId, shopId } });
    if (!contact) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Contact method not found.' });
    }

    if (body.isPublic === false) {
      const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
      if (shop.shopStatus === 'PUBLISHED') {
        const otherPublic = await db.shopContactMethod.count({
          where: { shopId, isPublic: true, validationStatus: 'VALID', id: { not: contactId } },
        });
        if (otherPublic === 0) {
          throw new ApiException({
            status: 409,
            code: 'CONFLICT',
            message: 'Cannot hide the last valid public contact method while shop is published.',
          });
        }
      }
    }

    const normalizedVal =
      body.value !== undefined
        ? contact.channelType === 'EMAIL'
          ? body.value.trim().toLowerCase()
          : contact.channelType === 'WHATSAPP' || contact.channelType === 'PHONE'
            ? body.value.trim().replace(/[\s()-]+/g, '')
            : body.value.trim()
        : undefined;

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.shopContactMethod.update({
        where: { id: contactId },
        data: {
          ...(body.value !== undefined && normalizedVal !== undefined
            ? { destinationInput: body.value, destinationNormalized: normalizedVal }
            : {}),
          ...(body.label !== undefined ? { displayLabel: body.label } : {}),
          ...(body.isPublic !== undefined ? { isPublic: body.isPublic } : {}),
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_CONTACT_UPDATED',
        targetType: 'SHOP_CONTACT',
        targetId: contactId,
      });
      return row;
    });

    return jsonSuccess(
      {
        id: updated.id,
        channelType: updated.channelType,
        label: updated.displayLabel,
        destination: updated.destinationNormalized,
        validationStatus: updated.validationStatus,
        isPublic: updated.isPublic,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/contacts/{contactId}');
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; contactId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, contactId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(contactId, 'contactId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);

    const db = getDb();
    const contact = await db.shopContactMethod.findFirst({ where: { id: contactId, shopId } });
    if (!contact) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Contact method not found.' });
    }

    const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
    if (shop.shopStatus === 'PUBLISHED' && contact.isPublic) {
      const remaining = await db.shopContactMethod.count({
        where: { shopId, isPublic: true, validationStatus: 'VALID', id: { not: contactId } },
      });
      if (remaining === 0) {
        throw new ApiException({
          status: 409,
          code: 'CONFLICT',
          message: 'Cannot delete the last valid public contact method while shop is published.',
        });
      }
    }

    await db.$transaction(async (tx) => {
      await tx.shopContactMethod.delete({ where: { id: contactId } });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_CONTACT_REMOVED',
        targetType: 'SHOP_CONTACT',
        targetId: contactId,
      });
    });

    return jsonSuccess({ accepted: true, status: 'CONTACT_REMOVED' }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/contacts/{contactId}');
  }
}
