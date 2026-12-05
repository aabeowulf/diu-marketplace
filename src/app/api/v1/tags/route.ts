import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'public');
    await ensurePgliteMigrated();
    const db = getDb();
    const q = req.nextUrl.searchParams.get('q')?.trim() ?? '';
    const { limit, offset } = parsePaginationParams(req, 'listPublicTags');

    const rows = await db.productTag.findMany({
      where: {
        tagStatus: 'ACTIVE',
        ...(q
          ? {
              OR: [
                { nameEn: { contains: q, mode: 'insensitive' } },
                { tagKey: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { nameEn: 'asc' },
      skip: offset,
      take: limit + 1,
    });

    const mapped = rows.map((t) => ({
      id: t.id,
      tagKey: t.tagKey,
      nameEn: t.nameEn,
      nameBn: t.nameBn,
    }));
    const paged = buildPageResult(mapped, limit, offset, 'listPublicTags');
    return jsonSuccess(paged.items, { requestId, page: paged.page, cacheControl: 'public, max-age=120' });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/tags');
  }
}
