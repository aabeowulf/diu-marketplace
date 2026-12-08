import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import jpeg from 'jpeg-js';
import type decodeWebpFn from '@jsquash/webp/decode.js';
import type encodeWebpFn from '@jsquash/webp/encode.js';

interface WebpCodecs {
  decode: typeof decodeWebpFn;
  encode: typeof encodeWebpFn;
}

let webpCodecsPromise: Promise<WebpCodecs> | null = null;

function resolveWebpWasmAssetPath(relativePath: string): string {
  const fromCwd = path.resolve(process.cwd(), 'node_modules/@jsquash/webp', relativePath);
  if (fs.existsSync(fromCwd)) {
    return fromCwd;
  }
  throw new Error(`Unable to locate @jsquash/webp WASM codec asset: ${relativePath}`);
}

async function getWebpCodecs(): Promise<WebpCodecs> {
  if (!webpCodecsPromise) {
    webpCodecsPromise = (async () => {
      const [decMod, encMod, featureMod] = await Promise.all([
        import('@jsquash/webp/decode.js'),
        import('@jsquash/webp/encode.js'),
        import('wasm-feature-detect'),
      ]);
      const decWasm = fs.readFileSync(resolveWebpWasmAssetPath('codec/dec/webp_dec.wasm'));
      const useSimd = await featureMod.simd();
      const encWasm = fs.readFileSync(
        resolveWebpWasmAssetPath(
          useSimd ? 'codec/enc/webp_enc_simd.wasm' : 'codec/enc/webp_enc.wasm'
        )
      );
      await (decMod.init as unknown as (mod: WebAssembly.Module) => Promise<unknown>)(
        new WebAssembly.Module(decWasm)
      );
      await (encMod.init as unknown as (mod: WebAssembly.Module) => Promise<unknown>)(
        new WebAssembly.Module(encWasm)
      );
      return {
        decode: decMod.default,
        encode: encMod.default,
      };
    })().catch((err) => {
      webpCodecsPromise = null;
      throw err;
    });
  }
  return webpCodecsPromise;
}

function toArrayBufferViewCopy(buf: Buffer): ArrayBuffer {
  const copy = new Uint8Array(buf.byteLength);
  copy.set(buf);
  return copy.buffer;
}

/**
 * Pure Node/JS + WASM metadata & EXIF stripper + dimension validator + bilinear pixel resizer
 * for PNG, JPEG, and WebP without native C++ addons blocked by `--ignore-scripts` / `--omit=optional`.
 */

export const MAX_IMAGE_DIMENSION = 4096;
export const MAX_IMAGE_TOTAL_PIXELS = 16_000_000;

export interface ProcessedImageResult {
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  bytes: Buffer;
  strippedMetadataBytes: number;
  width?: number;
  height?: number;
}

export interface SanitizedDerivativeOutput {
  bytes: Buffer;
  width: number;
  height: number;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
}

export interface GeneratedDerivativesResult {
  strippedMetadataBytes: number;
  sourceWidth: number;
  sourceHeight: number;
  card: SanitizedDerivativeOutput;
  thumb: SanitizedDerivativeOutput;
}

export function validateDimensionBounds(width?: number, height?: number): void {
  if (width === undefined || height === undefined) return;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION ||
    width * height > MAX_IMAGE_TOTAL_PIXELS
  ) {
    throw new Error(
      `Image dimensions (${width}x${height}) exceed safe bounds (max ${MAX_IMAGE_DIMENSION}px, ${MAX_IMAGE_TOTAL_PIXELS} pixels).`
    );
  }
}

