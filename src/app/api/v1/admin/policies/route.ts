import { PolicyScopeType } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { parseEnumParam } from '@/lib/validation/parse';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'policy:manage');
    const scope = parseEnumParam(
      req.nextUrl.searchParams.get('scope'),
      ['GLOBAL', 'SHOP_CATEGORY', 'PRODUCT_CATEGORY'] as const,
      'scope'
    ) as PolicyScopeType | undefined;
    const { limit, offset } = parsePaginationParams(req, 'listPlatformPolicies');

    const db = getDb();
    const rows = await db.platformPolicy.findMany({
      where: { ...(scope ? { scopeType: scope } : {}) },
      orderBy: [{ policyKey: 'asc' }, { version: 'desc' }],
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((p) => ({
      id: p.id,
      policyKey: p.policyKey,
      scopeType: p.scopeType,
      policyValue: p.policyValue,
      version: p.version,
      effectiveFrom: p.effectiveFrom.toISOString(),
      effectiveUntil: p.effectiveUntil ? p.effectiveUntil.toISOString() : null,
    }));

    const paged = buildPageResult(mapped, limit, offset, 'listPlatformPolicies');
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/policies');
  }
}
