import { describe, expect, it } from 'vitest';
import { packRgba } from './color';
import { convertImage, conformGray, conformIndexed, renderIndexed } from './colorMode';
import { createImage } from './image';
import { NearestColor } from './palette';
import { bayerMatrix, remapPixels, DITHER_METHODS } from './remap';

const BLACK = packRgba(0, 0, 0, 255);
const WHITE = packRgba(255, 255, 255, 255);
const GREY = packRgba(128, 128, 128, 255);
const RED = packRgba(255, 0, 0, 255);

describe('remap and dither', () => {
  it('bayer matrices hold every value once', () => {
    for (const n of [2, 4, 8] as const) {
      expect([...bayerMatrix(n)].sort((a, b) => a - b)).toEqual([...Array(n * n).keys()]);
    }
    expect([...bayerMatrix(2)]).toEqual([0, 2, 3, 1]);
  });

  it('every method outputs only palette colors and leaves pixels outside the mask untouched', () => {
    const w = 8,
      h = 8;
    const src = new Uint32Array(w * h);
    for (let i = 0; i < src.length; i++) src[i] = packRgba(i * 4, 255 - i * 4, 90, 255);
    src[5] = 0;
    const mask = new Uint8Array(w * h);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) mask[y * w + x] = 1;
    const pal = [0, BLACK, WHITE, RED, GREY];
    for (const m of DITHER_METHODS) {
      const { pixels, indices } = remapPixels(src, w, h, pal, m, mask);
      for (let i = 0; i < src.length; i++) {
        if (mask[i]) {
          expect(pal).toContain(pixels[i]);
          expect(pal[indices[i]!]).toBe(pixels[i]);
        } else expect(pixels[i]).toBe(src[i]);
      }
    }
  });

  it('dithers a mid grey into black and white, no dither picks the nearest', () => {
    const src = new Uint32Array(16).fill(packRgba(120, 120, 120, 255));
    const pal = [BLACK, WHITE];
    const plain = remapPixels(src, 4, 4, pal, 'none').pixels;
    expect(new Set(plain).size).toBe(1);
    for (const m of ['bayer4', 'floyd'] as const) {
      const d = remapPixels(src, 4, 4, pal, m).pixels;
      expect(new Set(d)).toEqual(new Set([BLACK, WHITE]));
    }
  });

  it('transparent pixels go to the transparent entry', () => {
    const { indices } = remapPixels(new Uint32Array([0, RED]), 2, 1, [RED, 0], 'floyd');
    expect([...indices]).toEqual([1, 0]);
  });
});

describe('color modes', () => {
  it('converts to indexed and back to RGBA with identical colors when they are in the palette', () => {
    const img = createImage(3, 1);
    img.pixels.set([RED, 0, WHITE]);
    const idx = convertImage(img, 'indexed', [WHITE, RED, 0], 'none');
    expect([...idx.indices!]).toEqual([1, 2, 0]);
    expect(idx.pixels).toEqual(img.pixels);
    const back = convertImage(idx, 'rgba', [], 'none');
    expect(back.indices).toBeUndefined();
    expect(back.pixels).toEqual(img.pixels);
    expect(img.indices).toBeUndefined();
  });

  it('conformIndexed keeps untouched indices (duplicates stay apart) and snaps new colors', () => {
    const pal = [RED, RED, BLACK];
    const img = {
      width: 3,
      height: 1,
      pixels: new Uint32Array([RED, RED, BLACK]),
      indices: new Uint8Array([0, 1, 2]),
    };
    img.pixels[2] = packRgba(250, 5, 5, 255); // painted a near-red
    conformIndexed(img, { x: 0, y: 0, w: 3, h: 1 }, pal, new NearestColor(pal), 1);
    expect([...img.indices]).toEqual([0, 1, 0]);
    expect(img.pixels[2]).toBe(RED);
    img.pixels[2] = RED; // the hint wins on an exact match
    img.indices[2] = 2;
    img.pixels[2] = RED;
    conformIndexed(img, { x: 0, y: 0, w: 3, h: 1 }, pal, new NearestColor(pal), 1);
    expect(img.indices[2]).toBe(1);
  });

  it('renderIndexed shows palette colors; indices past the end are transparent', () => {
    const img = {
      width: 2,
      height: 1,
      pixels: new Uint32Array(2),
      indices: new Uint8Array([1, 9]),
    };
    renderIndexed(img, [BLACK, WHITE]);
    expect([...img.pixels]).toEqual([WHITE, 0]);
  });

  it('grayscale conform', () => {
    const img = { width: 1, height: 1, pixels: new Uint32Array([RED]) };
    expect(conformGray(img, { x: 0, y: 0, w: 1, h: 1 })).toBe(true);
    expect(img.pixels[0]).toBe(packRgba(76, 76, 76, 255));
  });
});
