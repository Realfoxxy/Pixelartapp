import { describe, expect, it } from 'vitest';
import { applyAdjustment, curveLut, type Adjustment } from './adjust';
import { packRgba } from './color';

const W = 6,
  H = 5;
function sample(): Uint32Array {
  const px = new Uint32Array(W * H);
  for (let i = 0; i < px.length; i++)
    px[i] = packRgba((i * 37) & 255, (i * 91) & 255, (i * 13) & 255, i % 7 === 0 ? 0 : 255);
  return px;
}
const ADJUSTMENTS: Adjustment[] = [
  { kind: 'invert' },
  { kind: 'replace', from: packRgba(37, 91, 13, 255), to: packRgba(1, 2, 3, 255), tolerance: 255 },
  { kind: 'hsl', hue: 90, saturation: 50, lightness: -20 },
  { kind: 'brightnessContrast', brightness: 30, contrast: 40 },
  {
    kind: 'curve',
    channel: 'rgb',
    points: [
      [0, 255],
      [255, 0],
    ],
  },
  {
    kind: 'curve',
    channel: 'a',
    points: [
      [0, 0],
      [255, 100],
    ],
  },
];

describe('adjustments', () => {
  it('every adjustment leaves pixels outside the selection untouched', () => {
    const mask = new Uint8Array(W * H);
    for (let y = 1; y < 4; y++) for (let x = 2; x < 5; x++) mask[y * W + x] = 1;
    for (const adj of ADJUSTMENTS) {
      const src = sample();
      const out = src.slice();
      applyAdjustment(src, out, W, { x: 0, y: 0, w: W, h: H }, mask, adj);
      let changedInside = 0;
      for (let i = 0; i < src.length; i++) {
        if (!mask[i]) expect(out[i], `${adj.kind} @${i}`).toBe(src[i]);
        else if (out[i] !== src[i]) changedInside++;
      }
      expect(changedInside, adj.kind).toBeGreaterThan(0);
    }
  });

  it('invert keeps alpha and transparent pixels', () => {
    const src = new Uint32Array([packRgba(10, 20, 30, 128), 0]);
    const out = src.slice();
    applyAdjustment(src, out, 2, { x: 0, y: 0, w: 2, h: 1 }, null, { kind: 'invert' });
    expect([...out]).toEqual([packRgba(245, 235, 225, 128), 0]);
  });

  it('replace color respects tolerance', () => {
    const a = packRgba(100, 100, 100, 255);
    const src = new Uint32Array([a, packRgba(104, 100, 100, 255), packRgba(110, 100, 100, 255)]);
    const out = src.slice();
    const to = packRgba(0, 0, 0, 255);
    applyAdjustment(src, out, 3, { x: 0, y: 0, w: 3, h: 1 }, null, {
      kind: 'replace',
      from: a,
      to,
      tolerance: 5,
    });
    expect([...out]).toEqual([to, to, src[2]]);
  });

  it('curve LUT passes through its points and is the identity by default', () => {
    const id = curveLut([
      [0, 0],
      [255, 255],
    ]);
    for (let i = 0; i < 256; i++) expect(id[i]).toBe(i);
    const c = curveLut([
      [0, 0],
      [128, 200],
      [255, 255],
    ]);
    expect(c[128]).toBe(200);
    for (let i = 1; i < 256; i++) expect(c[i]!).toBeGreaterThanOrEqual(c[i - 1]!);
  });
});
