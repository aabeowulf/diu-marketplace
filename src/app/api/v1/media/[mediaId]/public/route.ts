import { NextRequest, NextResponse } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, resolveRequestId } from '@/lib/envelope';
import { assertUuid } from '@/lib/validation/parse';
import { ApiException } from '@/lib/errors';
import { getPrivateObject } from '@/lib/integrations/storage';

/**
 * GET /api/v1/media/{mediaId}/public
 * Serves ONLY approved derivatives when assetStatus === READY and scanResult === CLEAN.
 * Quarantine originals are NEVER served here (DATA-019 / WF-04).
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ mediaId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    await ensurePgliteMigrated();
    const { mediaId } = await context.params;
    assertUuid(mediaId, 'mediaId');
    const kind = req.nextUrl.searchParams.get('kind') === 'THUMBNAIL' ? 'THUMBNAIL' : 'CARD';

    const db = getDb();
    const asset = await db.mediaAsset.findUnique({
      where: { id: mediaId },
      include: { derivatives: true, shop: { select: { shopStatus: true } } },
    });

    if (
      !asset ||
      asset.assetStatus !== 'READY' ||
      asset.scanResult !== 'CLEAN' ||
      (asset.shop && asset.shop.shopStatus !== 'PUBLISHED')
    ) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Approved media not found.' });
    }

    const derivative =
      asset.derivatives.find((d) => d.derivativeKind === kind) ??
      asset.derivatives[0];
    if (!derivative) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Approved media derivative missing.' });
    }

    const etag = `"${derivative.id}-${(asset.approvedAt ?? asset.createdAt).getTime()}"`;
    const cacheControl = 'public, max-age=60, must-revalidate';
    if (req.headers.get('if-none-match') === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          'Cache-Control': cacheControl,
          ETag: etag,
          'X-Content-Type-Options': 'nosniff',
          'X-Request-ID': requestId,
        },
      });
    }

    const bytes = await getPrivateObject('approved', derivative.storageObjectKey);
    if (!bytes) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Media file missing.' });
    }

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': derivative.mimeType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': cacheControl,
        ETag: etag,
        'X-Request-ID': requestId,
      },
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/media/{mediaId}/public');
  }
}
