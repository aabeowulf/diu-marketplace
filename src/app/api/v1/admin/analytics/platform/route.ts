import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'analytics:platform');
    const db = getDb();

    const [
      totalAccounts,
      eligibleAccounts,
      publishedShops,
      publishedProducts,
      openModerationCases,
      pendingEligibilityCases,
      shopAggregates,
    ] = await Promise.all([
      db.account.count({ where: { accountStatus: 'ACTIVE' } }),
      db.eligibilityCase.count({ where: { isCurrent: true, caseStatus: 'ELIGIBLE' } }),
      db.shop.count({ where: { shopStatus: 'PUBLISHED' } }),
      db.product.count({ where: { productStatus: 'PUBLISHED' } }),
      db.moderationCase.count({ where: { caseStatus: { in: ['QUEUED', 'IN_REVIEW', 'ESCALATED', 'APPEALED'] } } }),
      db.eligibilityCase.count({ where: { caseStatus: { in: ['SUBMITTED', 'PENDING', 'EXCEPTION_REVIEW'] } } }),
      db.shopDailyAggregate.findMany({ orderBy: { metricDay: 'desc' }, take: 30 }),
    ]);

    const totals = shopAggregates.reduce(
      (acc, r) => ({
        shopViews: acc.shopViews + Number(r.shopViewCount),
        productViews: acc.productViews + Number(r.productViewCount),
        contactClicks: acc.contactClicks + Number(r.contactClickCount),
      }),
      { shopViews: 0, productViews: 0, contactClicks: 0 }
    );

    return jsonSuccess(
      {
        granularity: 'daily',
        privacyNote: 'Platform-wide aggregate counts only; zero visitor identifiers.',
        counts: {
          activeAccounts: totalAccounts,
          eligibleStudents: eligibleAccounts,
          publishedShops,
          publishedProducts,
          openModerationCases,
          pendingEligibilityCases,
        },
        engagementTotals: totals,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/analytics/platform');
  }
}
