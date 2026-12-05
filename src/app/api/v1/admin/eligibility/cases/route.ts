import { EligibilityCaseStatus } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { parseEnumParam } from '@/lib/validation/parse';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'eligibility:read');
    const status = parseEnumParam(
      req.nextUrl.searchParams.get('status'),
      [
        'SUBMITTED',
        'PENDING',
        'ELIGIBLE',
        'INELIGIBLE',
        'EXPIRED',
        'EXCEPTION_REVIEW',
        'WITHDRAWN',
      ] as const,
      'status'
    ) as EligibilityCaseStatus | undefined;
    const { limit, offset } = parsePaginationParams(req, 'listEligibilityReviewCases');

    const db = getDb();
    const rows = await db.eligibilityCase.findMany({
      where: { ...(status ? { caseStatus: status } : {}) },
      include: {
        account: {
          include: { emails: { where: { isPrimary: true }, take: 1 } },
        },
        _count: { select: { checks: true, decisions: true, evidenceReferences: true } },
      },
      orderBy: { openedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((c) => ({
      id: c.id,
      accountId: c.accountId,
      displayName: c.account.displayName,
      primaryEmail: c.account.emails[0]?.emailOriginal ?? null,
      caseStatus: c.caseStatus,
      verificationRoute: c.verificationRoute,
      openedAt: c.openedAt.toISOString(),
      validUntil: c.validUntil ? c.validUntil.toISOString() : null,
      checkCount: c._count.checks,
      evidenceCount: c._count.evidenceReferences,
    }));

    const paged = buildPageResult(mapped, limit, offset, 'listEligibilityReviewCases');
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/eligibility/cases');
  }
}
