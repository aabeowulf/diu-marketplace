import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { ApiException } from '@/lib/errors';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ caseId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'moderation:read');
    const { caseId } = await context.params;
    assertUuid(caseId, 'caseId');

    const db = getDb();
    const kase = await db.moderationCase.findUnique({
      where: { id: caseId },
      include: {
        reports: { orderBy: { createdAt: 'desc' } },
        actions: { orderBy: { effectiveAt: 'desc' } },
        appeals: { orderBy: { submittedAt: 'desc' } },
      },
    });
    if (!kase) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Moderation case not found.' });
    }

    return jsonSuccess(
      {
        id: kase.id,
        caseStatus: kase.caseStatus,
        priority: kase.priority,
        targetShopId: kase.targetShopId,
        targetProductId: kase.targetProductId,
        targetContactMethodId: kase.targetContactMethodId,
        targetMediaAssetId: kase.targetMediaAssetId,
        openedAt: kase.openedAt.toISOString(),
        closedAt: kase.closedAt ? kase.closedAt.toISOString() : null,
        reports: kase.reports.map((r) => ({
          id: r.id,
          reasonCode: r.reportReasonCode,
          details: r.reportDetails,
          reportStatus: r.reportStatus,
          createdAt: r.createdAt.toISOString(),
        })),
        actions: kase.actions.map((a) => ({
          id: a.id,
          actionType: a.actionType,
          reasonCode: a.reasonCode,
          actionNote: a.actionNote,
          adminAccountId: a.adminAccountId,
          effectiveAt: a.effectiveAt.toISOString(),
        })),
        appeals: kase.appeals.map((ap) => ({
          id: ap.id,
          appealStatus: ap.appealStatus,
          appealReason: ap.appealReason,
          submittedAt: ap.submittedAt.toISOString(),
        })),
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/moderation/cases/{caseId}');
  }
}
