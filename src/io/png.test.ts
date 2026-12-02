import { describe, expect, it } from 'vitest';
import { packRgba, unpackRgba } from '../core/color';
import { createImage } from '../core/image';
import { crc32 } from './crc32';
import { FileError } from './errors';
import { exportScaledPng, isValidExportScale, maxExportScale } from './exportPng';
import { decodePng, encodeImagePng, readPngHeader } from './png';
import { buildPng } from './pngTestUtil';

/** Edge-case straight-alpha colors, including RGB under alpha 0 and alpha 1/254. */
const EDGE: [number, number, number, number][] = [
  [0, 0, 0, 0],
  [255, 255, 255, 255],
  [255, 0, 0, 1],
  [12, 34, 56, 0],
  [200, 100, 50, 128],
  [1, 2, 3, 254],
  [255, 255, 255, 0],
  [0, 0, 0, 255],
  [128, 128, 128, 127],
  [0, 255, 0, 64],
  [10, 20, 30, 40],
  [250, 251, 252, 253],
];

/** Hand-filtered RGBA8 scanlines using every filter type (independent of our encoder). */
function filteredRaw(w: number, h: number, px: Uint8Array): Uint8Array {
  const stride = w * 4;
  const raw = new Uint8Array(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const ft = y % 5;
    raw[y * (stride + 1)] = ft;
    for (let i = 0; i < stride; i++) {
      const x = px[y * stride + i]!;
      const a = i >= 4 ? px[y * stride + i - 4]! : 0;
      const b = y > 0 ? px[(y - 1) * stride + i]! : 0;
      const c = i >= 4 && y > 0 ? px[(y - 1) * stride + i - 4]! : 0;
      const p = a + b - c;
      const pr =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const pred = [0, a, b, (a + b) >> 1, pr][ft]!;
      raw[y * (stride + 1) + 1 + i] = (x - pred) & 0xff;
    }
  }
  return raw;
}

describe('PNG round trip', () => {
  it('a semi-transparent PNG survives import + export with identical pixel data', async () => {
    const w = 4;
    const h = 3;
    const px = new Uint8Array(EDGE.flat());
    const file = await buildPng(
      { width: w, height: h, bitDepth: 8, colorType: 6 },
      filteredRaw(w, h, px),
    );
    const imported = await decodePng(file);
    expect([...new Uint8Array(imported.pixels.buffer)]).toEqual([...px]);
    for (let i = 0; i < EDGE.length; i++) expect(unpackRgba(imported.pixels[i]!)).toEqual(EDGE[i]);

    const exported = await encodeImagePng(imported);
    const again = await decodePng(exported);
    expect(again.width).toBe(w);
    expect(again.height).toBe(h);
    expect([...again.pixels]).toEqual([...imported.pixels]);
  });

  it('round-trips a larger noisy image through every filter choice', async () => {
    const img = createImage(37, 23);
    let seed = 7;
    for (let i = 0; i < img.pixels.length; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      img.pixels[i] = i % 3 === 0 ? (img.pixels[i - 1] ?? seed) : seed;
    }
    const back = await decodePng(await encodeImagePng(img));
    expect([...back.pixels]).toEqual([...img.pixels]);
  });
});

describe('scaled PNG export', () => {
  it('a 32x32 sprite exported at 10x is exactly 320x320 with sharp edges and transparency', async () => {
    const img = createImage(32, 32);
    const RED = packRgba(255, 0, 0, 255);
    const HALF = packRgba(0, 0, 255, 100);
    img.pixels[0] = RED;
    img.pixels[1] = HALF;
    img.pixels[32 * 31 + 31] = RED;
    const out = await decodePng(await exportScaledPng(img, 10));
    expect(out.width).toBe(320);
    expect(out.height).toBe(320);
    const at = (x: number, y: number) => out.pixels[y * 320 + x];
    expect(at(0, 0)).toBe(RED);
    expect(at(9, 9)).toBe(RED);
    expect(at(10, 0)).toBe(HALF); // sharp edge, no blending
    expect(at(19, 9)).toBe(HALF);
    expect(at(20, 0)).toBe(0); // erased / empty = fully transparent
    expect(at(310, 310)).toBe(RED);
    expect(at(309, 309)).toBe(0);
    for (let y = 0; y < 320; y++) {
      for (let x = 0; x < 320; x++) {
        expect(at(x, y)).toBe(img.pixels[Math.floor(y / 10) * 32 + Math.floor(x / 10)]);
      }
    }
  });

  it('limits scales to 1–64 and 16384 px per side', () => {
    expect(isValidExportScale(32, 32, 64)).toBe(true);
    expect(isValidExportScale(32, 32, 65)).toBe(false);
    expect(isValidExportScale(32, 32, 0)).toBe(false);
    expect(isValidExportScale(32, 32, 1.5)).toBe(false);
    expect(isValidExportScale(4096, 16, 5)).toBe(false);
    expect(maxExportScale(4096, 16)).toBe(4);
    expect(maxExportScale(16, 16)).toBe(64);
  });
});

