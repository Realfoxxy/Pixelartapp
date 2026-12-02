import { describe, expect, it } from 'vitest';
import { hsvToRgb } from '../../core/color';
import { paintHue, paintOverChecker, paintSv } from './colorPaint';

const px = (d: Uint8ClampedArray, w: number, x: number, y: number) =>
  Array.from(d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));

describe('paintSv', () => {
  it('has white, pure hue and black corners and matches hsvToRgb everywhere', () => {
    for (const hue of [0, 37.5, 120, 200, 359.9]) {
      const w = 23,
        h = 17;
      const d = new Uint8ClampedArray(w * h * 4);
      paintSv(d, w, h, hue);
      expect(px(d, w, 0, 0)).toEqual([255, 255, 255, 255]);
      expect(px(d, w, w - 1, 0)).toEqual([...hsvToRgb({ h: hue, s: 1, v: 1 }), 255]);
      for (let x = 0; x < w; x++) expect(px(d, w, x, h - 1)).toEqual([0, 0, 0, 255]);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const [r, g, b] = hsvToRgb({ h: hue, s: x / (w - 1), v: 1 - y / (h - 1) });
          const got = px(d, w, x, y);
          // Same formula; at most 1 off from floating-point order of operations at .5.
          expect(
            Math.abs(got[0]! - r) + Math.abs(got[1]! - g) + Math.abs(got[2]! - b),
          ).toBeLessThanOrEqual(1);
        }
    }
  });
});

describe('paintHue', () => {
  it('runs red → … → red, constant down each column', () => {
    const w = 37,
      h = 3;
    const d = new Uint8ClampedArray(w * h * 4);
    paintHue(d, w, h);
    expect(px(d, w, 0, 1)).toEqual([255, 0, 0, 255]);
    expect(px(d, w, w - 1, 2)).toEqual([255, 0, 0, 255]);
    expect(px(d, w, 12, 0)).toEqual([0, 255, 0, 255]); // 120°
    expect(px(d, w, 24, 0)).toEqual([0, 0, 255, 255]); // 240°
    for (let x = 0; x < w; x++) expect(px(d, w, x, 0)).toEqual(px(d, w, x, h - 1));
  });
});

describe('paintOverChecker', () => {
  it('writes an opaque color exactly', () => {
    const d = new Uint8ClampedArray(8 * 8 * 4);
    paintOverChecker(d, 8, 8, 12, 200, 255, 255, 3);
    for (let i = 0; i < 64; i++) expect(px(d, 8, i % 8, i >> 3)).toEqual([12, 200, 255, 255]);
  });

  it('shows the checkerboard for transparent and ramps for the alpha bar', () => {
    const d = new Uint8ClampedArray(8 * 2 * 4);
    paintOverChecker(d, 8, 2, 255, 0, 0, 0, 2);
    expect(px(d, 8, 0, 0)).toEqual([0xd6, 0xd6, 0xd6, 255]);
    expect(px(d, 8, 2, 0)).toEqual([0xa8, 0xa8, 0xa8, 255]);
    paintOverChecker(d, 8, 2, 255, 0, 0, -1, 2);
    expect(px(d, 8, 0, 0)).toEqual([0xd6, 0xd6, 0xd6, 255]);
    expect(px(d, 8, 7, 1)).toEqual([255, 0, 0, 255]);
  });
});
