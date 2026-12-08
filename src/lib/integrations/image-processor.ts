import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import type decodePngFn from '@jsquash/png/decode.js';
import type encodePngFn from '@jsquash/png/encode.js';
import type decodeWebpFn from '@jsquash/webp/decode.js';
import type encodeWebpFn from '@jsquash/webp/encode.js';

interface PngCodecs {
  decode: typeof decodePngFn;
  encode: typeof encodePngFn;
}

interface WebpCodecs {
  decode: typeof decodeWebpFn;
  encode: typeof encodeWebpFn;
}

let pngCodecsPromise: Promise<PngCodecs> | null = null;
let webpCodecsPromise: Promise<WebpCodecs> | null = null;

function resolvePackageWasmAssetPath(packageName: string, relativePath: string): string {
  const fromCwd = path.resolve(process.cwd(), 'node_modules', packageName, relativePath);
  if (fs.existsSync(fromCwd)) {
    return fromCwd;
  }
  throw new Error(`Unable to locate ${packageName} WASM codec asset: ${relativePath}`);
}

async function getPngCodecs(): Promise<PngCodecs> {
  if (!pngCodecsPromise) {
    pngCodecsPromise = (async () => {
      const [decMod, encMod] = await Promise.all([
        import('@jsquash/png/decode.js'),
        import('@jsquash/png/encode.js'),
      ]);
      const wasmBytes = fs.readFileSync(
        resolvePackageWasmAssetPath('@jsquash/png', 'codec/pkg/squoosh_png_bg.wasm')
      );
      const wasmModule = new WebAssembly.Module(wasmBytes);
      await Promise.all([
        (decMod.init as unknown as (mod: WebAssembly.Module) => Promise<unknown>)(wasmModule),
        (encMod.init as unknown as (mod: WebAssembly.Module) => Promise<unknown>)(wasmModule),
      ]);
      return {
        decode: decMod.default,
        encode: encMod.default,
      };
    })().catch((err) => {
      pngCodecsPromise = null;
      throw err;
    });
  }
  return pngCodecsPromise;
}