describe('PNG decoder', () => {
  it('decodes palette + tRNS, 1-bit gray, 16-bit RGB with tRNS key and gray+alpha', async () => {
    const pal = await buildPng(
      { width: 3, height: 1, bitDepth: 2, colorType: 3 },
      new Uint8Array([0, 0b00011000]),
      [
        { type: 'PLTE', data: new Uint8Array([10, 20, 30, 40, 50, 60]) },
        { type: 'tRNS', data: new Uint8Array([7]) },
      ],
    );
    const p = await decodePng(pal);
    expect(p.pixels[0]).toBe(packRgba(10, 20, 30, 7));
    expect(p.pixels[1]).toBe(packRgba(40, 50, 60, 255));
    expect(p.pixels[2]).toBe(packRgba(0, 0, 0, 255)); // out-of-range index

    const gray = await decodePng(
      await buildPng(
        { width: 9, height: 1, bitDepth: 1, colorType: 0 },
        new Uint8Array([0, 0b10100000, 0b10000000]),
      ),
    );
    expect([...gray.pixels].map((v) => unpackRgba(v)[0])).toEqual([
      255, 0, 255, 0, 0, 0, 0, 0, 255,
    ]);

    const rgb16 = await decodePng(
      await buildPng(
        { width: 2, height: 1, bitDepth: 16, colorType: 2 },
        new Uint8Array([0, 0x12, 0x12, 0x34, 0x34, 0xff, 0xff, 1, 2, 3, 4, 5, 6]),
        [{ type: 'tRNS', data: new Uint8Array([1, 2, 3, 4, 5, 6]) }],
      ),
    );
    expect(rgb16.pixels[0]).toBe(packRgba(0x12, 0x34, 0xff, 255));
    expect(unpackRgba(rgb16.pixels[1]!)[3]).toBe(0);

    const ga = await decodePng(
      await buildPng(
        { width: 1, height: 1, bitDepth: 8, colorType: 4 },
        new Uint8Array([0, 99, 33]),
      ),
    );
    expect(ga.pixels[0]).toBe(packRgba(99, 99, 99, 33));
  });

  it('decodes Adam7-interlaced images', async () => {
    const w = 10;
    const h = 9;
    const value = (x: number, y: number) => (x * 16 + y) & 0xff;
    const passes = [
      [0, 0, 8, 8],
      [4, 0, 8, 8],
      [0, 4, 4, 8],
      [2, 0, 4, 4],
      [0, 2, 2, 4],
      [1, 0, 2, 2],
      [0, 1, 1, 2],
    ];
    const raw: number[] = [];
    for (const [x0, y0, dx, dy] of passes) {
      for (let y = y0!; y < h; y += dy!) {
        const row: number[] = [];
        for (let x = x0!; x < w; x += dx!) row.push(value(x, y));
        if (row.length) raw.push(0, ...row);
      }
    }
    const img = await decodePng(
      await buildPng(
        { width: w, height: h, bitDepth: 8, colorType: 0, interlace: 1 },
        new Uint8Array(raw),
      ),
    );
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) expect(unpackRgba(img.pixels[y * w + x]!)[0]).toBe(value(x, y));
  });

  it('rejects hostile or broken files with a FileError, never a crash', async () => {
    const good = await buildPng(
      { width: 2, height: 2, bitDepth: 8, colorType: 6 },
      new Uint8Array(18),
    );
    const code = async (b: Uint8Array) => {
      try {
        await decodePng(b);
        return 'ok';
      } catch (e) {
        expect(e).toBeInstanceOf(FileError);
        return (e as FileError).code;
      }
    };
    expect(await code(good)).toBe('ok');
    expect(await code(new Uint8Array([1, 2, 3]))).toBe('unsupported-format');
    const badCrc = good.slice();
    badCrc[30] = (badCrc[30]! + 1) & 0xff;
    expect(await code(badCrc)).toBe('corrupt');
    expect(await code(good.slice(0, 40))).toBe('corrupt');
    const huge = await buildPng(
      { width: 5000, height: 1, bitDepth: 8, colorType: 6 },
      new Uint8Array(1),
    );
    expect(await code(huge)).toBe('too-large-dimensions');
    const shortData = await buildPng(
      { width: 64, height: 64, bitDepth: 8, colorType: 6 },
      new Uint8Array(100),
    );
    expect(await code(shortData)).toBe('corrupt');
    const badDepth = await buildPng(
      { width: 1, height: 1, bitDepth: 3, colorType: 6 },
      new Uint8Array(5),
    );
    expect(await code(badDepth)).toBe('corrupt');
    const badFilter = await buildPng(
      { width: 1, height: 1, bitDepth: 8, colorType: 6 },
      new Uint8Array([9, 0, 0, 0, 0]),
    );
    expect(await code(badFilter)).toBe('corrupt');
    // A huge zlib bomb is never buffered beyond the expected size.
    const bomb = await buildPng(
      { width: 1, height: 1, bitDepth: 8, colorType: 6 },
      new Uint8Array(5_000_000),
    );
    expect(await code(bomb)).toBe('ok');
  });

  it('reads the header without decoding', async () => {
    const f = await buildPng(
      { width: 300, height: 200, bitDepth: 8, colorType: 2 },
      new Uint8Array(1),
    );
    expect(readPngHeader(f)).toMatchObject({ width: 300, height: 200, colorType: 2 });
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});
