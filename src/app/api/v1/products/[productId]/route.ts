import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { checkRateLimitDistributed } from '@/lib/rate-limit';
import { assertUuid } from '@/lib/validation/parse';
import { ApiException } from '@/lib/errors';
import { toPublicProductDetail } from '@/domain/catalogue/projections';

/**
 * GET /api/v1/products/{productId} — getPublicProduct
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ productId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    await checkRateLimitDistributed(req, 'public');
    await ensurePgliteMigrated();
    const { productId } = await context.params;
    assertUuid(productId, 'productId');

    const db = getDb();
    const product = await db.product.findUnique({
      where: { id: productId },
      include: {
        shop: {
          include: {
            profile: true,
            slugHistory: true,
            contactMethods: { where: { isPublic: true, validationStatus: 'VALID' } },
            publicLocation: true,
          },
        },
        productCategory: true,
        tagAssignments: { include: { productTag: true } },
        media: { include: { mediaAsset: true } },
        variants: { where: { isActive: true } },
        attributeValues: { include: { attributeDefinition: true } },
      },
    });

    if (!product || product.productStatus === 'ARCHIVED') {
      throw new ApiException({
        status: product?.productStatus === 'ARCHIVED' ? 410 : 404,
        code: product?.productStatus === 'ARCHIVED' ? 'GONE' : 'NOT_FOUND',
        message: 'Product not found.',
      });
    }

    if (
      product.productStatus !== 'PUBLISHED' ||
      product.shop.shopStatus !== 'PUBLISHED'
    ) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }

    return jsonSuccess(toPublicProductDetail(product), {
      requestId,
      cacheControl: 'public, max-age=30',
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/products/{productId}');
  }
}
