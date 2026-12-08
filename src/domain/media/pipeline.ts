import crypto from 'node:crypto';
import { getDb } from '../../lib/db';
import { getConfig } from '../../lib/env';
import { sha256Hex } from '../../lib/crypto';
import { ApiException } from '../../lib/errors';
import { enqueueOutboxEvent } from '../outbox/worker';
import { appendAuditEvent } from '../../lib/auth/session';
import { getPrivateObject, putPrivateObject } from '../../lib/integrations/storage';
import { scanBufferWithClamAv } from '../../lib/integrations/clamav';
import {
  extractImageDimensions,
  generateSanitizedDerivatives,
} from '../../lib/integrations/image-processor';

/**
 * WF-04 — Fail-Closed Media Safety Pipeline
 * Quarantined -> Validating -> Scanning -> Processing -> Ready (or Rejected / Failed)
 * Never exposes quarantine originals publicly.
 */

export interface SignedUploadTokenPayload {
  mediaId: string;
  shopId: string;
  accountId: string;
  exp: number;
}

export function signUploadToken(payload: SignedUploadTokenPayload): string {
  const secret = getConfig().sessionSecret;
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyUploadToken(token: string): SignedUploadTokenPayload | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const secret = getConfig().sessionSecret;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as SignedUploadTokenPayload;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function detectImageSignature(buf: Buffer): {
  mime: 'image/jpeg' | 'image/png' | 'image/webp' | null;
  width?: number;
  height?: number;
} {
  if (buf.length < 12) return { mime: null };

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    const width = buf.length >= 24 ? buf.readUInt32BE(16) : undefined;
    const height = buf.length >= 24 ? buf.readUInt32BE(20) : undefined;
    return { mime: 'image/png', width, height };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    const dims = extractImageDimensions(buf, 'image/jpeg');
    return { mime: 'image/jpeg', width: dims.width, height: dims.height };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const dims = extractImageDimensions(buf, 'image/webp');
    return { mime: 'image/webp', width: dims.width, height: dims.height };
  }

  return { mime: null };
}

function containsMaliciousPayloadSignature(buf: Buffer): boolean {
  if (buf[0] === 0x4d && buf[1] === 0x5a) {
    // MZ executable header
    return true;
  }
  const text = buf.toString('latin1');
  // Reject EICAR standard test virus string and embedded HTML/SVG/PHP polyglots anywhere in payload
  if (text.includes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')) {
    return true;
  }
  if (/<script|<svg|<\?(?:php|=)/i.test(text)) {
    return true;
  }
  return false;
}

