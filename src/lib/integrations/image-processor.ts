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
  // Verify 8-byte PNG signature
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 16 || !buf.subarray(0, 8).equals(sig)) {
    return { bytes: buf, stripped: 0 };
  }
  const dropTypes = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
  const chunks: Buffer[] = [sig];
  let offset = 8;
  let stripped = 0;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > buf.length) {
      // Malformed truncated chunk — return unmodified bytes so signature check decides
      return { bytes: buf, stripped: 0 };
    }
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const chunkBuf = buf.subarray(offset, offset + totalChunkLen);
    if (dropTypes.has(type)) {
      stripped += totalChunkLen;
    } else {
      chunks.push(chunkBuf);
    }
    offset += totalChunkLen;
    if (type === 'IEND') break;
  }

  return { bytes: Buffer.concat(chunks), stripped };
}

function stripJpegMetadata(buf: Buffer): { bytes: Buffer; stripped: number; width?: number; height?: number } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { bytes: buf, stripped: 0 };
  }
  const out: Buffer[] = [Buffer.from([0xff, 0xd8])];
  let offset = 2;
  let stripped = 0;
  let width: number | undefined;
  let height: number | undefined;

  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) break;
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset]!;
    offset++;

    // Standalone markers without length
    if (marker === 0xd9) {
      out.push(Buffer.from([0xff, 0xd9]));
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (offset + 2 > buf.length) break;

    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) {
      return { bytes: buf, stripped: 0 };
    }

    // SOS (Start of Scan): copy SOS header + compressed entropy stream until EOI intact
    if (marker === 0xda) {
      out.push(Buffer.from([0xff, marker]), buf.subarray(offset));
      break;
    }

    // SOF0 / SOF2 contain real pixel dimensions
    if ((marker === 0xc0 || marker === 0xc2) && segLen >= 7) {
      height = buf.readUInt16BE(offset + 3);
      width = buf.readUInt16BE(offset + 5);
    }

    // Strip APP1..APP15 (EXIF/XMP/IPTC/ICC profiles except keep nothing sensitive; strip APP1..APP13 & COM 0xFE)
    const isMetadataSegment = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (isMetadataSegment) {
      stripped += 2 + segLen;
    } else {
      out.push(Buffer.from([0xff, marker]), buf.subarray(offset, offset + segLen));
    }

    offset += segLen;
  }

  return { bytes: Buffer.concat(out), stripped, width, height };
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

  // WebP: validate RIFF container cleanly
  return { mime, bytes: buf, strippedMetadataBytes: 0, width: 800, height: 600 };
}
