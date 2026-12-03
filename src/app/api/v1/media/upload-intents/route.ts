import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireShopRole } from '@/lib/auth/session';
import { validateRequestBody } from '@/lib/validation/parse';
import { CreateMediaUploadIntentRequestSchema } from '@/lib/validation/schemas';
import { checkIdempotency } from '@/lib/idempotency';
import { getConfig } from '@/lib/env';
import { ApiException } from '@/lib/errors';
import { signUploadToken } from '@/domain/media/pipeline';

/**
 * POST /api/v1/media/upload-intents — createMediaUploadIntent (WF-04)
 */
export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const body = await validateRequestBody(req, CreateMediaUploadIntentRequestSchema);
    const { auth } = await requireShopRole(req, body.shopId, ['OWNER', 'MANAGER', 'EDITOR']);

    const cfg = getConfig();
    if (body.sizeBytes > cfg.mediaMaxUploadBytes) {
      throw new ApiException({
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: `Maximum media upload size is ${cfg.mediaMaxUploadBytes} bytes.`,
      });
    }

    const idem = await checkIdempotency({
      req,
      operationKey: `createMediaUploadIntent:${body.shopId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    const mediaId = idem.replayed && idem.existingResourceId ? idem.existingResourceId : crypto.randomUUID();
    const cleanName = body.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const bucketKey = `quarantine/${body.shopId}/${mediaId}_${cleanName}`;

    if (!idem.replayed) {
      await db.$transaction(async (tx) => {
        await tx.mediaAsset.create({
          data: {
            id: mediaId,
            uploadedByAccountId: auth.accountId,
            shopId: body.shopId,
            storageProviderKey: cfg.mediaStorageBackend === 's3' ? 's3_compatible' : 'local_fs',
            bucketKey,
            originalFilename: cleanName,
            declaredMimeType: body.contentType,
            fileSizeBytes: BigInt(body.sizeBytes),
            sha256Checksum: body.checksum ?? '0'.repeat(64),
            assetStatus: 'UPLOADED',
            scanResult: 'PENDING',
          },
        });
        if (idem.commitRecord) {
          await idem.commitRecord(tx, {
            statusCode: 201,
            resourceType: 'MEDIA_ASSET',
            resourceId: mediaId,
          });
        }
      });
    }

    const expiresAt = Date.now() + 15 * 60 * 1000;
    const uploadToken = signUploadToken({
      mediaId,
      shopId: body.shopId,
      accountId: auth.accountId,
      exp: expiresAt,
    });

    return jsonSuccess(
      {
        mediaId,
        uploadUrl: `/api/v1/media/quarantine-upload/${mediaId}`,
        uploadMethod: 'PUT',
        uploadToken,
        expiresAt: new Date(expiresAt).toISOString(),
      },
      { requestId, status: 201 }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/media/upload-intents');
  }
}
