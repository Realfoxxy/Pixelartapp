import type { PixelImage } from '../core/image';
import { MAX_SPRITE_SIZE } from '../core/limits';
import { crc32 } from './crc32';
import { FileError } from './errors';
import { zlibCompress, zlibInflateCapped } from './zlib';

/**
 * PNG codec written from the PNG specification (W3C, 3rd edition). Pixels are straight-alpha RGBA8
 * (memory order R,G,B,A, see core/color.ts), so values round-trip exactly: no canvas, no
 * premultiplication, no color-space conversion (gAMA/iCCP/sRGB/cHRM chunks are ignored).
 */

export const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// ---------------------------------------------------------------------------------------------
// Encoder
// ---------------------------------------------------------------------------------------------

/** Supplies RGBA8 rows (width * 4 bytes). The returned view may be reused by the next call. */
export interface PngRowSource {
  readonly width: number;
  readonly height: number;
  row(y: number): Uint8Array;
}

const BATCH_BYTES = 1 << 16;
const IDAT_MAX = 1 << 20;

function writeChunk(out: Uint8Array, off: number, type: string, data: Uint8Array): number {
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(off, data.length);
  for (let i = 0; i < 4; i++) out[off + 4 + i] = type.charCodeAt(i);
  out.set(data, off + 8);
  const crc = crc32(out.subarray(off + 4, off + 8 + data.length));
  dv.setUint32(off + 8 + data.length, crc);
  return off + 12 + data.length;
}

const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** Sum of |signed byte| of a filtered row: the usual "minimum sum of absolute differences" pick. */
function score(buf: Uint8Array): number {
  let s = 0;
  for (let i = 1; i < buf.length; i++) {
    const v = buf[i]!;
    s += v < 128 ? v : 256 - v;
  }
  return s;
}

/**
 * Encodes 8-bit RGBA (colour type 6), non-interlaced, adaptive per-row filters. Rows are pulled
 * one at a time, so a huge scaled export never exists as one big bitmap.
 */
export async function encodePng(src: PngRowSource): Promise<Uint8Array> {
  const { width, height } = src;
  if (!(width >= 1 && height >= 1 && width <= 0x7fffffff && height <= 0x7fffffff)) {
    throw new RangeError(`bad PNG size ${width}x${height}`);
  }
  const stride = width * 4;
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  // Candidate filtered rows: [None, Sub, Up, Paeth]; byte 0 holds the filter type.
  const cand = [0, 1, 2, 4].map((t) => {
    const b = new Uint8Array(stride + 1);
    b[0] = t;
    return b;
  });

  const idat = await zlibCompress(async (push) => {
    let batch = new Uint8Array(Math.max(BATCH_BYTES, stride + 1));
    let used = 0;
    const emit = async (row: Uint8Array) => {
      if (used + row.length > batch.length) {
        await push(batch.subarray(0, used));
        batch = new Uint8Array(batch.length);
        used = 0;
      }
      batch.set(row, used);
      used += row.length;
    };
    for (let y = 0; y < height; y++) {
      const r = src.row(y);
      if (r.length < stride) throw new RangeError('row too short');
      let same = y > 0;
      for (let i = 0; i < stride; i++) {
        const v = r[i]!;
        if (same && v !== prev[i]) same = false;
        cur[i] = v;
      }
      const [none, sub, up, pa] = cand as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
      if (same) {
        up.fill(0, 1); // identical to the previous row: "Up" is all zeros (common in scaled art)
        await emit(up);
      } else {
        for (let i = 0; i < stride; i++) {
          const x = cur[i]!;
          const a = i >= 4 ? cur[i - 4]! : 0;
          const b = y > 0 ? prev[i]! : 0;
          const c = i >= 4 && y > 0 ? prev[i - 4]! : 0;
          none[i + 1] = x;
          sub[i + 1] = (x - a) & 0xff;
          up[i + 1] = (x - b) & 0xff;
          pa[i + 1] = (x - paeth(a, b, c)) & 0xff;
        }
        let best = none;
        let bestScore = score(none);
        for (const c of [sub, up, pa]) {
          const s = score(c);
          if (s < bestScore) {
            best = c;
            bestScore = s;
          }
        }
        await emit(best);
      }
      prev.set(cur);
    }
    if (used > 0) await push(batch.subarray(0, used));
  });

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const idatChunks = Math.max(1, Math.ceil(idat.length / IDAT_MAX));
  const out = new Uint8Array(8 + 25 + idat.length + 12 * idatChunks + 12);
  out.set(PNG_SIGNATURE, 0);
  let off = writeChunk(out, 8, 'IHDR', ihdr);
  for (let i = 0; i < idatChunks; i++) {
    off = writeChunk(out, off, 'IDAT', idat.subarray(i * IDAT_MAX, (i + 1) * IDAT_MAX));
  }
  writeChunk(out, off, 'IEND', new Uint8Array(0));
  return out;
}