export function computeFitDimensions(
  srcW: number,
  srcH: number,
  maxDim: number
): { width: number; height: number } {
  if (srcW <= maxDim && srcH <= maxDim) {
    return { width: srcW, height: srcH };
  }
  const scale = Math.min(maxDim / srcW, maxDim / srcH);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

function resizeRgbaBilinear(
  src: Uint8Array | ImageDataArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8Array {
  if (srcW === dstW && srcH === dstH) {
    return src instanceof Uint8Array ? src : new Uint8Array(src.buffer, src.byteOffset, src.byteLength);
  }
  const dst = new Uint8Array(dstW * dstH * 4);
  const xRatio = srcW > 1 ? (srcW - 1) / Math.max(1, dstW - 1) : 0;
  const yRatio = srcH > 1 ? (srcH - 1) / Math.max(1, dstH - 1) : 0;

  for (let dy = 0; dy < dstH; dy++) {
    const sy = dy * yRatio;
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = sy - y0;

    for (let dx = 0; dx < dstW; dx++) {
      const sx = dx * xRatio;
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = sx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const out = (dy * dstW + dx) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src[i00 + c]! * (1 - fx) + src[i10 + c]! * fx;
        const bot = src[i01 + c]! * (1 - fx) + src[i11 + c]! * fx;
        dst[out + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }
  return dst;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToRgba(buf: Buffer): { width: number; height: number; rgba: Uint8Array } | null {
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let interlace = 0;
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  const idatParts: Buffer[] = [];

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const totalLen = 12 + length;
    if (offset + totalLen > buf.length) return null;
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);

    if (type === 'IHDR' && data.length >= 13) {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
      interlace = data[12]!;
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += totalLen;
  }

  validateDimensionBounds(width, height);
  if (idatParts.length === 0 || bitDepth !== 8 || interlace !== 0) {
    return null;
  }

  const bppByType: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = bppByType[colorType];
  if (!bpp) return null;

  const inflated = zlib.inflateSync(Buffer.concat(idatParts));
  const stride = width * bpp;
  if (inflated.length < height * (stride + 1)) return null;

  const rawPixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = inflated[rowStart]!;
    const outRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const val = inflated[rowStart + 1 + x]!;
      const a = x >= bpp ? rawPixels[outRow + x - bpp]! : 0;
      const b = y > 0 ? rawPixels[prevRow + x]! : 0;
      const c = y > 0 && x >= bpp ? rawPixels[prevRow + x - bpp]! : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
      else if (filter !== 0) return null;
      rawPixels[outRow + x] = recon;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (colorType === 6) {
      rgba[o] = rawPixels[o]!;
      rgba[o + 1] = rawPixels[o + 1]!;
      rgba[o + 2] = rawPixels[o + 2]!;
      rgba[o + 3] = rawPixels[o + 3]!;
    } else if (colorType === 2) {
      const s = i * 3;
      rgba[o] = rawPixels[s]!;
      rgba[o + 1] = rawPixels[s + 1]!;
      rgba[o + 2] = rawPixels[s + 2]!;
      rgba[o + 3] = 255;
    } else if (colorType === 0) {
      const v = rawPixels[i]!;
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = 255;
    } else if (colorType === 4) {
      const s = i * 2;
      const v = rawPixels[s]!;
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = rawPixels[s + 1]!;
    } else if (colorType === 3 && palette) {
      const idx = rawPixels[i]! * 3;
      rgba[o] = palette[idx] ?? 0;
      rgba[o + 1] = palette[idx + 1] ?? 0;
      rgba[o + 2] = palette[idx + 2] ?? 0;
      rgba[o + 3] = trns && rawPixels[i]! < trns.length ? trns[rawPixels[i]!]! : 255;
    }
  }

  return { width, height, rgba };
}

function encodeCleanPngRgba(rgba: Uint8Array, width: number, height: number): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowOff + 1);
  }
  const compressed = zlib.deflateSync(raw);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function stripPngMetadata(buf: Buffer): { bytes: Buffer; stripped: number } {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(sig)) {
    throw new Error('Invalid PNG header signature.');
  }
  const dropTypes = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
  const chunks: Buffer[] = [sig];
  let offset = 8;
  let stripped = 0;
  let sawIend = false;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const totalChunkLen = 12 + length;
    if (length > buf.length || offset + totalChunkLen > buf.length) {
      throw new Error('Malformed or truncated PNG chunk.');
    }
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const chunkBuf = buf.subarray(offset, offset + totalChunkLen);
    if (dropTypes.has(type)) {
      stripped += totalChunkLen;
    } else {
      chunks.push(chunkBuf);
    }
    offset += totalChunkLen;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }

  if (!sawIend) {
    throw new Error('Malformed PNG missing IEND terminator.');
  }
  if (offset < buf.length) {
    stripped += buf.length - offset;
  }

  return { bytes: Buffer.concat(chunks), stripped };
}

