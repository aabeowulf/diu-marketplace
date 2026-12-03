import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const unreadOnly = req.nextUrl.searchParams.get('unreadOnly') === 'true';
    const { limit, offset } = parsePaginationParams(req, `listMyNotifications:${auth.accountId}`);

    const db = getDb();
    const rows = await db.notification.findMany({
      where: {
        recipientAccountId: auth.accountId,
        ...(unreadOnly ? { readAt: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((n) => ({
      id: n.id,
      notificationType: n.notificationType,
      channelType: n.channelType,
      title: n.safeTitle ?? n.notificationType,
      body: n.safeBody ?? '',
      relatedEntityType: n.relatedEntityType,
      relatedEntityId: n.relatedEntityId,
      status: n.notificationStatus,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    }));

    const paged = buildPageResult(mapped, limit, offset, `listMyNotifications:${auth.accountId}`);
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/notifications');
  }
}
