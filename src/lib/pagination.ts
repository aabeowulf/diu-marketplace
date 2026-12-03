import { NextRequest } from 'next/server';
import { signCursor, verifyCursor } from './crypto';
import { ApiException } from './errors';

export interface PaginationParams {
  limit: number;
  offset: number;
}

export function parsePaginationParams(
  req: NextRequest,
  scopeKey: string,
  defaultLimit = 20
): PaginationParams {
  const sp = req.nextUrl.searchParams;
  const rawLimit = sp.get('limit');
  let limit = defaultLimit;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit)) {
      throw new ApiException({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Query parameter limit must be an integer between 1 and 100.',
      });
    }
    limit = Number.parseInt(rawLimit, 10);
    if (limit < 1 || limit > 100) {
      throw new ApiException({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Query parameter limit must be between 1 and 100.',
      });
    }
  }

  let offset = 0;
  const cursor = sp.get('cursor');
  if (cursor) {
    const decoded = verifyCursor<{ scope: string; offset: number }>(cursor);
    if (!decoded || decoded.scope !== scopeKey || typeof decoded.offset !== 'number' || decoded.offset < 0) {
      throw new ApiException({
        status: 400,
        code: 'BAD_REQUEST',
        message: 'Invalid or tampered pagination cursor.',
      });
    }
    offset = decoded.offset;
  }

  return { limit, offset };
}

export function buildPageResult<T>(
  itemsPlusOne: T[],
  limit: number,
  offset: number,
  scopeKey: string
): { items: T[]; page: { nextCursor: string | null; hasMore: boolean } } {
  const hasMore = itemsPlusOne.length > limit;
  const items = hasMore ? itemsPlusOne.slice(0, limit) : itemsPlusOne;
  const nextCursor = hasMore
    ? signCursor({ scope: scopeKey, offset: offset + limit })
    : null;
  return { items, page: { nextCursor, hasMore } };
}