function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function stripJpegMetadata(buf: Buffer): { bytes: Buffer; stripped: number; width?: number; height?: number } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new Error('Invalid JPEG header signature.');
  }
  const out: Buffer[] = [Buffer.from([0xff, 0xd8])];
  let offset = 2;
  let stripped = 0;
  let width: number | undefined;
  let height: number | undefined;
  let sawSosOrEoi = false;

  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) {
      throw new Error('Malformed JPEG marker alignment.');
    }
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) {
      throw new Error('Truncated JPEG marker.');
    }
    const marker = buf[offset]!;
    offset++;

    if (marker === 0xd9) {
      out.push(Buffer.from([0xff, 0xd9]));
      if (offset < buf.length) stripped += buf.length - offset;
      sawSosOrEoi = true;
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (offset + 2 > buf.length) {
      throw new Error('Truncated JPEG segment length.');
    }

    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) {
      throw new Error('Malformed or truncated JPEG segment.');
    }

    if (marker === 0xda) {
      const scanHeaderEnd = offset + segLen;
      let eoiPos = -1;
      for (let i = scanHeaderEnd; i < buf.length - 1; i++) {
        if (buf[i] === 0xff && buf[i + 1] === 0xd9) {
          eoiPos = i + 2;
          break;
        }
      }
      if (eoiPos === -1) {
        throw new Error('Malformed JPEG missing EOI terminator after SOS.');
      }
      out.push(Buffer.from([0xff, marker]), buf.subarray(offset, eoiPos));
      if (eoiPos < buf.length) {
        stripped += buf.length - eoiPos;
      }
      sawSosOrEoi = true;
      break;
    }

    if (isJpegSofMarker(marker) && segLen >= 7) {
      height = buf.readUInt16BE(offset + 3);
      width = buf.readUInt16BE(offset + 5);
    }

    const isMetadataSegment = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (isMetadataSegment) {
      stripped += 2 + segLen;
    } else {
      out.push(Buffer.from([0xff, marker]), buf.subarray(offset, offset + segLen));
    }

    offset += segLen;
  }

  if (!sawSosOrEoi) {
    throw new Error('Malformed JPEG missing image scan or EOI.');
  }

  return { bytes: Buffer.concat(out), stripped, width, height };
}

function stripWebpMetadata(buf: Buffer): { bytes: Buffer; stripped: number; width?: number; height?: number } {
  if (
    buf.length < 12 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    throw new Error('Invalid WebP RIFF header.');
  }

  const dropChunks = new Set(['EXIF', 'XMP ']);
  const keptChunks: Buffer[] = [];
  let offset = 12;
  let stripped = 0;
  let width: number | undefined;
  let height: number | undefined;

  while (offset + 8 <= buf.length) {
    const fourCc = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    const paddedLen = 8 + chunkSize + (chunkSize & 1);
    if (offset + 8 + chunkSize > buf.length) {
      throw new Error('Malformed or truncated WebP chunk.');
    }
    const sliceEnd = Math.min(buf.length, offset + paddedLen);
    const rawChunk = Buffer.from(buf.subarray(offset, sliceEnd));

    if (dropChunks.has(fourCc)) {
      stripped += rawChunk.length;
    } else {
      if (fourCc === 'VP8X' && chunkSize >= 10) {
        rawChunk[8] = rawChunk[8]! & ~(0x08 | 0x04);
        width = 1 + (rawChunk[12]! | (rawChunk[13]! << 8) | (rawChunk[14]! << 16));
        height = 1 + (rawChunk[15]! | (rawChunk[16]! << 8) | (rawChunk[17]! << 16));
      } else if (
        fourCc === 'VP8 ' &&
        chunkSize >= 10 &&
        rawChunk[11] === 0x9d &&
        rawChunk[12] === 0x01 &&
        rawChunk[13] === 0x2a
      ) {
        width = rawChunk.readUInt16LE(14) & 0x3fff;
        height = rawChunk.readUInt16LE(16) & 0x3fff;
      } else if (fourCc === 'VP8L' && chunkSize >= 5 && rawChunk[8] === 0x2f) {
        const b1 = rawChunk[9]!;
        const b2 = rawChunk[10]!;
        const b3 = rawChunk[11]!;
        const b4 = rawChunk[12]!;
        width = 1 + (b1 | ((b2 & 0x3f) << 8));
        height = 1 + (((b2 & 0xc0) >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10));
      }
      keptChunks.push(rawChunk);
    }

    offset += paddedLen;
  }

  if (keptChunks.length === 0) {
    throw new Error('WebP file contains no image payload chunks.');
  }

  const body = Buffer.concat(keptChunks);
  const riffHeader = Buffer.alloc(12);
  riffHeader.write('RIFF', 0, 4, 'ascii');
  riffHeader.writeUInt32LE(4 + body.length, 4);
  riffHeader.write('WEBP', 8, 4, 'ascii');

  return { bytes: Buffer.concat([riffHeader, body]), stripped, width, height };
}

