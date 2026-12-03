import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { AddShopContactRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';

function normalizeContactValue(type: string, raw: string): string {
  const trimmed = raw.trim();
  if (type === 'EMAIL') return trimmed.toLowerCase();
  if (type === 'WHATSAPP' || type === 'PHONE') return trimmed.replace(/[\s()-]+/g, '');
  return trimmed;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);

    const db = getDb();
    const rows = await db.shopContactMethod.findMany({
      where: { shopId },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return jsonSuccess(
      rows.map((c) => ({
        id: c.id,
        channelType: c.channelType,
        label: c.displayLabel,
        destination: c.destinationNormalized,
        validationStatus: c.validationStatus,
        isPublic: c.isPublic,
        displayOrder: c.displayOrder,
      })),
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/contacts');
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
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);
    const body = await validateRequestBody(req, AddShopContactRequestSchema);

    const normalized = normalizeContactValue(body.type, body.value);
    const db = getDb();
    const existing = await db.shopContactMethod.findFirst({
      where: { shopId, channelType: body.type, destinationNormalized: normalized },
    });
    if (existing) {
      throw new ApiException({ status: 409, code: 'CONFLICT', message: 'This contact method already exists on the shop.' });
    }

    const count = await db.shopContactMethod.count({ where: { shopId } });
    const created = await db.$transaction(async (tx) => {
      const row = await tx.shopContactMethod.create({
        data: {
          shopId,
          channelType: body.type,
          displayLabel: body.label ?? null,
          destinationInput: body.value,
          destinationNormalized: normalized,
          validationStatus: 'VALID',
          isPublic: true,
          displayOrder: count,
          validatedAt: new Date(),
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'SHOP_CONTACT_ADDED',
        targetType: 'SHOP_CONTACT',
        targetId: row.id,
      });
      return row;
    });

    return jsonSuccess(
      {
        id: created.id,
        channelType: created.channelType,
        label: created.displayLabel,
        destination: created.destinationNormalized,
        validationStatus: created.validationStatus,
        isPublic: created.isPublic,
      },
      { requestId, status: 201 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/contacts');
  }
}