async function getWebpCodecs(): Promise<WebpCodecs> {
  if (!webpCodecsPromise) {
    webpCodecsPromise = (async () => {
      const [decMod, encMod, featureMod] = await Promise.all([
        import('@jsquash/webp/decode.js'),
        import('@jsquash/webp/encode.js'),
        import('wasm-feature-detect'),
      ]);
      const decWasm = fs.readFileSync(
        resolvePackageWasmAssetPath('@jsquash/webp', 'codec/dec/webp_dec.wasm')
      );
      const useSimd = await featureMod.simd();
      const encWasm = fs.readFileSync(
        resolvePackageWasmAssetPath(
          '@jsquash/webp',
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
export const MAX_IMAGE_INPUT_BYTES = 10 * 1024 * 1024;
export const IMAGE_PROCESSING_TIMEOUT_MS = 10_000;

async function withProcessingTimeout<T>(
  work: Promise<T>,
  label: string,
  timeoutMs = IMAGE_PROCESSING_TIMEOUT_MS
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Image processing timed out during ${label} (${timeoutMs}ms limit).`));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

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

function stripPngMetadata(buf: Buffer): { bytes: Buffer; stripped: number } {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(sig)) {
    throw new Error('Invalid PNG header signature.');
  }
  const dropTypes = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
  const chunks: Buffer[] = [sig];
  let offset = 8;
  let stripped = 0;
  let sawIhdr = false;
  let sawIend = false;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const totalChunkLen = 12 + length;
    if (length > buf.length || offset + totalChunkLen > buf.length) {
      throw new Error('Malformed or truncated PNG chunk.');
    }
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    if (!sawIhdr) {
      if (type !== 'IHDR' || length !== 13) {
        throw new Error('Malformed PNG: first chunk must be a valid 13-byte IHDR.');
      }
      const data = buf.subarray(offset + 8, offset + 8 + 13);
      validateDimensionBounds(data.readUInt32BE(0), data.readUInt32BE(4));
      sawIhdr = true;
    }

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

  if (!sawIhdr || !sawIend) {
    throw new Error('Malformed PNG missing IHDR or IEND terminator.');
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
  if (buf.length === 0) {
    throw new Error('Empty image payload cannot be processed.');
  }
  if (buf.length > MAX_IMAGE_INPUT_BYTES) {
    throw new Error(`Image payload exceeds maximum input size (${MAX_IMAGE_INPUT_BYTES} bytes).`);
  }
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

interface DecodedRgbaImage {
  data: Uint8Array | ImageDataArray;
  width: number;
  height: number;
}

function assertValidDecodedImage(decoded: DecodedRgbaImage | null | undefined, label: string): DecodedRgbaImage {
  if (
    !decoded ||
    decoded.width < 1 ||
    decoded.height < 1 ||
    decoded.data.length !== decoded.width * decoded.height * 4
  ) {
    throw new Error(`Uploaded ${label} image stream could not be decoded safely.`);
  }
  validateDimensionBounds(decoded.width, decoded.height);
  return decoded;
}

async function buildDerivativesFromRgba(
  decoded: DecodedRgbaImage,
  strippedMetadataBytes: number,
  mime: 'image/png' | 'image/jpeg' | 'image/webp',
  encodeDerivative: (pixels: Uint8Array, width: number, height: number, quality: number) => Promise<Buffer>
): Promise<GeneratedDerivativesResult> {
  const cardFit = computeFitDimensions(decoded.width, decoded.height, 1200);
  const thumbFit = computeFitDimensions(decoded.width, decoded.height, 400);
  const cardPixels = resizeRgbaBilinear(
    decoded.data,
    decoded.width,
    decoded.height,
    cardFit.width,
    cardFit.height
  );
  const thumbPixels = resizeRgbaBilinear(
    decoded.data,
    decoded.width,
    decoded.height,
    thumbFit.width,
    thumbFit.height
  );
  const [cardBytes, thumbBytes] = await withProcessingTimeout(
    Promise.all([
      encodeDerivative(cardPixels, cardFit.width, cardFit.height, 84),
      encodeDerivative(thumbPixels, thumbFit.width, thumbFit.height, 78),
    ]),
    `${mime} encode`
  );

  return {
    strippedMetadataBytes,
    sourceWidth: decoded.width,
    sourceHeight: decoded.height,
    card: {
      bytes: cardBytes,
      width: cardFit.width,
      height: cardFit.height,
      mime,
    },
    thumb: {
      bytes: thumbBytes,
      width: thumbFit.width,
      height: thumbFit.height,
      mime,
    },
  };
}

/**
 * Generates clean CARD (max 1200px) and THUMBNAIL (max 400px) sanitized pixel derivatives.
 * Re-encodes PNG (WASM libpng via @jsquash/png), JPEG, and WebP (WASM libwebp via @jsquash/webp)
 * cleanly via bilinear downscaling; enforces bounds, timeouts, and strips EXIF/XMP metadata.
 */
export async function generateSanitizedDerivatives(
  buf: Buffer,
  mime: 'image/png' | 'image/jpeg' | 'image/webp'
): Promise<GeneratedDerivativesResult> {
  const sanitized = processAndStripImageMetadata(buf, mime);

  if (mime === 'image/png') {
    const png = await getPngCodecs();
    const decoded = assertValidDecodedImage(
      await withProcessingTimeout(png.decode(toArrayBufferViewCopy(sanitized.bytes)), 'image/png decode'),
      'PNG'
    );
    return buildDerivativesFromRgba(decoded, sanitized.strippedMetadataBytes, 'image/png', async (pixels, width, height) =>
      Buffer.from(
        await png.encode({
          data: new Uint8ClampedArray(pixels),
          width,
          height,
          colorSpace: 'srgb',
        } as ImageData)
      )
    );
  }

  if (mime === 'image/jpeg') {
    const decoded = assertValidDecodedImage(
      await withProcessingTimeout(
        Promise.resolve().then(() =>
          jpeg.decode(sanitized.bytes, {
            useTArray: true,
            formatAsRGBA: true,
            maxResolutionInMP: 16,
            maxMemoryUsageInMB: 64,
          })
        ),
        'image/jpeg decode'
      ),
      'JPEG'
    );
    return buildDerivativesFromRgba(
      decoded,
      sanitized.strippedMetadataBytes,
      'image/jpeg',
      async (pixels, width, height, quality) =>
        Buffer.from(jpeg.encode({ data: Buffer.from(pixels), width, height }, quality).data)
    );
  }

  const webp = await getWebpCodecs();
  const decodedWebp = assertValidDecodedImage(
    await withProcessingTimeout(webp.decode(toArrayBufferViewCopy(sanitized.bytes)), 'image/webp decode'),
    'WebP'
  );
  return buildDerivativesFromRgba(
    decodedWebp,
    sanitized.strippedMetadataBytes,
    'image/webp',
    async (pixels, width, height, quality) =>
      Buffer.from(
        await webp.encode(
          {
            data: new Uint8ClampedArray(pixels),
            width,
            height,
            colorSpace: 'srgb',
          } as ImageData,
          { quality }
        )
      )
  );
}