export function extractImageDimensions(
  buf: Buffer,
  mime: 'image/png' | 'image/jpeg' | 'image/webp'
): { width?: number; height?: number } {
  try {
    if (mime === 'image/png' && buf.length >= 24) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime === 'image/jpeg') {
      const parsed = stripJpegMetadata(buf);
      return { width: parsed.width, height: parsed.height };
    }
    if (mime === 'image/webp') {
      const parsed = stripWebpMetadata(buf);
      return { width: parsed.width, height: parsed.height };
    }
  } catch {
    return {};
  }
  return {};
}

export function processAndStripImageMetadata(
  buf: Buffer,
  mime: 'image/png' | 'image/jpeg' | 'image/webp'
): ProcessedImageResult {
  if (mime === 'image/png') {
    const { bytes, stripped } = stripPngMetadata(buf);
    const width = bytes.length >= 24 ? bytes.readUInt32BE(16) : undefined;
    const height = bytes.length >= 24 ? bytes.readUInt32BE(20) : undefined;
    validateDimensionBounds(width, height);
    return { mime, bytes, strippedMetadataBytes: stripped, width, height };
  }

  if (mime === 'image/jpeg') {
    const { bytes, stripped, width, height } = stripJpegMetadata(buf);
    validateDimensionBounds(width, height);
    return { mime, bytes, strippedMetadataBytes: stripped, width, height };
  }

  const { bytes, stripped, width, height } = stripWebpMetadata(buf);
  validateDimensionBounds(width, height);
  return { mime, bytes, strippedMetadataBytes: stripped, width, height };
}

/**
 * Generates clean CARD (max 1200px) and THUMBNAIL (max 400px) sanitized pixel derivatives.
 * Re-encodes PNG, JPEG, and WebP pixels cleanly via bilinear downscaling; enforces bounds and
 * strips EXIF/XMP metadata across all supported formats.
 */
