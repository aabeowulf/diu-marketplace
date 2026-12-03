import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ApiException, serializeApiError } from './errors';
import { logEvent } from './logger';

export interface PageMeta {
  nextCursor: string | null;
  hasMore: boolean;
}

export function resolveRequestId(req?: NextRequest): string {
  const clientId = req?.headers.get('x-request-id');
  if (clientId && /^[a-zA-Z0-9_-]{8,64}$/.test(clientId)) {
    return clientId;
  }
  return `req_${crypto.randomUUID()}`;
}

export function jsonSuccess<T>(
  data: T,
  opts: {
    requestId: string;
    status?: number;
    page?: PageMeta;
    etag?: string;
    location?: string;
    cacheControl?: string;
  }
): NextResponse {
  const payload: Record<string, unknown> = {
    data,
    meta: { requestId: opts.requestId },
  };
  if (opts.page) {
    payload.page = opts.page;
  }
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'X-Request-ID': opts.requestId,
    'Cache-Control': opts.cacheControl ?? 'private, no-store',
  });
  if (opts.etag) headers.set('ETag', opts.etag);
  if (opts.location) headers.set('Location', opts.location);

  return new NextResponse(JSON.stringify(payload), {
    status: opts.status ?? 200,
    headers,
  });
}

export function jsonError(err: unknown, requestId: string, routePath?: string): NextResponse {
  if (!(err instanceof ApiException)) {
    logEvent('error', 'Unhandled API exception', {
      requestId,
      routePath,
      errorName: err instanceof Error ? err.name : 'UnknownError',
      errorMessage: err instanceof Error ? err.message : String(err),
    });
  }
  const serialized = serializeApiError(err, requestId);
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'X-Request-ID': requestId,
    'Cache-Control': 'private, no-store',
  });
  if (serialized.retryAfterSeconds) {
    headers.set('Retry-After', String(serialized.retryAfterSeconds));
  }
  return new NextResponse(JSON.stringify(serialized.body), {
    status: serialized.status,
    headers,
  });
}

const MAX_JSON_BODY_BYTES = 131_072;

export async function parseStrictJson(req: NextRequest): Promise<unknown> {
  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    throw new ApiException({
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Unable to read request body.',
    });
  }
  if (Buffer.byteLength(rawText, 'utf8') > MAX_JSON_BODY_BYTES) {
    throw new ApiException({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'JSON request body exceeds maximum allowed size (128 KB).',
    });
  }
  try {
    return JSON.parse(rawText);
  } catch {
    throw new ApiException({
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Request body must be valid JSON.',
    });
  }
}
