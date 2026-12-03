import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from '../env';
import { ApiException } from '../errors';

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function resolveLocalSafePath(relativeKey: string): string {
  const root = path.resolve(process.cwd(), getConfig().mediaStorageRoot);
  fs.mkdirSync(root, { recursive: true });
  const resolved = path.resolve(root, relativeKey);
  if (!resolved.startsWith(root + path.sep)) {
    throw new ApiException({
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Invalid storage path reference.',
    });
  }
  return resolved;
}

/**
 * Pure AWS Signature Version 4 request signer for S3 / MinIO / Cloudflare R2 path-style endpoints.
 */
async function signedS3Request(opts: {
  method: 'GET' | 'PUT' | 'DELETE' | 'HEAD';
  bucket: string;
  key?: string;
  body?: Buffer;
  contentType?: string;
}): Promise<Response> {
  const cfg = getConfig();
  if (!cfg.s3Endpoint || !cfg.s3AccessKeyId || !cfg.s3SecretAccessKey) {
    throw new ApiException({
      status: 503,
      code: 'MEDIA_SCANNER_UNAVAILABLE',
      message: 'S3 storage backend is enabled but S3 credentials/endpoint are incomplete.',
    });
  }

  const base = new URL(cfg.s3Endpoint);
  const objectPath = opts.key
    ? `/${opts.bucket}/${opts.key.split('/').map(encodeURIComponent).join('/')}`
    : `/${opts.bucket}`;
  const targetUrl = new URL(objectPath, base);

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(opts.body ?? Buffer.alloc(0));

  const headers: Record<string, string> = {
    host: targetUrl.host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
  };
  if (opts.contentType) {
    headers['content-type'] = opts.contentType;
  }

  const sortedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    opts.method,
    targetUrl.pathname,
    targetUrl.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${cfg.s3Region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.s3SecretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, cfg.s3Region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  const authHeader = `AWS4-HMAC-SHA256 Credential=${cfg.s3AccessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(targetUrl.toString(), {
    method: opts.method,
    headers: {
      ...headers,
      Authorization: authHeader,
    },
    body: opts.body ? new Uint8Array(opts.body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
}

export async function ensureS3PrivateBuckets(): Promise<void> {
  const cfg = getConfig();
  if (cfg.mediaStorageBackend !== 's3') return;
  for (const bucket of [cfg.s3BucketQuarantine, cfg.s3BucketApproved]) {
    const head = await signedS3Request({ method: 'HEAD', bucket });
    if (head.status === 404) {
      const create = await signedS3Request({ method: 'PUT', bucket });
      if (!create.ok && create.status !== 409) {
        throw new Error(`Failed creating private S3 bucket ${bucket}: HTTP ${create.status}`);
      }
    }
  }
}

export async function putPrivateObject(
  zone: 'quarantine' | 'approved',
  relativeKey: string,
  bytes: Buffer,
  contentType: string
): Promise<void> {
  const cfg = getConfig();
  if (cfg.mediaStorageBackend === 's3') {
    const bucket = zone === 'quarantine' ? cfg.s3BucketQuarantine : cfg.s3BucketApproved;
    const res = await signedS3Request({
      method: 'PUT',
      bucket,
      key: relativeKey,
      body: bytes,
      contentType,
    });
    if (!res.ok) {
      throw new Error(`S3 PUT failed (${res.status}) for ${bucket}/${relativeKey}`);
    }
    return;
  }

  const dest = resolveLocalSafePath(relativeKey);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, bytes);
}

export async function getPrivateObject(
  zone: 'quarantine' | 'approved',
  relativeKey: string
): Promise<Buffer | null> {
  const cfg = getConfig();
  if (cfg.mediaStorageBackend === 's3') {
    const bucket = zone === 'quarantine' ? cfg.s3BucketQuarantine : cfg.s3BucketApproved;
    const res = await signedS3Request({ method: 'GET', bucket, key: relativeKey });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`S3 GET failed (${res.status}) for ${bucket}/${relativeKey}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  const filePath = resolveLocalSafePath(relativeKey);
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath);
}

export async function deletePrivateObject(
  zone: 'quarantine' | 'approved',
  relativeKey: string
): Promise<void> {
  const cfg = getConfig();
  if (cfg.mediaStorageBackend === 's3') {
    const bucket = zone === 'quarantine' ? cfg.s3BucketQuarantine : cfg.s3BucketApproved;
    await signedS3Request({ method: 'DELETE', bucket, key: relativeKey }).catch(() => undefined);
    return;
  }

  const filePath = resolveLocalSafePath(relativeKey);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}
