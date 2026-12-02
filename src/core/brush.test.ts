import { describe, expect, it } from 'vitest';
import { createImage } from './image';
import { emptyRect } from './rect';
import { getBrush, MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, stepBrushSize } from './brush';
import { stampBrush } from './paint';

/** Mask as text rows ("#" = painted), for readable fixtures. */
const rows = (size: number, shape: 'circle' | 'square') => {
  const b = getBrush(size, shape);
  const out: string[] = [];
  for (let y = 0; y < b.span; y++) {
    let r = '';
    for (let x = 0; x < b.span; x++) r += b.mask[y * b.span + x] ? '#' : '.';
    out.push(r);
  }
  return out;
};

describe('circle brush growth', () => {
  it('sizes 1–4: dot, plus, full 3x3, then the circle', () => {
    expect(rows(1, 'circle')).toEqual(['#']);
    expect(rows(2, 'circle')).toEqual(['.#.', '###', '.#.']);
    expect(rows(3, 'circle')).toEqual(['###', '###', '###']);
    expect(rows(4, 'circle')).toEqual(['.##.', '####', '####', '.##.']);
    expect(rows(5, 'circle')).toEqual(['.###.', '#####', '#####', '#####', '.###.']);
  });

  it('square size n stays a full n x n square', () => {
    for (const n of [1, 2, 3, 4, 7]) {
      const b = getBrush(n, 'square');
      expect(b.span).toBe(n);
      expect(b.mask.every((v) => v === 1)).toBe(true);
    }
  });

  it('hot spot: the pointer pixel is painted and the mask is centred on it', () => {
    for (const shape of ['circle', 'square'] as const) {
      for (let n = 1; n <= 8; n++) {
        const b = getBrush(n, shape);
        expect(b.offset).toBe(Math.floor(b.span / 2));
        expect(b.mask[b.offset * b.span + b.offset], `${shape} ${n}`).toBe(1);
        const img = createImage(20, 20);
        const dirty = emptyRect();
        stampBrush(img, 10, 10, b, 0xff0000ff, null, dirty);
        expect(dirty).toEqual({ x: 10 - b.offset, y: 10 - b.offset, w: b.span, h: b.span });
        expect(img.pixels[10 * 20 + 10]).toBe(0xff0000ff);
      }
    }
    // Plus is centred on the pointer: (10,10) plus its four neighbours.
    const img = createImage(20, 20);
    stampBrush(img, 10, 10, getBrush(2, 'circle'), 1, null, emptyRect());
    const painted = [...img.pixels.keys()].filter((i) => img.pixels[i] !== 0);
    expect(painted).toEqual([9 * 20 + 10, 10 * 20 + 9, 10 * 20 + 10, 10 * 20 + 11, 11 * 20 + 10]);
  });

  it('size step: +/- 1, clamped to 1–64, rounded', () => {
    expect(stepBrushSize(1, -1)).toBe(MIN_BRUSH_SIZE);
    expect(stepBrushSize(3, -5)).toBe(1);
    expect(stepBrushSize(64, 1)).toBe(MAX_BRUSH_SIZE);
    expect(stepBrushSize(62, 5)).toBe(64);
    expect(stepBrushSize(4, 1)).toBe(5);
    expect(stepBrushSize(2.6, 0)).toBe(3);
    expect(stepBrushSize(Number.NaN, 1)).toBe(1);
    expect(getBrush(100, 'circle').size).toBe(64);
    expect(getBrush(0, 'circle').size).toBe(1);
  });
});
