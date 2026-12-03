import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { assertUuid } from '@/lib/validation/parse';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'audit:read');
    const sp = req.nextUrl.searchParams;
    const actor = sp.get('actor');
    const target = sp.get('target');
    const action = sp.get('action');
    const from = sp.get('from') ? new Date(sp.get('from')!) : undefined;
    const to = sp.get('to') ? new Date(sp.get('to')!) : undefined;
    if (actor) assertUuid(actor, 'actor');

    const { limit, offset } = parsePaginationParams(req, 'listAuditEvents');
    const db = getDb();

    const rows = await db.auditEvent.findMany({
      where: {
        ...(actor ? { actorAccountId: actor } : {}),
        ...(target ? { targetType: target } : {}),
        ...(action ? { actionKey: { contains: action } } : {}),
        ...(from || to ? { eventAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
      },
      orderBy: { eventAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((e) => ({
      id: e.id,
      actorType: e.actorType,
      actorAccountId: e.actorAccountId,
      actorRoleSnapshot: e.actorRoleSnapshot,
      actionKey: e.actionKey,
      targetType: e.targetType,
      targetId: e.targetId,
      reasonCode: e.reasonCode,
      outcome: e.outcome,
      eventAt: e.eventAt.toISOString(),
      redactedMetadata: e.redactedMetadata,
    }));

    const paged = buildPageResult(mapped, limit, offset, 'listAuditEvents');
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/audit-events');
  }
}
