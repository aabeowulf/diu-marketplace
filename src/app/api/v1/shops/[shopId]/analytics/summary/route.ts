import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireShopRole } from '@/lib/auth/session';
import { assertUuid, parseIsoDateParam } from '@/lib/validation/parse';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId } = await context.params;
    assertUuid(shopId, 'shopId');
    await requireShopRole(req, shopId, ['OWNER', 'MANAGER']);

    const sp = req.nextUrl.searchParams;
    const from = parseIsoDateParam(sp.get('from'), 'from') ?? new Date(Date.now() - 30 * 86400_000);
    const to = parseIsoDateParam(sp.get('to'), 'to') ?? new Date();

    const db = getDb();
    const rows = await db.shopDailyAggregate.findMany({
      where: {
        shopId,
        metricDay: { gte: from, lte: to },
      },
      orderBy: { metricDay: 'asc' },
    });

    const totals = rows.reduce(
      (acc, r) => ({
        shopViews: acc.shopViews + Number(r.shopViewCount),
        productViews: acc.productViews + Number(r.productViewCount),
        contactClicks: acc.contactClicks + Number(r.contactClickCount),
      }),
      { shopViews: 0, productViews: 0, contactClicks: 0 }
    );

    return jsonSuccess(
      {
        shopId,
        granularity: 'daily',
        privacyNote: 'Aggregate counts only; no visitor identifiers or individual browsing history.',
        totals,
        series: rows.map((r) => ({
          day: r.metricDay.toISOString().slice(0, 10),
          shopViews: Number(r.shopViewCount),
          productViews: Number(r.productViewCount),
          contactClicks: Number(r.contactClickCount),
        })),
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/analytics/summary');
  }
}
