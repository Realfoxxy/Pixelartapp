import { describe, expect, it } from 'vitest';
import { FileError } from './errors';
import { sniffImage } from './imageSniff';
import { ioOps } from './ioOps';
import { buildPng } from './pngTestUtil';

const bytes = (...parts: (number[] | string)[]): Uint8Array =>
  new Uint8Array(
    parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)),
  );
const le16 = (n: number) => [n & 0xff, n >> 8];

const gif = (w: number, h: number) => bytes('GIF89a', le16(w), le16(h), [0, 0, 0]);
const jpeg = (w: number, h: number) =>
  bytes(
    [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0],
    [0xff, 0xc0, 0, 11, 8, h >> 8, h & 0xff, w >> 8, w & 0xff, 1, 0, 0, 0],
  );
const webpLossless = (w: number, h: number) => {
  const v = (w - 1) | ((h - 1) << 14);
  return bytes(
    'RIFF',
    [0, 0, 0, 0],
    'WEBP',
    'VP8L',
    [0, 0, 0, 0, 0x2f, v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff],
    new Array(10).fill(0),
  );
};
const webpExtended = (w: number, h: number) =>
  bytes(
    'RIFF',
    [0, 0, 0, 0],
    'WEBP',
    'VP8X',
    [10, 0, 0, 0, 0x10, 0, 0, 0],
    [(w - 1) & 0xff, ((w - 1) >> 8) & 0xff, 0, (h - 1) & 0xff, ((h - 1) >> 8) & 0xff, 0],
    new Array(4).fill(0),
  );
const webpLossy = (w: number, h: number) =>
  bytes(
    'RIFF',
    [0, 0, 0, 0],
    'WEBP',
    'VP8 ',
    [0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a],
    le16(w),
    le16(h),
    new Array(4).fill(0),
  );

const codeOf = (f: () => unknown): string => {
  try {
    f();
    return 'ok';
  } catch (e) {
    expect(e).toBeInstanceOf(FileError);
    return (e as FileError).code;
  }
};

describe('sniffImage (header only, before decoding)', () => {
  it('reads width/height of PNG, GIF, JPEG and all WebP variants', async () => {
    const png = await buildPng(
      { width: 300, height: 7, bitDepth: 8, colorType: 6 },
      new Uint8Array(1),
    );
    expect(sniffImage(png)).toEqual({ format: 'png', width: 300, height: 7 });
    expect(sniffImage(gif(640, 480))).toEqual({ format: 'gif', width: 640, height: 480 });
    expect(sniffImage(jpeg(1920, 1080))).toEqual({ format: 'jpeg', width: 1920, height: 1080 });
    expect(sniffImage(webpLossless(100, 50))).toEqual({ format: 'webp', width: 100, height: 50 });
    expect(sniffImage(webpExtended(4096, 300))).toEqual({
      format: 'webp',
      width: 4096,
      height: 300,
    });
    expect(sniffImage(webpLossy(64, 32))).toEqual({ format: 'webp', width: 64, height: 32 });
  });

  it('rejects images over 4096x4096 without decoding', async () => {
    expect(codeOf(() => sniffImage(gif(4097, 10)))).toBe('too-large-dimensions');
    expect(codeOf(() => sniffImage(jpeg(10, 5000)))).toBe('too-large-dimensions');
    expect(codeOf(() => sniffImage(webpExtended(8000, 8000)))).toBe('too-large-dimensions');
    const png = await buildPng(
      { width: 4097, height: 1, bitDepth: 8, colorType: 6 },
      new Uint8Array(1),
    );
    expect(codeOf(() => sniffImage(png))).toBe('too-large-dimensions');
  });

  it('rejects files over 20 MB, unknown formats and corrupt headers', () => {
    expect(codeOf(() => sniffImage(new Uint8Array(20 * 1024 * 1024 + 1)))).toBe('too-large-file');
    expect(codeOf(() => sniffImage(bytes('BM', [0, 0, 0, 0])))).toBe('unsupported-format');
    expect(codeOf(() => sniffImage(new Uint8Array(0)))).toBe('unsupported-format');
    expect(codeOf(() => sniffImage(bytes('GIF89a', [1])))).toBe('corrupt');
    expect(codeOf(() => sniffImage(bytes([0xff, 0xd8, 0xff, 0xe0, 0x7f, 0xff])))).toBe('corrupt');
    expect(codeOf(() => sniffImage(bytes([0xff, 0xd8, 0xff, 0xda, 0, 2])))).toBe('corrupt');
    expect(codeOf(() => sniffImage(gif(0, 5)))).toBe('corrupt');
  });

  it('decodeImage decodes a PNG in the worker op and refuses a too-big one', async () => {
    const png = await buildPng(
      { width: 1, height: 1, bitDepth: 8, colorType: 6 },
      new Uint8Array([0, 1, 2, 3, 4]),
    );
    const { format, image } = await ioOps.decodeImage({ bytes: png });
    expect(format).toBe('png');
    expect(new Uint8Array(image.pixels.buffer)).toEqual(new Uint8Array([1, 2, 3, 4]));
    await expect(ioOps.decodeImage({ bytes: gif(5000, 5) })).rejects.toMatchObject({
      code: 'too-large-dimensions',
    });
  });
});
