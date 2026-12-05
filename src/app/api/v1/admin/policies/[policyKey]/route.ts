import { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAdminCapability } from '@/lib/auth/session';
import { validateRequestBody } from '@/lib/validation/parse';
import { UpdatePlatformPolicyRequestSchema } from '@/lib/validation/schemas';
import { makeEtag, requireValidIfMatchVersion } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ policyKey: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAdminCapability(req, 'policy:manage', { requireStepUp: true });
    const { policyKey } = await context.params;
    if (!/^[a-z0-9_.-]{2,100}$/i.test(policyKey)) {
      throw new ApiException({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Invalid policyKey format.',
      });
    }
    const body = await validateRequestBody(req, UpdatePlatformPolicyRequestSchema);
    const ifMatch = requireValidIfMatchVersion(req.headers.get('if-match'));

    const db = getDb();
    const effectiveFrom = new Date(body.effectiveAt);

    const created = await db.$transaction(async (tx) => {
      const latest = await tx.platformPolicy.findFirst({
        where: { policyKey, scopeType: 'GLOBAL' },
        orderBy: { version: 'desc' },
      });

      if (latest && ifMatch !== null && ifMatch !== BigInt(latest.version)) {
        throw new ApiException({ status: 412, code: 'ETAG_MISMATCH', message: 'Policy version mismatch.' });
      }

      const nextVersion = latest ? latest.version + 1 : 1;
      if (latest && !latest.effectiveUntil) {
        await tx.platformPolicy.update({
          where: { id: latest.id },
          data: { effectiveUntil: effectiveFrom },
        });
      }
      const next = await tx.platformPolicy.create({
        data: {
          policyKey,
          scopeType: 'GLOBAL',
          policyValue: body.value as Prisma.InputJsonValue,
          version: nextVersion,
          effectiveFrom,
          updatedByAccountId: auth.accountId,
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: 'CONFIGURATION_ADMIN',
        actionKey: 'PLATFORM_POLICY_UPDATED',
        targetType: 'PLATFORM_POLICY',
        targetId: next.id,
        reasonCode: body.changeReason.slice(0, 80),
        redactedMetadata: { policyKey, version: nextVersion },
      });
      return next;
    });

    return jsonSuccess(
      {
        id: created.id,
        policyKey: created.policyKey,
        scopeType: created.scopeType,
        policyValue: created.policyValue,
        version: created.version,
        effectiveFrom: created.effectiveFrom.toISOString(),
      },
      { requestId, etag: makeEtag(created.version) }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/policies/{policyKey}');
  }
}
