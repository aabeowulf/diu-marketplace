import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireAuth, requireShopRole } from '@/lib/auth/session';
import { assertUuid } from '@/lib/validation/parse';
import { ApiException } from '@/lib/errors';
import { toMediaAssetDto } from '@/domain/catalogue/projections';
import { deletePrivateObject } from '@/lib/integrations/storage';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ mediaId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const { mediaId } = await context.params;
    assertUuid(mediaId, 'mediaId');

    const db = getDb();
    const asset = await db.mediaAsset.findUnique({
      where: { id: mediaId },
      include: { derivatives: true },
    });
    if (!asset) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
    }

    if (asset.shopId) {
      await requireShopRole(req, asset.shopId, ['OWNER', 'MANAGER', 'EDITOR']);
    } else if (asset.uploadedByAccountId !== auth.accountId) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
    }

    return jsonSuccess(toMediaAssetDto(asset), { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/media/{mediaId}');
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ mediaId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const auth = await requireAuth(req);
    const { mediaId } = await context.params;
    assertUuid(mediaId, 'mediaId');

    const db = getDb();
    const asset = await db.mediaAsset.findUnique({
      where: { id: mediaId },
      include: { derivatives: true },
    });
    if (!asset) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
    }
    if (asset.shopId) {
      await requireShopRole(req, asset.shopId, ['OWNER', 'MANAGER']);
    } else if (asset.uploadedByAccountId !== auth.accountId) {
      throw new ApiException({ status: 403, code: 'FORBIDDEN', message: 'Cannot delete another user media asset.' });
    }

    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM media_asset WHERE id = ${mediaId}::uuid FOR UPDATE`;
      const fresh = await tx.mediaAsset.findUnique({
        where: { id: mediaId },
        include: {
          _count: { select: { productMedia: true, shopLogoRefs: true, shopCoverRefs: true } },
        },
      });
      if (!fresh || fresh.assetStatus === 'DELETED') {
        throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Media asset not found.' });
      }
      if (fresh._count.productMedia > 0 || fresh._count.shopLogoRefs > 0 || fresh._count.shopCoverRefs > 0) {
        throw new ApiException({
          status: 409,
          code: 'CONFLICT',
          message: 'Detach media asset from products and shop branding before deleting.',
        });
      }
      await tx.mediaAsset.update({
        where: { id: mediaId },
        data: { assetStatus: 'DELETED', deletedAt: new Date() },
      });
      await tx.mediaAccessEvent.create({
        data: {
          mediaAssetId: mediaId,
          actorAccountId: auth.accountId,
          accessPurpose: 'OWNER_DELETE',
          accessAction: 'DELETE',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actionKey: 'MEDIA_ASSET_DELETED',
        targetType: 'MEDIA_ASSET',
        targetId: mediaId,
      });
    });

    // Clean private quarantine & approved derivative objects safely
    await deletePrivateObject('quarantine', asset.bucketKey);
    for (const d of asset.derivatives) {
      await deletePrivateObject('approved', d.storageObjectKey);
    }

    return jsonSuccess({ accepted: true, status: 'MEDIA_DELETED' }, { requestId, status: 202 });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/media/{mediaId}');
  }
}
