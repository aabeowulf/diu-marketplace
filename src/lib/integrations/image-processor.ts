/**
 * Pure Node binary metadata & EXIF stripper + dimension extractor for PNG, JPEG, and WebP.
 * Strips non-pixel metadata segments (JPEG APP1/EXIF/XMP/IPTC/COM; PNG eXIf/tEXt/zTXt/iTXt/tIME;
 * WebP EXIF/XMP) without relying on native C++ addons blocked by restricted environments.
 */

export interface ProcessedImageResult {
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  bytes: Buffer;
  strippedMetadataBytes: number;
  width?: number;
  height?: number;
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

    // SOS (Start of Scan): copy entropy stream through the first EOI marker (0xFF 0xD9) and drop trailing bytes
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

    if ((marker === 0xc0 || marker === 0xc2) && segLen >= 7) {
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
        // Clear EXIF (bit 3 = 0x08) and XMP (bit 2 = 0x04) metadata flags in VP8X header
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

export function processAndStripImageMetadata(
  buf: Buffer,
  mime: 'image/png' | 'image/jpeg' | 'image/webp'
): ProcessedImageResult {
  if (mime === 'image/png') {
    const { bytes, stripped } = stripPngMetadata(buf);
    const width = bytes.length >= 24 ? bytes.readUInt32BE(16) : undefined;
    const height = bytes.length >= 24 ? bytes.readUInt32BE(20) : undefined;
    return { mime, bytes, strippedMetadataBytes: stripped, width, height };
  }

  if (mime === 'image/jpeg') {
    const { bytes, stripped, width, height } = stripJpegMetadata(buf);
    return { mime, bytes, strippedMetadataBytes: stripped, width, height };
  }

  const { bytes, stripped, width, height } = stripWebpMetadata(buf);
  return { mime, bytes, strippedMetadataBytes: stripped, width, height };
}
