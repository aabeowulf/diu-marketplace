import { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { appendAuditEvent, requireShopRole } from '@/lib/auth/session';
import { assertUuid, validateRequestBody } from '@/lib/validation/parse';
import { SubmitProductRevisionRequestSchema } from '@/lib/validation/schemas';
import { buildPageResult, parsePaginationParams } from '@/lib/pagination';
import { checkIdempotency } from '@/lib/idempotency';
import { ApiException } from '@/lib/errors';
import { toProductRevisionDto } from '@/domain/catalogue/projections';
import { enqueueOutboxEvent } from '@/domain/outbox/worker';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; productId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, productId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(productId, 'productId');
    await requireShopRole(req, shopId, ['OWNER', 'MANAGER', 'EDITOR']);

    const db = getDb();
    const prod = await db.product.findFirst({ where: { id: productId, shopId } });
    if (!prod) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }

    const { limit, offset } = parsePaginationParams(req, `listProductRevisions:${productId}`);
    const rows = await db.productRevision.findMany({
      where: { productId },
      orderBy: { submittedAt: 'desc' },
      skip: offset,
      take: limit + 1,
    });
    const paged = buildPageResult(rows.map(toProductRevisionDto), limit, offset, `listProductRevisions:${productId}`);
    return jsonSuccess(paged.items, { requestId, page: paged.page });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}/revisions');
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ shopId: string; productId: string }> }
) {
  const requestId = resolveRequestId(req);
  try {
    const { shopId, productId } = await context.params;
    assertUuid(shopId, 'shopId');
    assertUuid(productId, 'productId');
    const { auth, role } = await requireShopRole(req, shopId, ['OWNER', 'MANAGER', 'EDITOR']);
    const body = await validateRequestBody(req, SubmitProductRevisionRequestSchema);

    const idem = await checkIdempotency({
      req,
      operationKey: `submitProductRevision:${productId}`,
      accountId: auth.accountId,
      body,
      required: true,
    });

    const db = getDb();
    if (idem.replayed && idem.existingResourceId) {
      const existing = await db.productRevision.findUnique({ where: { id: idem.existingResourceId } });
      if (existing) {
        return jsonSuccess(toProductRevisionDto(existing), { requestId, status: 201 });
      }
    }

    const product = await db.product.findFirst({ where: { id: productId, shopId } });
    if (!product) {
      throw new ApiException({ status: 404, code: 'NOT_FOUND', message: 'Product not found.' });
    }
    if (body.basePublishedVersion !== product.publishedVersion) {
      throw new ApiException({
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'Base published version does not match current product version.',
      });
    }

    const existingPending = await db.productRevision.findFirst({
      where: { productId, revisionStatus: 'PENDING' },
    });
    if (existingPending) {
      throw new ApiException({
        status: 409,
        code: 'REVISION_ALREADY_PENDING',
        message: 'At most one PENDING revision may exist per product (DATA-017).',
      });
    }

    const created = await db.$transaction(async (tx) => {
      const rev = await tx.productRevision.create({
        data: {
          productId,
          submittedByAccountId: auth.accountId,
          basePublishedVersion: body.basePublishedVersion,
          payloadSchemaVersion: body.proposedSnapshot.schemaVersion ?? 1,
          proposedSnapshot: body.proposedSnapshot as Prisma.InputJsonValue,
          revisionStatus: 'PENDING',
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'ACCOUNT',
        actorAccountId: auth.accountId,
        actorRoleSnapshot: role,
        actionKey: 'PRODUCT_REVISION_SUBMITTED',
        targetType: 'PRODUCT_REVISION',
        targetId: rev.id,
      });
      await enqueueOutboxEvent(tx, {
        aggregateType: 'PRODUCT',
        aggregateId: productId,
        eventType: 'ProductRevisionSubmitted',
        payloadMinimal: { productId, revisionId: rev.id },
      });
      if (idem.commitRecord) {
        await idem.commitRecord(tx, {
          statusCode: 201,
          resourceType: 'PRODUCT_REVISION',
          resourceId: rev.id,
        });
      }
      return rev;
    });

    return jsonSuccess(toProductRevisionDto(created), { requestId, status: 201 });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/shops/{shopId}/products/{productId}/revisions');
  }
}
