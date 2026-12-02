import { describe, expect, it } from 'vitest';
import { fromAscii } from '../test/ascii';
import { colorsMatch, fillRegion, type FillOptions } from './floodFill';
import { packRgba } from './color';
import { rectSelection } from './selection';

const opts = (o: Partial<FillOptions> = {}): FillOptions => ({
  contiguous: true,
  tolerance: 0,
  connectivity: 4,
  ...o,
});

function region(rows: string[], x: number, y: number, o: Partial<FillOptions>, sel?: Uint8Array) {
  const img = fromAscii(rows);
  const out = new Uint8Array(img.width * img.height);
  const bounds = fillRegion(img.pixels, img.width, img.height, x, y, opts(o), sel ?? null, out);
  const g: string[] = [];
  for (let yy = 0; yy < img.height; yy++) {
    let r = '';
    for (let xx = 0; xx < img.width; xx++) r += out[yy * img.width + xx] ? '@' : '.';
    g.push(r);
  }
  return { g, bounds };
}

const ring = ['......', '.####.', '.#..#.', '.#..#.', '.####.', '......'];
const diag = ['#.....', '.#....', '..#...', '...#..', '....#.', '.....#'];

describe('fillRegion', () => {
  it('fills the inside of a closed shape only (4-connected)', () => {
    const { g, bounds } = region(ring, 2, 2, {});
    expect(g).toEqual(['......', '......', '..@@..', '..@@..', '......', '......']);
    expect(bounds).toEqual({ x: 2, y: 2, w: 2, h: 2 });
  });

  it('4-connectivity stops at diagonal walls, 8-connectivity leaks through', () => {
    expect(region(diag, 5, 0, {}).g.join('').split('@').length - 1).toBe(15);
    expect(region(diag, 5, 0, { connectivity: 8 }).g.join('').split('@').length - 1).toBe(30);
  });

  it('global mode fills every matching pixel', () => {
    expect(region(ring, 0, 0, { contiguous: false }).g.join('').split('@').length - 1).toBe(24);
  });

  it('tolerance compares each channel', () => {
    expect(colorsMatch(packRgba(10, 10, 10, 255), packRgba(20, 0, 10, 255), 10)).toBe(true);
    expect(colorsMatch(packRgba(10, 10, 10, 255), packRgba(21, 0, 10, 255), 10)).toBe(false);
    expect(colorsMatch(packRgba(1, 2, 3, 0), 0, 0)).toBe(true);
  });

  it('stops at the selection border and never starts outside it', () => {
    const sel = rectSelection(6, 6, { x: 0, y: 0, w: 3, h: 6 }).mask!;
    const { g } = region(ring, 0, 0, {}, sel);
    expect(g).toEqual(['@@@...', '@.....', '@.....', '@.....', '@.....', '@@@...']);
    expect(region(ring, 5, 0, {}, sel).bounds).toBeNull();
    expect(region(ring, -1, 0, {}).bounds).toBeNull();
  });

  it('fills a large open area without recursion', () => {
    const w = 1024;
    const src = new Uint32Array(w * w);
    const out = new Uint8Array(w * w);
    const b = fillRegion(src, w, w, 500, 500, opts({ connectivity: 8 }), null, out);
    expect(b).toEqual({ x: 0, y: 0, w, h: w });
  });
});
