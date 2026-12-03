import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { assertUuid } from '@/lib/validation/parse';
import { getConfig } from '@/lib/env';
import { sha256Hex } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { verifyUploadToken } from '@/domain/media/pipeline';
import { putPrivateObject } from '@/lib/integrations/storage';

/**
 * PUT /api/v1/media/quarantine-upload/{mediaId}
 * Isolated private quarantine upload sink (substitutes external S3 presigned PUT locally).
 */
export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ mediaId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    await ensurePgliteMigrated();
    const { mediaId } = await context.params;
    assertUuid(mediaId, 'mediaId');

    const token =
      req.headers.get('x-upload-token') ??
      req.nextUrl.searchParams.get('uploadToken') ??
      '';
    const verified = verifyUploadToken(token);
    if (!verified || verified.mediaId !== mediaId) {
      throw new ApiException({
        status: 403,
        code: 'FORBIDDEN',
        message: 'Invalid or expired upload capability token.',
      });
    }

    const db = getDb();
    const asset = await db.mediaAsset.findUnique({ where: { id: mediaId } });
    if (!asset || asset.uploadedByAccountId !== verified.accountId) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
    }

    const buf = Buffer.from(await req.arrayBuffer());
    const cfg = getConfig();
    if (buf.length === 0) {
      throw new ApiException({ status: 400, code: 'BAD_REQUEST', message: 'Empty upload payload.' });
    }
    if (buf.length > cfg.mediaMaxUploadBytes) {
      throw new ApiException({ status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Upload exceeds maximum file size.' });
    }

    await putPrivateObject(
      'quarantine',
      asset.bucketKey,
      buf,
      asset.declaredMimeType ?? 'application/octet-stream'
    );

    const actualSha = sha256Hex(buf);
    await db.mediaAsset.update({
      where: { id: asset.id },
      data: {
        assetStatus: 'QUARANTINED',
        fileSizeBytes: BigInt(buf.length),
        sha256Checksum: actualSha,
      },
    });

    return jsonSuccess(
      { mediaId: asset.id, status: 'QUARANTINED', sizeBytes: buf.length, checksum: actualSha },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/media/quarantine-upload/{mediaId}');
  }
}
