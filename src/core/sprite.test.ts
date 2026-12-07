import { describe, expect, it } from 'vitest';
import { readRect, writeRect } from './image';
import { clipInto, emptyRect, unionInto } from './rect';
import {
  celKey,
  cleanLayerName,
  createLayer,
  createSprite,
  estimateMemoryBytes,
  getCel,
} from './sprite';

describe('sprite model', () => {
  it('creates one layer, one frame and a transparent sprite-sized cel', () => {
    const s = createSprite(32, 16);
    expect(s.colorMode).toBe('rgba');
    expect(s.layers).toHaveLength(1);
    expect(s.frames).toHaveLength(1);
    const cel = getCel(s, s.layers[0]!.id, 0)!;
    expect(cel.image.width).toBe(32);
    expect(cel.image.pixels.length).toBe(32 * 16);
    expect(cel.image.pixels.every((p) => p === 0)).toBe(true);
    expect(s.tags).toEqual([]);
    // A fully transparent cel costs nothing in the memory estimate.
    expect(estimateMemoryBytes(s)).toBe(0);
  });

  it('rejects invalid sizes', () => {
    expect(() => createSprite(0, 10)).toThrow(RangeError);
    expect(() => createSprite(4097, 10)).toThrow(RangeError);
    expect(() => createSprite(1.5, 10)).toThrow(RangeError);
    expect(() => createSprite(4096, 4096)).not.toThrow();
  });
});

describe('rect helpers', () => {
  it('unions and clips', () => {
    const r = emptyRect();
    unionInto(r, 5, 5, 2, 2);
    unionInto(r, -3, 8, 1, 1);
    expect(r).toEqual({ x: -3, y: 5, w: 10, h: 4 });
    clipInto(r, 6, 100);
    expect(r).toEqual({ x: 0, y: 5, w: 6, h: 4 });
  });

  it('reads and writes rects', () => {
    const px = new Uint32Array(16).map((_, i) => i);
    const part = readRect(px, 4, { x: 1, y: 1, w: 2, h: 2 });
    expect([...part]).toEqual([5, 6, 9, 10]);
    writeRect(px, 4, { x: 0, y: 0, w: 2, h: 2 }, part);
    expect([...px.subarray(0, 6)]).toEqual([5, 6, 2, 3, 9, 10]);
  });

  it('memory estimate: non-empty cels once (linked cels share), empty cels free, references', () => {
    const s = createSprite(32, 16);
    const cel = getCel(s, s.layers[0]!.id, 0)!;
    cel.image.pixels[3] = 0xff0000ff;
    // Two more frames: one linked to frame 0, one empty (no cel stored).
    s.frames.push({ duration: 100 }, { duration: 100 });
    s.cels.set(celKey(cel.layerId, 1), { ...cel, frame: 1 });
    const ref = createLayer('r', 'reference');
    ref.reference = {
      image: { width: 10, height: 10, pixels: new Uint32Array(100) },
      x: 0,
      y: 0,
      scale: 1,
      smooth: true,
    };
    s.layers.push(ref);
    expect(estimateMemoryBytes(s)).toBe(32 * 16 * 4 + 10 * 10 * 4);
    // Unlinked copy of the same pixels: counts again.
    s.cels.set(celKey(cel.layerId, 2), {
      ...cel,
      frame: 2,
      image: { ...cel.image, pixels: cel.image.pixels.slice() },
    });
    expect(estimateMemoryBytes(s)).toBe(2 * 32 * 16 * 4 + 10 * 10 * 4);
  });

  it('cleans layer names (user text)', () => {
    expect(cleanLayerName('  a\u0000b\u202e\u2066c  ')).toBe('abc');
    expect(cleanLayerName('\u0007', 'Layer')).toBe('Layer');
    expect(cleanLayerName('x'.repeat(100))).toHaveLength(64);
  });
});
