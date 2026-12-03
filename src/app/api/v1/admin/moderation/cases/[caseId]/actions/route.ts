import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAdminCapability } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { ApplyModerationActionRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { ApiException } from '@/lib/errors';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAdminCapability(req, 'moderation:act');
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');
    const body = await validateRequestBody(req, ApplyModerationActionRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `applyModerationAction:${caseId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.moderationAction.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(
          {
            id: existing.id,
            caseId: existing.moderationCaseId,
            actionType: existing.actionType,
            reasonCode: existing.reasonCode,
            effectiveAt: existing.effectiveAt.toISOString(),
          },
          { requestId, status: 201 }
        );
      }
    }

    const modCase = await db.moderationCase.findUnique({ where: { id: caseId } });
    if (!modCase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Moderation case not found.' });
    }

    const action = await db.$transaction(async (tx) => {
      // Apply enforcement to target entity cleanly
      if (['HIDE', 'RESTRICT', 'REMOVE'].includes(body.actionType)) {
        if (modCase.targetShopId) {
          await tx.shop.update({
            where: { id: modCase.targetShopId },
            data: { shopStatus: 'SUSPENDED', rowVersion: { increment: 1 } },
          });
        } else if (modCase.targetProductId) {
          await tx.product.update({
            where: { id: modCase.targetProductId },
            data: {
              productStatus: body.actionType === 'REMOVE' ? 'ARCHIVED' : 'DRAFT',
              rowVersion: { increment: 1 },
            },
          });
        } else if (modCase.targetContactMethodId) {
          await tx.shopContactMethod.update({
            where: { id: modCase.targetContactMethodId },
            data: { isPublic: false, validationStatus: 'REVOKED' },
          });
        } else if (modCase.targetMediaAssetId) {
          await tx.mediaAsset.update({
            where: { id: modCase.targetMediaAssetId },
            data: { assetStatus: 'REJECTED' },
          });
        }
      } else if (body.actionType === 'RESTORE') {
        if (modCase.targetShopId) {
          await tx.shop.update({
            where: { id: modCase.targetShopId },
            data: { shopStatus: 'PUBLISHED', rowVersion: { increment: 1 } },
          });
        } else if (modCase.targetProductId) {
          await tx.product.update({
            where: { id: modCase.targetProductId },
            data: { productStatus: 'PUBLISHED', rowVersion: { increment: 1 } },
          });
        }
      }

      const created = await tx.moderationAction.create({
        data: {
          moderationCaseId: caseId,
          adminAccountId: auth.accountId,
          actionType: body.actionType,
          reasonCode: body.reasonCode,
          actionNote: body.explanation,
        },
      });
      await tx.moderationCase.update({
        where: { id: caseId },
        data: {
          assignedAdminAccountId: auth.accountId,
          caseStatus: body.actionType === 'ESCALATE' ? 'ESCALATED' : 'ACTIONED',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'MODERATOR',
        actionKey: `MODERATION_ACTION_${body.actionType}`,
        targetType: 'MODERATION_CASE',
        targetId: caseId,
        reasonCode: body.reasonCode,
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'MODERATION_ACTION',
          resourceId: created.id,
        });
      }
      return created;
    });

    return jsonSuccess(
      {
        id: action.id,
        caseId: action.moderationCaseId,
        actionType: action.actionType,
        reasonCode: action.reasonCode,
        effectiveAt: action.effectiveAt.toISOString(),
      },
      { requestId, status: 201 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/moderation/cases/{caseId}/actions');
  }
}
