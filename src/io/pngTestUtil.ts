import { crc32 } from './crc32';
import { PNG_SIGNATURE } from './png';
import { zlibCompress } from './zlib';

/** Test helper: builds a PNG from already-filtered raw scanline data. */
export async function buildPng(
  ihdr: { width: number; height: number; bitDepth: number; colorType: number; interlace?: number },
  raw: Uint8Array,
  extra: { type: string; data: Uint8Array }[] = [],
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [PNG_SIGNATURE];
  const chunk = (type: string, data: Uint8Array) => {
    const c = new Uint8Array(12 + data.length);
    const dv = new DataView(c.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i);
    c.set(data, 8);
    dv.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length)));
    chunks.push(c);
  };
  const h = new Uint8Array(13);
  const dv = new DataView(h.buffer);
  dv.setUint32(0, ihdr.width);
  dv.setUint32(4, ihdr.height);
  h.set([ihdr.bitDepth, ihdr.colorType, 0, 0, ihdr.interlace ?? 0], 8);
  chunk('IHDR', h);
  for (const e of extra) chunk(e.type, e.data);
  chunk('IDAT', await zlibCompress((push) => push(raw.slice())));
  chunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
