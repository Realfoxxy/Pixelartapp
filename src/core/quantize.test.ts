import { describe, expect, it } from 'vitest';
import { packRgba } from './color';
import {
  countColors,
  downsample,
  extractPalette,
  kmeansOklab,
  medianCut,
  mergeNear,
  sortExtracted,
  type ExtractOptions,
} from './quantize';
import { seededRandom } from './quantize';

/** A "photo": many smooth colors. */
function photo(w = 64, h = 64): Uint32Array {
  const px = new Uint32Array(w * h);
  const rnd = seededRandom(7);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      px[y * w + x] = packRgba((x * 4) & 255, (y * 4) & 255, Math.floor(rnd() * 256), 255);
  return px;
}

const opts = (o: Partial<ExtractOptions>): ExtractOptions => ({
  method: 'kmeans',
  count: 16,
  ignoreTransparent: true,
  mergeDeltaE: 0,
  sort: 'none',
  ...o,
});

describe('palette extraction', () => {
  it('median cut returns the requested color count', () => {
    const cc = countColors(photo(), true);
    for (const n of [2, 5, 16, 64]) expect(medianCut(cc, n)).toHaveLength(n);
  });

  it('k-means (OKLab) returns the requested color count and is deterministic', () => {
    const cc = countColors(photo(), true);
    for (const n of [2, 16, 64]) expect(kmeansOklab(cc, n)).toHaveLength(n);
    expect(kmeansOklab(cc, 8)).toEqual(kmeansOklab(cc, 8));
  });

  it('extractPalette returns N colors for both clustering methods', () => {
    const px = photo();
    expect(extractPalette(px, opts({ method: 'medianCut', count: 16 })).colors).toHaveLength(16);
    expect(extractPalette(px, opts({ method: 'kmeans', count: 32 })).colors).toHaveLength(32);
  });

  it('exact mode returns exactly the image colors', () => {
    const a = packRgba(10, 20, 30, 255);
    const b = packRgba(200, 100, 0, 255);
    const c = packRgba(1, 2, 3, 128);
    const px = new Uint32Array([a, a, a, b, b, c, 0, packRgba(5, 5, 5, 0)]);
    const r = extractPalette(px, opts({ method: 'exact', count: 2 }));
    expect(r.colors).toEqual([a, b, c]);
    expect(r.uniqueCount).toBe(3);
    const withT = extractPalette(px, opts({ method: 'exact', ignoreTransparent: false }));
    expect(new Set(withT.colors)).toEqual(new Set([a, b, c, 0]));
  });

  it('keeps transparent as its own entry when not ignored', () => {
    const px = photo();
    px.fill(0, 0, 100);
    const r = extractPalette(px, opts({ method: 'kmeans', count: 8, ignoreTransparent: false }));
    expect(r.colors).toHaveLength(8);
    expect(r.colors).toContain(0);
  });

  it('merges near duplicates and sorts', () => {
    const a = packRgba(100, 0, 0, 255);
    const near = packRgba(101, 0, 0, 255);
    const blue = packRgba(0, 0, 255, 255);
    expect(mergeNear([a, near, blue], 2)).toEqual([a, blue]);
    expect(mergeNear([a, near, blue], 0)).toHaveLength(3);
    const black = packRgba(0, 0, 0, 255);
    const white = packRgba(255, 255, 255, 255);
    expect(sortExtracted([white, blue, black, a], 'ramps').slice(0, 2)).toEqual([black, white]);
  });

  it('downsample keeps exact colors and caps the pixel count', () => {
    const px = photo(512, 512);
    const d = downsample(px, 512, 512, 4096);
    expect(d.width * d.height).toBeLessThanOrEqual(4096);
    const all = new Set(px);
    for (const c of d.pixels) expect(all.has(c)).toBe(true);
  });
});
