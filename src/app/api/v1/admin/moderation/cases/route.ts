import { ModerationCaseStatus, ModerationPriority } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'moderation:read');
    const sp = req.nextUrl.searchParams;
    const status = sp.get('status') as ModerationCaseStatus | null;
    const severity = sp.get('severity') as ModerationPriority | null;
    const { limit, offset } = parsePaginationParams(req, 'listModerationCases');

    const db = getDb();
    const rows = await db.moderationCase.findMany({
      where: {
        ...(status ? { caseStatus: status } : {}),
        ...(severity ? { priority: severity } : {}),
      },
      include: {
        _count: { select: { reports: true, actions: true, appeals: true } },
      },
      orderBy: [{ priority: 'asc' }, { openedAt: 'desc' }],
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((c) => ({
      id: c.id,
      caseStatus: c.caseStatus,
      priority: c.priority,
      targetType: c.targetShopId
        ? 'SHOP'
        : c.targetProductId
          ? 'PRODUCT'
          : c.targetContactMethodId
            ? 'CONTACT_METHOD'
            : 'MEDIA_ASSET',
      targetId:
        c.targetShopId ??
        c.targetProductId ??
        c.targetContactMethodId ??
        c.targetMediaAssetId,
      reportCount: c._count.reports,
      actionCount: c._count.actions,
      appealCount: c._count.appeals,
      openedAt: c.openedAt.toISOString(),
      closedAt: c.closedAt ? c.closedAt.toISOString() : null,
    }));

    const paged = buildPageResult(mapped, limit, offset, 'listModerationCases');
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/moderation/cases');
  }
}
