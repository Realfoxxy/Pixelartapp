import { MAX_IMPORT_FILE_BYTES, MAX_SPRITE_SIZE } from '../core/limits';
import { FileError } from './errors';
import { readPngHeader } from './png';

export type ImageFormat = 'png' | 'gif' | 'jpeg' | 'webp';

export interface ImageInfo {
  format: ImageFormat;
  width: number;
  height: number;
}

export const IMAGE_MIME: Record<ImageFormat, string> = {
  png: 'image/png',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

const ascii = (b: Uint8Array, at: number, s: string): boolean => {
  if (at + s.length > b.length) return false;
  for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
  return true;
};

function jpegSize(b: Uint8Array): { width: number; height: number } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) throw new FileError('corrupt', 'JPEG marker expected');
    let m = b[p + 1]!;
    while (m === 0xff && p + 2 < b.length) m = b[++p + 1]!; // fill bytes
    p += 2;
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue; // no length
    if (m === 0xd9 || m === 0xda) break; // EOI / start of scan before any SOF
    if (p + 2 > b.length) break;
    const len = dv.getUint16(p);
    if (len < 2 || p + len > b.length) throw new FileError('corrupt', 'JPEG segment out of range');
    const isSof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (isSof) {
      if (len < 7) throw new FileError('corrupt', 'short SOF');
      return { height: dv.getUint16(p + 3), width: dv.getUint16(p + 5) };
    }
    p += len;
  }
  throw new FileError('corrupt', 'JPEG size not found');
}

function webpSize(b: Uint8Array): { width: number; height: number } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 30) throw new FileError('corrupt', 'WebP too short');
  if (ascii(b, 12, 'VP8X')) {
    const u24 = (o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
    return { width: u24(24) + 1, height: u24(27) + 1 };
  }
  if (ascii(b, 12, 'VP8L')) {
    if (b[20] !== 0x2f) throw new FileError('corrupt', 'bad VP8L signature');
    const v = dv.getUint32(21, true);
    return { width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(b, 12, 'VP8 ')) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) {
      throw new FileError('corrupt', 'bad VP8 start code');
    }
    return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
  }
  throw new FileError('unsupported-format', 'unknown WebP chunk');
}

/**
 * Identifies the format from magic bytes (never the file name) and reads width/height from the
 * header WITHOUT decoding. Rejects files over 20 MB or images over 4096x4096.
 */
export function sniffImage(b: Uint8Array): ImageInfo {
  if (b.length > MAX_IMPORT_FILE_BYTES) throw new FileError('too-large-file', `${b.length} bytes`);
  let info: ImageInfo;
  if (b[0] === 0x89 && ascii(b, 1, 'PNG')) {
    const h = readPngHeader(b);
    info = { format: 'png', width: h.width, height: h.height };
  } else if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) {
    if (b.length < 13) throw new FileError('corrupt', 'GIF too short');
    info = { format: 'gif', width: b[6]! | (b[7]! << 8), height: b[8]! | (b[9]! << 8) };
  } else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    info = { format: 'jpeg', ...jpegSize(b) };
  } else if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) {
    info = { format: 'webp', ...webpSize(b) };
  } else {
    throw new FileError('unsupported-format', 'unknown signature');
  }
  if (info.width < 1 || info.height < 1) throw new FileError('corrupt', 'zero size');
  if (info.width > MAX_SPRITE_SIZE || info.height > MAX_SPRITE_SIZE) {
    throw new FileError('too-large-dimensions', `${info.width}x${info.height}`);
  }
  return info;
}
