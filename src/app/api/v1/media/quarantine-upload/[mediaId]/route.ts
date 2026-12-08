import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { assertUuid } from '@/lib/validation/parse';
import { getConfig } from '@/lib/env';
import { sha256Hex } from '@/lib/crypto';
import { ApiException } from '@/lib/errors';
import { verifyUploadToken } from '@/domain/media/pipeline';
import { putPrivateObject } from '@/lib/integrations/storage';

async function readBodyWithByteLimit(req: NextRequest, maxBytes: number): Promise<Buffer> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader.trim());
    if (!Number.isFinite(declaredLength) || declaredLength < 0) {
      throw new ApiException({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Invalid Content-Length header.',
      });
    }
    if (declaredLength > maxBytes) {
      throw new ApiException({
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Upload exceeds maximum file size.',
      });
    }
  }

  if (!req.body) {
    return Buffer.alloc(0);
  }

  const reader = req.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel('Upload exceeds maximum file size.').catch(() => {});
        throw new ApiException({
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Upload exceeds maximum file size.',
        });
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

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
    if (asset.assetStatus !== 'UPLOADED' && asset.assetStatus !== 'QUARANTINED') {
      throw new ApiException({ status: 409, code: 'CONFLICT', message: 'Media asset is no longer awaiting upload.' });
    }
    if (asset.shopId) {
      const member = await db.shopMembership.findFirst({
        where: {
          shopId: asset.shopId,
          accountId: verified.accountId,
          membershipStatus: 'ACTIVE',
          shopRole: { in: ['OWNER', 'MANAGER', 'EDITOR'] },
        },
      });
      if (!member) {
        throw new ApiException({ status: 403, code: 'SHOP_ROLE_REQUIRED', message: 'Active shop membership is required.' });
      }
    }

    const cfg = getConfig();
    const buf = await readBodyWithByteLimit(req, cfg.mediaMaxUploadBytes);
    if (buf.length === 0) {
      throw new ApiException({ status: 400, code: 'BAD_REQUEST', message: 'Empty upload payload.' });
    }

    const actualSha = sha256Hex(buf);
    if (asset.sha256Checksum && !/^0{64}$/.test(asset.sha256Checksum) && asset.sha256Checksum.toLowerCase() !== actualSha) {
      throw new ApiException({ status: 422, code: 'VALIDATION_FAILED', message: 'Uploaded bytes do not match declared checksum.' });
    }

    await putPrivateObject(
      'quarantine',
      asset.bucketKey,
      buf,
      asset.declaredMimeType ?? 'application/octet-stream'
    );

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