export async function generateSanitizedDerivatives(
  buf: Buffer,
  mime: 'image/png' | 'image/jpeg' | 'image/webp'
): Promise<GeneratedDerivativesResult> {
  const sanitized = processAndStripImageMetadata(buf, mime);
  const srcW = sanitized.width ?? 800;
  const srcH = sanitized.height ?? 600;
  validateDimensionBounds(srcW, srcH);

  const cardTarget = computeFitDimensions(srcW, srcH, 1200);
  const thumbTarget = computeFitDimensions(srcW, srcH, 400);

  if (mime === 'image/png') {
    const decoded = decodePngToRgba(sanitized.bytes);
    if (!decoded) {
      throw new Error('Uploaded PNG image stream could not be decoded safely.');
    }
    const cardPixels = resizeRgbaBilinear(
      decoded.rgba,
      decoded.width,
      decoded.height,
      cardTarget.width,
      cardTarget.height
    );
    const thumbPixels = resizeRgbaBilinear(
      decoded.rgba,
      decoded.width,
      decoded.height,
      thumbTarget.width,
      thumbTarget.height
    );
    return {
      strippedMetadataBytes: sanitized.strippedMetadataBytes,
      sourceWidth: decoded.width,
      sourceHeight: decoded.height,
      card: {
        bytes: encodeCleanPngRgba(cardPixels, cardTarget.width, cardTarget.height),
        width: cardTarget.width,
        height: cardTarget.height,
        mime: 'image/png',
      },
      thumb: {
        bytes: encodeCleanPngRgba(thumbPixels, thumbTarget.width, thumbTarget.height),
        width: thumbTarget.width,
        height: thumbTarget.height,
        mime: 'image/png',
      },
    };
  }

  if (mime === 'image/jpeg') {
    const decoded = jpeg.decode(sanitized.bytes, {
      useTArray: true,
      formatAsRGBA: true,
      maxResolutionInMP: 16,
      maxMemoryUsageInMB: 64,
    });
    validateDimensionBounds(decoded.width, decoded.height);
    const cFit = computeFitDimensions(decoded.width, decoded.height, 1200);
    const tFit = computeFitDimensions(decoded.width, decoded.height, 400);
    const cardPixels = resizeRgbaBilinear(
      decoded.data,
      decoded.width,
      decoded.height,
      cFit.width,
      cFit.height
    );
    const thumbPixels = resizeRgbaBilinear(
      decoded.data,
      decoded.width,
      decoded.height,
      tFit.width,
      tFit.height
    );
    const cardEnc = jpeg.encode(
      { data: Buffer.from(cardPixels), width: cFit.width, height: cFit.height },
      84
    );
    const thumbEnc = jpeg.encode(
      { data: Buffer.from(thumbPixels), width: tFit.width, height: tFit.height },
      78
    );
    return {
      strippedMetadataBytes: sanitized.strippedMetadataBytes,
      sourceWidth: decoded.width,
      sourceHeight: decoded.height,
      card: {
        bytes: Buffer.from(cardEnc.data),
        width: cFit.width,
        height: cFit.height,
        mime: 'image/jpeg',
      },
      thumb: {
        bytes: Buffer.from(thumbEnc.data),
        width: tFit.width,
        height: tFit.height,
        mime: 'image/jpeg',
      },
    };
  }

  // WebP: decode via WASM libwebp, validate decoded pixel bounds, bilinear resize & cleanly re-encode
  const webp = await getWebpCodecs();
  const decodedWebp = await webp.decode(toArrayBufferViewCopy(sanitized.bytes));
  if (
    !decodedWebp ||
    decodedWebp.width < 1 ||
    decodedWebp.height < 1 ||
    decodedWebp.data.length !== decodedWebp.width * decodedWebp.height * 4
  ) {
    throw new Error('Uploaded WebP image stream could not be decoded safely.');
  }
  validateDimensionBounds(decodedWebp.width, decodedWebp.height);

  const wCardFit = computeFitDimensions(decodedWebp.width, decodedWebp.height, 1200);
  const wThumbFit = computeFitDimensions(decodedWebp.width, decodedWebp.height, 400);
  const wCardPixels = resizeRgbaBilinear(
    decodedWebp.data,
    decodedWebp.width,
    decodedWebp.height,
    wCardFit.width,
    wCardFit.height
  );
  const wThumbPixels = resizeRgbaBilinear(
    decodedWebp.data,
    decodedWebp.width,
    decodedWebp.height,
    wThumbFit.width,
    wThumbFit.height
  );
  const cardWebpBuf = Buffer.from(
    await webp.encode(
      {
        data: new Uint8ClampedArray(wCardPixels),
        width: wCardFit.width,
        height: wCardFit.height,
        colorSpace: 'srgb',
      } as ImageData,
      { quality: 84 }
    )
  );
  const thumbWebpBuf = Buffer.from(
    await webp.encode(
      {
        data: new Uint8ClampedArray(wThumbPixels),
        width: wThumbFit.width,
        height: wThumbFit.height,
        colorSpace: 'srgb',
      } as ImageData,
      { quality: 78 }
    )
  );

  return {
    strippedMetadataBytes: sanitized.strippedMetadataBytes,
    sourceWidth: decodedWebp.width,
    sourceHeight: decodedWebp.height,
    card: {
      bytes: cardWebpBuf,
      width: wCardFit.width,
      height: wCardFit.height,
      mime: 'image/webp',
    },
    thumb: {
      bytes: thumbWebpBuf,
      width: wThumbFit.width,
      height: wThumbFit.height,
      mime: 'image/webp',
    },
  };
}
