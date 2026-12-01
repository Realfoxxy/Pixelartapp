import { describe, expect, it } from 'vitest';
import {
  alpha,
  blue,
  green,
  hsvToRgb,
  isLittleEndian,
  packRgba,
  parseHex,
  red,
  rgbToHsv,
  toHex,
  withAlpha,
} from './color';

describe('pixel packing', () => {
  it('runs on a little-endian platform', () => {
    expect(isLittleEndian()).toBe(true);
  });

  it('stores a known color as R,G,B,A bytes in memory', () => {
    const pixels = new Uint32Array([packRgba(0x12, 0x34, 0x56, 0x78), packRgba(255, 0, 128, 0)]);
    const bytes = new Uint8Array(pixels.buffer);
    expect([...bytes]).toEqual([0x12, 0x34, 0x56, 0x78, 255, 0, 128, 0]);
  });

  it('packs to an unsigned uint32 and unpacks exactly', () => {
    const c = packRgba(200, 100, 50, 255);
    expect(c).toBe(0xff3264c8);
    expect([red(c), green(c), blue(c), alpha(c)]).toEqual([200, 100, 50, 255]);
    expect(withAlpha(c, 7)).toBe(packRgba(200, 100, 50, 7));
  });

  it('keeps straight (non-premultiplied) channels for semi-transparent colors', () => {
    const c = packRgba(255, 255, 255, 1);
    expect([red(c), green(c), blue(c), alpha(c)]).toEqual([255, 255, 255, 1]);
  });
});

describe('hex', () => {
  it('formats and parses', () => {
    expect(toHex(packRgba(255, 0, 16, 255))).toBe('#ff0010');
    expect(toHex(packRgba(255, 0, 16, 128))).toBe('#ff001080');
    expect(parseHex('#ff0010')).toBe(packRgba(255, 0, 16, 255));
    expect(parseHex('f008')).toBe(packRgba(255, 0, 0, 0x88));
    expect(parseHex('#12345')).toBeNull();
    expect(parseHex('zzzzzz')).toBeNull();
  });
});

describe('hsv', () => {
  it('round-trips primary and grey colors', () => {
    for (const rgb of [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [128, 128, 128],
      [12, 200, 77],
    ] as const) {
      expect(hsvToRgb(rgbToHsv(rgb[0], rgb[1], rgb[2]))).toEqual([...rgb]);
    }
    expect(rgbToHsv(0, 0, 255).h).toBeCloseTo(240);
  });
});