export async function runMediaSafetyPipeline(opts: {
  mediaId: string;
  actorAccountId: string;
  expectedChecksum?: string;
}) {
  const db = getDb();
  const cfg = getConfig();

  const asset = await db.mediaAsset.findUnique({
    where: { id: opts.mediaId },
    include: { derivatives: true },
  });
  if (!asset) {
    throw new ApiException({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Media asset not found.',
    });
  }

  if (asset.assetStatus === 'READY') {
    return asset;
  }
  if (asset.assetStatus === 'DELETED' || asset.assetStatus === 'REJECTED') {
    throw new ApiException({
      status: 409,
      code: 'CONFLICT',
      message: 'Media asset is no longer eligible for processing.',
    });
  }

  const claimed = await db.mediaAsset.updateMany({
    where: {
      id: asset.id,
      assetStatus: { in: ['QUARANTINED', 'UPLOADED', 'SCANNING'] },
    },
    data: { assetStatus: 'PROCESSING' },
  });
  if (claimed.count === 0) {
    const latest = await db.mediaAsset.findUnique({
      where: { id: opts.mediaId },
      include: { derivatives: true },
    });
    if (latest?.assetStatus === 'READY') {
      return latest;
    }
    throw new ApiException({
      status: 409,
      code: 'CONFLICT',
      message: 'Media asset is currently being processed.',
    });
  }

  const fileBytes = await getPrivateObject('quarantine', asset.bucketKey);
  if (!fileBytes) {
    await db.mediaAsset.update({
      where: { id: asset.id },
      data: { assetStatus: 'QUARANTINED' },
    });
    throw new ApiException({
      status: 409,
      code: 'CONFLICT',
      message: 'Media bytes have not been uploaded to private quarantine yet.',
    });
  }
  const actualHash = sha256Hex(fileBytes);
  if (opts.expectedChecksum && opts.expectedChecksum.toLowerCase() !== actualHash) {
    await db.mediaAsset.update({
      where: { id: asset.id },
      data: { assetStatus: 'REJECTED', scanResult: 'ERROR' },
    });
    throw new ApiException({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'Uploaded checksum does not match file bytes.',
    });
  }

  // Stage 1: Format / Magic byte validation + declared MIME match
  const detected = detectImageSignature(fileBytes);
  if (!detected.mime || (asset.declaredMimeType && detected.mime !== asset.declaredMimeType)) {
    await db.$transaction(async (tx) => {
      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: {
          assetStatus: 'REJECTED',
          scanResult: 'ERROR',
          detectedMimeType: detected.mime,
          fileSizeBytes: BigInt(fileBytes.length),
          sha256Checksum: actualHash,
        },
      });
      await tx.mediaProcessingJob.create({
        data: {
          mediaAssetId: asset.id,
          pipelineStage: 'VALIDATE',
          processingStatus: 'REJECTED',
          failureCode: !detected.mime ? 'INVALID_MAGIC_SIGNATURE' : 'MIME_MISMATCH',
          startedAt: new Date(),
          completedAt: new Date(),
        },
      });
    });
    throw new ApiException({
      status: 422,
      code: 'MEDIA_REJECTED',
      message: !detected.mime
        ? 'Uploaded file failed magic-byte image validation.'
        : 'Uploaded file signature does not match declared Content-Type.',
    });
  }

  // Stage 2: Mandatory Malware Scanner (fail-closed if scanner disabled/unavailable or ClamAV unreachable)
  if (cfg.mediaScannerMode === 'unavailable') {
    await db.mediaAsset.update({
      where: { id: asset.id },
      data: { assetStatus: 'SCANNING', scanResult: 'PENDING' },
    });
    throw new ApiException({
      status: 503,
      code: 'MEDIA_SCANNER_UNAVAILABLE',
      message: 'Malware scanner unavailable; media stays private in quarantine.',
      retryable: true,
    });
  }

  if (cfg.mediaScannerMode === 'clamav') {
    let clamRes: { clean: boolean; signature?: string };
    try {
      clamRes = await scanBufferWithClamAv(fileBytes);
    } catch {
      await db.mediaAsset.update({
        where: { id: asset.id },
        data: { assetStatus: 'SCANNING', scanResult: 'PENDING' },
      });
      throw new ApiException({
        status: 503,
        code: 'MEDIA_SCANNER_UNAVAILABLE',
        message: 'ClamAV malware daemon unavailable; media stays private in quarantine.',
        retryable: true,
      });
    }
    if (!clamRes.clean) {
      await db.$transaction(async (tx) => {
        await tx.mediaAsset.update({
          where: { id: asset.id },
          data: {
            assetStatus: 'REJECTED',
            scanResult: 'MALICIOUS',
            detectedMimeType: detected.mime,
            fileSizeBytes: BigInt(fileBytes.length),
            sha256Checksum: actualHash,
          },
        });
        await tx.mediaProcessingJob.create({
          data: {
            mediaAssetId: asset.id,
            pipelineStage: 'MALWARE_SCAN',
            processingStatus: 'REJECTED',
            scannerName: 'clamav',
            scannerSignatureVersion: clamRes.signature ?? 'clamd',
            failureCode: 'MALWARE_DETECTED',
            startedAt: new Date(),
            completedAt: new Date(),
          },
        });
        await appendAuditEvent(tx, {
          actorType: 'SYSTEM',
          actionKey: 'MEDIA_MALWARE_REJECTED',
          targetType: 'MEDIA_ASSET',
          targetId: asset.id,
          outcome: 'DENIED',
        });
      });
      throw new ApiException({
        status: 422,
        code: 'MEDIA_REJECTED',
        message: 'Media asset rejected by ClamAV malware scanner.',
      });
    }
  }

  if (containsMaliciousPayloadSignature(fileBytes)) {
    await db.$transaction(async (tx) => {
      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: {
          assetStatus: 'REJECTED',
          scanResult: 'MALICIOUS',
          detectedMimeType: detected.mime,
          fileSizeBytes: BigInt(fileBytes.length),
          sha256Checksum: actualHash,
        },
      });
      await tx.mediaProcessingJob.create({
        data: {
          mediaAssetId: asset.id,
          pipelineStage: 'MALWARE_SCAN',
          processingStatus: 'REJECTED',
          scannerName: cfg.mediaScannerMode,
          scannerSignatureVersion: '2026.12.01',
          failureCode: 'MALWARE_DETECTED',
          startedAt: new Date(),
          completedAt: new Date(),
        },
      });
      await appendAuditEvent(tx, {
        actorType: 'SYSTEM',
        actionKey: 'MEDIA_MALWARE_REJECTED',
        targetType: 'MEDIA_ASSET',
        targetId: asset.id,
        outcome: 'DENIED',
      });
    });
    throw new ApiException({
      status: 422,
      code: 'MEDIA_REJECTED',
      message: 'Media asset rejected by safety scanner.',
    });
  }

  // Stage 3: Strip EXIF/ancillary metadata, validate bounds, resize & re-encode CARD + THUMBNAIL derivatives
  let derivatives;
  try {
    derivatives = await generateSanitizedDerivatives(fileBytes, detected.mime);
  } catch {
    await db.$transaction(async (tx) => {
      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: {
          assetStatus: 'REJECTED',
          scanResult: 'ERROR',
          detectedMimeType: detected.mime,
          fileSizeBytes: BigInt(fileBytes.length),
          sha256Checksum: actualHash,
        },
      });
      await tx.mediaProcessingJob.create({
        data: {
          mediaAssetId: asset.id,
          pipelineStage: 'REENCODE',
          processingStatus: 'REJECTED',
          failureCode: 'CORRUPTED_IMAGE_CONTAINER',
          startedAt: new Date(),
          completedAt: new Date(),
        },
      });
    });
    throw new ApiException({
      status: 422,
      code: 'MEDIA_REJECTED',
      message: 'Uploaded image container failed sanitization or exceeded safe dimension limits.',
    });
  }
  const ext = detected.mime === 'image/png' ? 'png' : detected.mime === 'image/webp' ? 'webp' : 'jpg';
  const shopDir = asset.shopId ?? 'general';
  const cardKey = `approved/${shopDir}/${asset.id}_card.${ext}`;
  const thumbKey = `approved/${shopDir}/${asset.id}_thumb.${ext}`;
  await putPrivateObject('approved', cardKey, derivatives.card.bytes, derivatives.card.mime);
  await putPrivateObject('approved', thumbKey, derivatives.thumb.bytes, derivatives.thumb.mime);
  const finalWidth = derivatives.card.width;
  const finalHeight = derivatives.card.height;

  const updated = await db.$transaction(async (tx) => {
    await tx.mediaProcessingJob.create({
      data: {
        mediaAssetId: asset.id,
        pipelineStage: 'MALWARE_SCAN',
        processingStatus: 'SUCCEEDED',
        scannerName: cfg.mediaScannerMode,
        scannerSignatureVersion: '2026.12.01',
        startedAt: new Date(),
        completedAt: new Date(),
      },
    });
    await tx.mediaDerivative.createMany({
      data: [
        {
          mediaAssetId: asset.id,
          derivativeKind: 'CARD',
          storageObjectKey: cardKey,
          mimeType: derivatives.card.mime,
          fileSizeBytes: BigInt(derivatives.card.bytes.length),
          widthPx: derivatives.card.width,
          heightPx: derivatives.card.height,
        },
        {
          mediaAssetId: asset.id,
          derivativeKind: 'THUMBNAIL',
          storageObjectKey: thumbKey,
          mimeType: derivatives.thumb.mime,
          fileSizeBytes: BigInt(derivatives.thumb.bytes.length),
          widthPx: derivatives.thumb.width,
          heightPx: derivatives.thumb.height,
        },
      ],
    });
    await tx.mediaAccessEvent.create({
      data: {
        mediaAssetId: asset.id,
        actorAccountId: opts.actorAccountId,
        accessPurpose: 'SAFETY_PIPELINE_APPROVAL',
        accessAction: 'SCAN',
      },
    });
    const finalAsset = await tx.mediaAsset.update({
      where: { id: asset.id },
      data: {
        detectedMimeType: detected.mime,
        fileSizeBytes: BigInt(derivatives.card.bytes.length),
        sha256Checksum: actualHash,
        widthPx: finalWidth,
        heightPx: finalHeight,
        assetStatus: 'READY',
        scanResult: 'CLEAN',
        approvedAt: new Date(),
      },
      include: { derivatives: true },
    });
    await enqueueOutboxEvent(tx, {
      aggregateType: 'MEDIA_ASSET',
      aggregateId: asset.id,
      eventType: 'MediaAssetApproved',
      payloadMinimal: { mediaAssetId: asset.id, shopId: asset.shopId },
    });
    return finalAsset;
  });

  return updated;
}
