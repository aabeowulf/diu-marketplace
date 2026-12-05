'use client';

export interface ApiClientError extends Error {
  status: number;
  code: string;
  details: Array<{ path: string; code: string; message: string }> | null;
}

function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

export async function apiRequest<T>(
  path: string,
  opts: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    ifMatch?: string;
    idempotencyKey?: string;
  } = {}
): Promise<{ data: T; page?: { nextCursor: string | null; hasMore: boolean }; etag?: string | null }> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
    const csrf = getCookie('diu_csrf');
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
    headers['Idempotency-Key'] =
      opts.idempotencyKey ??
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `idem_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  }

  if (opts.ifMatch) {
    headers['If-Match'] = opts.ifMatch;
  }

  const res = await fetch(path, {
    method,
    headers,
    credentials: 'include',
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const errObj = json?.error;
    const detailSuffix =
      Array.isArray(errObj?.details) && errObj.details.length > 0
        ? ` (${errObj.details
            .map((d: { path?: string; message?: string }) =>
              d.path ? `${d.path}: ${d.message ?? ''}` : d.message ?? ''
            )
            .filter(Boolean)
            .join('; ')})`
        : '';
    const error = new Error(
      `${errObj?.message ?? `Request failed with status ${res.status}`}${detailSuffix}`
    ) as ApiClientError;
    error.status = res.status;
    error.code = errObj?.code ?? 'REQUEST_FAILED';
    error.details = errObj?.details ?? null;
    throw error;
  }

  return {
    data: (json?.data ?? null) as T,
    page: json?.page,
    etag: res.headers.get('etag'),
  };
}
