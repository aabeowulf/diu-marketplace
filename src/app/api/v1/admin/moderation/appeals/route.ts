import { AppealStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { parseEnumParam } from '@/lib/validation/parse';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'moderation:read');
    const status = parseEnumParam(
      req.nextUrl.searchParams.get('status'),
      ['SUBMITTED', 'IN_REVIEW', 'UPHELD', 'OVERTURNED', 'WITHDRAWN'] as const,
      'status'
    ) as AppealStatus | undefined;
    const { limit, offset } = parsePaginationParams(req, 'listModerationAppeals');

    const db = getDb();
    const rows = await db.moderationAppeal.findMany({
      where: { ...(status ? { appealStatus: status } : {}) },
      orderBy: { submittedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((a) => ({
      id: a.id,
      caseId: a.moderationCaseId,
      appealStatus: a.appealStatus,
      appealReason: a.appealReason,
      decisionReason: a.decisionReason,
      submittedAt: a.submittedAt.toISOString(),
      decidedAt: a.decidedAt ? a.decidedAt.toISOString() : null,
    }));

    const paged = buildPageResult(mapped, limit, offset, 'listModerationAppeals');
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/moderation/appeals');
  }
}
