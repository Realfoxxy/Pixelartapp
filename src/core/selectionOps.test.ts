import { describe, expect, it } from 'vitest';
import { packRgba } from './color';
import { rectSelection, selectAll, selectionFromMask, noSelection } from './selection';
import {
  borderSelection,
  colorMask,
  combineSelection,
  contentMask,
  contractSelection,
  ellipseMask,
  expandSelection,
  invertSelection,
  magicWandMask,
  polygonMask,
  rectMask,
} from './selectionOps';

const W = 8;
const H = 6;

/** Mask -> rows of '#' (selected) and '.'. */
function rows(mask: Uint8Array | null, w = W, h = H): string[] {
  const out: string[] = [];
  for (let y = 0; y < h; y++) {
    let r = '';
    for (let x = 0; x < w; x++) r += mask && mask[y * w + x] ? '#' : '.';
    out.push(r);
  }
  return out;
}

function fromRows(r: string[]): Uint8Array {
  const w = r[0]!.length;
  const m = new Uint8Array(w * r.length);
  r.forEach((row, y) => [...row].forEach((c, x) => (m[y * w + x] = c === '#' ? 1 : 0)));
  return m;
}

describe('selection modes', () => {
  const a = rectSelection(W, H, { x: 0, y: 0, w: 4, h: 4 });
  const b = () => rectMask(W, H, { x: 2, y: 2, w: 4, h: 3 });

  it('replace / add / subtract / intersect', () => {
    expect(rows(combineSelection(a, b(), W, H, 'replace').mask)).toEqual([
      '........',
      '........',
      '..####..',
      '..####..',
      '..####..',
      '........',
    ]);
    expect(rows(combineSelection(a, b(), W, H, 'add').mask)).toEqual([
      '####....',
      '####....',
      '######..',
      '######..',
      '..####..',
      '........',
    ]);
    expect(rows(combineSelection(a, b(), W, H, 'subtract').mask)).toEqual([
      '####....',
      '####....',
      '##......',
      '##......',
      '........',
      '........',
    ]);
    const i = combineSelection(a, b(), W, H, 'intersect');
    expect(i.bounds).toEqual({ x: 2, y: 2, w: 2, h: 2 });
  });

  it('treats no selection as nothing selected and never changes the previous mask', () => {
    expect(combineSelection(noSelection(), b(), W, H, 'add').bounds.w).toBe(4);
    expect(combineSelection(noSelection(), b(), W, H, 'subtract').mask).toBeNull();
    expect(combineSelection(noSelection(), b(), W, H, 'intersect').mask).toBeNull();
    const before = a.mask!.slice();
    combineSelection(a, b(), W, H, 'subtract');
    expect(a.mask).toEqual(before);
  });
});

describe('selection shapes', () => {
  it('ellipse fills the ellipse tool footprint', () => {
    expect(rows(ellipseMask(W, H, { x: 1, y: 0, w: 5, h: 5 }))).toEqual([
      '..###...',
      '.#####..',
      '.#####..',
      '.#####..',
      '..###...',
      '........',
    ]);
  });

  it('polygon includes its outline, so a 1 px line is selected', () => {
    const tri = polygonMask(W, H, [0, 6, 0], [0, 0, 5], 3);
    expect(tri[0]).toBe(1);
    expect(tri[5 * W]).toBe(1);
    expect(tri[5 * W + 7]).toBe(0);
    const line = polygonMask(W, H, [1, 5], [1, 1], 2);
    expect(rows(line)[1]).toBe('.#####..');
  });

  it('clips shapes that leave the canvas', () => {
    const m = polygonMask(W, H, [-5, 20, 20, -5], [-5, -5, 20, 20], 4);
    expect(m.every((v) => v === 1)).toBe(true);
  });
});

describe('magic wand and select by color', () => {
  const r = packRgba(255, 0, 0, 255);
  const r2 = packRgba(250, 0, 0, 255);
  const g = packRgba(0, 255, 0, 255);
  const px = new Uint32Array([r, r, g, r, r2, g, g, g, r2]); // 3x3

  it('contiguous vs global, with tolerance', () => {
    expect(
      rows(
        magicWandMask(px, 3, 3, 0, 0, { contiguous: true, tolerance: 0, connectivity: 4 }),
        3,
        3,
      ),
    ).toEqual(['##.', '#..', '...']);
    expect(
      rows(
        magicWandMask(px, 3, 3, 0, 0, { contiguous: true, tolerance: 10, connectivity: 4 }),
        3,
        3,
      ),
    ).toEqual(['##.', '##.', '...']);
    expect(
      rows(
        magicWandMask(px, 3, 3, 0, 0, { contiguous: false, tolerance: 10, connectivity: 4 }),
        3,
        3,
      ),
    ).toEqual(['##.', '##.', '..#']);
    expect(
      magicWandMask(px, 3, 3, 9, 0, { contiguous: true, tolerance: 0, connectivity: 4 }),
    ).toBeNull();
  });

  it('exact color across several images is their union', () => {
    const other = new Uint32Array(9).fill(g);
    other[8] = r;
    expect(rows(colorMask([px, other], 3, 3, r, 0), 3, 3)).toEqual(['##.', '#..', '..#']);
    expect(rows(colorMask([px], 3, 3, r, 5), 3, 3)).toEqual(['##.', '##.', '..#']);
  });

  it('layer content = any alpha', () => {
    expect([...contentMask(new Uint32Array([0, packRgba(1, 2, 3, 1), 0x00ffffff]))]).toEqual([
      0, 1, 0,
    ]);
  });
});

describe('invert / expand / contract / border', () => {
  it('invert: none -> all, all -> none', () => {
    expect(invertSelection(noSelection(), W, H).bounds).toEqual({ x: 0, y: 0, w: W, h: H });
    expect(invertSelection(selectAll(W, H), W, H).mask).toBeNull();
  });

  const dot = () =>
    selectionFromMask(
      fromRows(['.......', '.......', '.......', '...#...', '.......', '.......', '.......']),
      7,
      7,
    );

  it('expand square vs circle', () => {
    expect(rows(expandSelection(dot(), 7, 7, 2, 'square').mask, 7, 7)).toEqual([
      '.......',
      '.#####.',
      '.#####.',
      '.#####.',
      '.#####.',
      '.#####.',
      '.......',
    ]);
    expect(rows(expandSelection(dot(), 7, 7, 2, 'circle').mask, 7, 7)).toEqual([
      '.......',
      '...#...',
      '..###..',
      '.#####.',
      '..###..',
      '...#...',
      '.......',
    ]);
  });

  it('contract treats the canvas edge as outside', () => {
    const c = contractSelection(selectAll(W, H), W, H, 1);
    expect(c.bounds).toEqual({ x: 1, y: 1, w: W - 2, h: H - 2 });
    expect(contractSelection(selectAll(W, H), W, H, 3).mask).toBeNull();
    const circ = contractSelection(selectAll(7, 7), 7, 7, 2, 'circle');
    expect(circ.bounds).toEqual({ x: 2, y: 2, w: 3, h: 3 });
  });

  it('border is a ring inside the old edge', () => {
    const s = rectSelection(W, H, { x: 1, y: 0, w: 6, h: 6 });
    expect(rows(borderSelection(s, W, H, 2).mask)).toEqual([
      '.######.',
      '.######.',
      '.##..##.',
      '.##..##.',
      '.######.',
      '.######.',
    ]);
  });
});