/** Encodes a PixelImage at 1x. */
export function encodeImagePng(image: PixelImage): Promise<Uint8Array> {
  const bytes = new Uint8Array(
    image.pixels.buffer,
    image.pixels.byteOffset,
    image.pixels.byteLength,
  );
  const stride = image.width * 4;
  return encodePng({
    width: image.width,
    height: image.height,
    row: (y) => bytes.subarray(y * stride, (y + 1) * stride),
  });
}

// ---------------------------------------------------------------------------------------------
// Decoder
// ---------------------------------------------------------------------------------------------

export interface PngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

const ALLOWED_DEPTHS: Record<number, readonly number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const hasSignature = (b: Uint8Array): boolean =>
  b.length >= 8 && PNG_SIGNATURE.every((v, i) => b[i] === v);

/** Reads and validates IHDR only (cheap; used to reject huge images before decoding). */
export function readPngHeader(bytes: Uint8Array): PngHeader {
  if (!hasSignature(bytes)) throw new FileError('unsupported-format', 'not a PNG');
  if (bytes.length < 33) throw new FileError('corrupt', 'PNG too short');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = String.fromCharCode(...bytes.subarray(12, 16));
  if (dv.getUint32(8) !== 13 || type !== 'IHDR') throw new FileError('corrupt', 'IHDR missing');
  const h: PngHeader = {
    width: dv.getUint32(16),
    height: dv.getUint32(20),
    bitDepth: bytes[24]!,
    colorType: bytes[25]!,
    interlace: bytes[28]!,
  };
  if (h.width === 0 || h.height === 0) throw new FileError('corrupt', 'zero size');
  if (!ALLOWED_DEPTHS[h.colorType]?.includes(h.bitDepth)) {
    throw new FileError('corrupt', `bad colour type/bit depth ${h.colorType}/${h.bitDepth}`);
  }
  if (bytes[26] !== 0 || bytes[27] !== 0 || h.interlace > 1) {
    throw new FileError('corrupt', 'bad compression/filter/interlace method');
  }
  return h;
}

const ADAM7: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

interface Pass {
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  w: number;
  h: number;
}

function passesOf(h: PngHeader): Pass[] {
  if (h.interlace === 0) return [{ x0: 0, y0: 0, dx: 1, dy: 1, w: h.width, h: h.height }];
  return ADAM7.map(([x0, y0, dx, dy]) => ({
    x0,
    y0,
    dx,
    dy,
    w: Math.ceil((h.width - x0) / dx),
    h: Math.ceil((h.height - y0) / dy),
  })).filter((p) => p.w > 0 && p.h > 0);
}

export interface PngDecodeOptions {
  /** Max width/height accepted (default MAX_SPRITE_SIZE). */
  maxSize?: number;
}

