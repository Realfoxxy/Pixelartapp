import { describe, expect, it } from 'vitest';
import { alpha, packRgba, rgbToHsl, hslToRgb, toGray } from './color';
import { deltaE, labOf, labToRgba } from './oklab';
import {
  createPalette,
  DB32,
  generateRamp,
  indexMapFor,
  insertEntries,
  moveEntries,
  NearestColor,
  removeEntries,
  sortEntries,
  transparentIndex,
} from './palette';

const rgb = (r: number, g: number, b: number) => packRgba(r, g, b, 255);
const RED = rgb(255, 0, 0);
const GREEN = rgb(0, 255, 0);
const BLUE = rgb(0, 0, 255);
const BLACK = rgb(0, 0, 0);
const WHITE = rgb(255, 255, 255);

describe('color spaces', () => {
  it('OKLab round-trips 8-bit colors exactly', () => {
    for (const c of [...DB32, RED, GREEN, BLUE]) expect(labToRgba(labOf(c))).toBe(c);
  });
  it('ΔE is 0 for equal colors and about 100 for black vs white', () => {
    expect(deltaE(RED, RED)).toBe(0);
    expect(deltaE(BLACK, WHITE)).toBeCloseTo(100, 0);
  });
  it('HSL round-trips', () => {
    for (const c of DB32) {
      const [r, g, b] = [c & 255, (c >>> 8) & 255, (c >>> 16) & 255];
      expect(hslToRgb(rgbToHsl(r, g, b))).toEqual([r, g, b]);
    }
  });
  it('gray keeps alpha, transparent stays 0', () => {
    expect(toGray(packRgba(255, 0, 0, 100))).toBe(packRgba(76, 76, 76, 100));
    expect(toGray(packRgba(9, 9, 9, 0))).toBe(0);
  });
});

describe('palette', () => {
  it('createPalette truncates to 256 colors and cleans the name', () => {
    const p = createPalette('a\u0000b', new Array(300).fill(RED));
    expect(p.colors).toHaveLength(256);
    expect(p.name).toBe('a b');
    expect(createPalette('   ', []).name).toBe('Palette');
  });

  it('NearestColor: exact match first, transparent entry for transparent pixels', () => {
    const n = new NearestColor([RED, 0, RED, BLUE]);
    expect(n.index(RED)).toBe(0);
    expect(n.index(packRgba(250, 10, 10, 255))).toBe(0);
    expect(n.index(packRgba(1, 2, 3, 0))).toBe(1);
    expect(n.index(rgb(0, 0, 200))).toBe(3);
    expect(transparentIndex([RED, BLUE])).toBe(-1);
  });

  it('moves, removes and inserts entries with origin tracking', () => {
    const cols = [RED, GREEN, BLUE, BLACK];
    const m = moveEntries(cols, [0], 3);
    expect(m.colors).toEqual([GREEN, BLUE, RED, BLACK]);
    expect(m.origin).toEqual([1, 2, 0, 3]);
    expect(moveEntries(cols, [2, 3], 0).colors).toEqual([BLUE, BLACK, RED, GREEN]);
    const r = removeEntries(cols, [1]);
    expect(r.colors).toEqual([RED, BLUE, BLACK]);
    expect(r.origin).toEqual([0, 2, 3]);
    const ins = insertEntries(cols, 1, [WHITE]);
    expect(ins.colors).toEqual([RED, WHITE, GREEN, BLUE, BLACK]);
    expect(ins.origin).toEqual([0, -1, 1, 2, 3]);
    expect(insertEntries(new Array(256).fill(RED), 0, [WHITE]).colors).toHaveLength(256);
  });

  it('index map keeps colors: moved entries follow, removed ones go to the nearest', () => {
    const cols = [RED, GREEN, BLUE];
    const edit = removeEntries(cols, [0]); // [GREEN, BLUE]
    const map = indexMapFor(cols, edit);
    expect(map[1]).toBe(0);
    expect(map[2]).toBe(1);
    expect(edit.colors[map[0]!]).toBeDefined();
    const mv = moveEntries(cols, [2], 0);
    const map2 = indexMapFor(cols, mv);
    for (let i = 0; i < 3; i++) expect(mv.colors[map2[i]!]).toBe(cols[i]);
  });

  it('sorts by lightness, only the chosen entries when given', () => {
    const s = sortEntries([WHITE, BLACK, rgb(128, 128, 128)], 'lightness');
    expect(s.colors).toEqual([BLACK, rgb(128, 128, 128), WHITE]);
    const part = sortEntries([WHITE, RED, BLACK], 'lightness', [0, 2]);
    expect(part.colors).toEqual([BLACK, RED, WHITE]);
    expect(sortEntries([BLUE, RED, GREEN], 'hue').colors).toEqual([RED, GREEN, BLUE]);
  });

  it('ramps have N steps with exact end points in every space', () => {
    for (const space of ['rgb', 'hsv', 'oklab'] as const) {
      const r = generateRamp(BLACK, WHITE, 5, space);
      expect(r).toHaveLength(5);
      expect(r[0]).toBe(BLACK);
      expect(r[4]).toBe(WHITE);
      expect(r.every((c) => alpha(c) === 255)).toBe(true);
    }
    expect(generateRamp(BLACK, WHITE, 3, 'rgb')[1]).toBe(rgb(128, 128, 128));
  });
});
