import { InvitationStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { toInvitationDto } from '@/domain/catalogue/projections';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const db = getDb();
    const status = req.nextUrl.searchParams.get('status') as InvitationStatus | null;
    const { limit, offset } = parsePaginationParams(req, `listMyInvitations:${auth.accountId}`);

    const rows = await db.shopInvitation.findMany({
      where: {
        invitedAccountId: auth.accountId,
        ...(status ? { invitationStatus: status } : {}),
      },
      include: { shop: { include: { profile: true } } },
      orderBy: { createdAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const paged = buildPageResult(rows.map(toInvitationDto), limit, offset, `listMyInvitations:${auth.accountId}`);
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/me/invitations');
  }
}
