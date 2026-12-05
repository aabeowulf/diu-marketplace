import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAuth, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { CompleteMediaUploadRequestSchema } from '@/lib/validation/schemas';
import { ApiException } from '@/lib/errors';
import { runMediaSafetyPipeline, verifyUploadToken } from '@/domain/media/pipeline';
import { toMediaAssetDto } from '@/domain/catalogue/projections';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ mediaId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const { mediaId } = await context.params;
    assertUuid(mediaId, 'mediaId');
    const body = await validateRequestBody(req, CompleteMediaUploadRequestSchema);

    const verified = verifyUploadToken(body.uploadToken);
    if (!verified || verified.mediaId !== mediaId || verified.accountId !== auth.accountId) {
      throw new ApiException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Invalid or expired upload token.',
      });
    }

    const db = getDb();
    const asset = await db.mediaAsset.findUnique({ where: { id: mediaId } });
    if (!asset) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
    }
    if (asset.shopId) {
      await requireShopRole(req, asset.shopId, ['OWNER', 'MANAGER', 'EDITOR']);
    }

    const processed = await runMediaSafetyPipeline({
      mediaId,
      actorAccountId: auth.accountId,
      expectedChecksum: body.checksum,
    });

    return jsonSuccess(toMediaAssetDto(processed), { requestId, status: 202 });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/media/{mediaId}/complete');
  }
}