/** Decodes any valid PNG to straight-alpha RGBA8. Throws FileError on invalid input. */
export async function decodePng(
  bytes: Uint8Array,
  opts: PngDecodeOptions = {},
): Promise<PixelImage> {
  const h = readPngHeader(bytes);
  const max = opts.maxSize ?? MAX_SPRITE_SIZE;
  if (h.width > max || h.height > max) {
    throw new FileError('too-large-dimensions', `${h.width}x${h.height}`);
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  let off = 8;
  let ended = false;
  while (off + 12 <= bytes.length) {
    const len = dv.getUint32(off);
    if (len > 0x7fffffff || off + 12 + len > bytes.length) {
      throw new FileError('corrupt', 'chunk length out of range');
    }
    const type = String.fromCharCode(...bytes.subarray(off + 4, off + 8));
    if (!/^[A-Za-z]{4}$/.test(type)) throw new FileError('corrupt', 'bad chunk type');
    const data = bytes.subarray(off + 8, off + 8 + len);
    if (crc32(bytes.subarray(off + 4, off + 8 + len)) !== dv.getUint32(off + 8 + len)) {
      throw new FileError('corrupt', `CRC mismatch in ${type}`);
    }
    off += 12 + len;
    if (type === 'IEND') {
      ended = true;
      break;
    } else if (type === 'PLTE') {
      if (len === 0 || len % 3 !== 0 || len / 3 > 256) throw new FileError('corrupt', 'bad PLTE');
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type !== 'IHDR' && (type.charCodeAt(0) & 0x20) === 0) {
      throw new FileError('unsupported-format', `unknown critical chunk ${type}`);
    }
  }
  if (!ended && idat.length === 0) throw new FileError('corrupt', 'truncated PNG');
  if (idat.length === 0) throw new FileError('corrupt', 'no image data');
  if (h.colorType === 3 && !palette) throw new FileError('corrupt', 'palette missing');

  const channels = CHANNELS[h.colorType]!;
  const bitsPerPixel = channels * h.bitDepth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const passes = passesOf(h);
  let expected = 0;
  for (const p of passes) expected += p.h * (1 + Math.ceil((p.w * bitsPerPixel) / 8));
  const raw = await zlibInflateCapped(idat, expected);

  const toRgba = makeConverter(h, palette, trns);
  const out = new Uint32Array(h.width * h.height);
  const outBytes = new Uint8Array(out.buffer);
  let pos = 0;
  for (const p of passes) {
    const stride = Math.ceil((p.w * bitsPerPixel) / 8);
    let prev = new Uint8Array(stride);
    let line = new Uint8Array(stride);
    for (let y = 0; y < p.h; y++) {
      const ft = raw[pos++]!;
      const src = raw.subarray(pos, pos + stride);
      pos += stride;
      unfilter(ft, src, prev, line, bpp);
      const rowStart = (p.y0 + y * p.dy) * h.width;
      for (let x = 0; x < p.w; x++) toRgba(line, x, outBytes, (rowStart + p.x0 + x * p.dx) * 4);
      const t = prev;
      prev = line;
      line = t;
    }
  }
  return { width: h.width, height: h.height, pixels: out };
}

function unfilter(ft: number, src: Uint8Array, prev: Uint8Array, out: Uint8Array, bpp: number) {
  const n = src.length;
  switch (ft) {
    case 0:
      out.set(src);
      return;
    case 1:
      for (let i = 0; i < n; i++) out[i] = (src[i]! + (i >= bpp ? out[i - bpp]! : 0)) & 0xff;
      return;
    case 2:
      for (let i = 0; i < n; i++) out[i] = (src[i]! + prev[i]!) & 0xff;
      return;
    case 3:
      for (let i = 0; i < n; i++) {
        const a = i >= bpp ? out[i - bpp]! : 0;
        out[i] = (src[i]! + ((a + prev[i]!) >> 1)) & 0xff;
      }
      return;
    case 4:
      for (let i = 0; i < n; i++) {
        const a = i >= bpp ? out[i - bpp]! : 0;
        const c = i >= bpp ? prev[i - bpp]! : 0;
        out[i] = (src[i]! + paeth(a, prev[i]!, c)) & 0xff;
      }
      return;
    default:
      throw new FileError('corrupt', `bad filter type ${ft}`);
  }
}

type Converter = (line: Uint8Array, x: number, out: Uint8Array, o: number) => void;

function makeConverter(
  h: PngHeader,
  palette: Uint8Array | null,
  trns: Uint8Array | null,
): Converter {
  const d = h.bitDepth;
  const maxV = (1 << d) - 1;
  const sample = (line: Uint8Array, i: number): number => {
    if (d === 8) return line[i]!;
    if (d === 16) return (line[i * 2]! << 8) | line[i * 2 + 1]!;
    const bit = i * d;
    return (line[bit >> 3]! >> (8 - d - (bit & 7))) & maxV;
  };
  const to8 = (v: number): number =>
    d === 8 ? v : d === 16 ? Math.round(v / 257) : Math.round((v * 255) / maxV);
  const tdv = trns ? new DataView(trns.buffer, trns.byteOffset, trns.byteLength) : null;

  switch (h.colorType) {
    case 0: {
      const key = tdv && trns!.length >= 2 ? tdv.getUint16(0) : -1;
      return (line, x, out, o) => {
        const v = sample(line, x);
        const g = to8(v);
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = v === key ? 0 : 255;
      };
    }
    case 2: {
      const key =
        tdv && trns!.length >= 6 ? [tdv.getUint16(0), tdv.getUint16(2), tdv.getUint16(4)] : null;
      return (line, x, out, o) => {
        const r = sample(line, x * 3);
        const g = sample(line, x * 3 + 1);
        const b = sample(line, x * 3 + 2);
        out[o] = to8(r);
        out[o + 1] = to8(g);
        out[o + 2] = to8(b);
        out[o + 3] = key && r === key[0] && g === key[1] && b === key[2] ? 0 : 255;
      };
    }
    case 3: {
      const pal = palette!;
      const count = pal.length / 3;
      return (line, x, out, o) => {
        const i = sample(line, x);
        if (i >= count) {
          // Out-of-range index (invalid file): opaque black, as most decoders do.
          out[o] = out[o + 1] = out[o + 2] = 0;
          out[o + 3] = 255;
          return;
        }
        out[o] = pal[i * 3]!;
        out[o + 1] = pal[i * 3 + 1]!;
        out[o + 2] = pal[i * 3 + 2]!;
        out[o + 3] = trns && i < trns.length ? trns[i]! : 255;
      };
    }
    case 4:
      return (line, x, out, o) => {
        const g = to8(sample(line, x * 2));
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = to8(sample(line, x * 2 + 1));
      };
    default:
      return (line, x, out, o) => {
        out[o] = to8(sample(line, x * 4));
        out[o + 1] = to8(sample(line, x * 4 + 1));
        out[o + 2] = to8(sample(line, x * 4 + 2));
        out[o + 3] = to8(sample(line, x * 4 + 3));
      };
  }
}
