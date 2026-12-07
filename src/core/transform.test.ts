import { describe, expect, it } from 'vitest';
import { fromAscii, toAscii } from '../test/ascii';
import rotsprite30 from './fixtures/rotsprite-32x32-30deg.txt?raw';
import perspectiveFixture from './fixtures/perspective-32x32.txt?raw';
import meshFixture from './fixtures/meshwarp-32x32.txt?raw';
import {
  affineMatrix,
  applyAffine,
  applyMap,
  bendMesh,
  cleanupTransformed,
  homography,
  identityParams,
  invBilinear,
  regularMesh,
  rotateFlip,
  rotspriteUpscale,
  scale2xPositions,
  transformMap,
  type AffineParams,
  type MapSource,
  type TransformParams,
} from './transform';

/** 32x32 test sprite: outlined body, red fill, white highlight, green and blue details. */
export const SPRITE_32 = [
  '................................',
  '...........########.............',
  '.........##rrrrrrrr##...........',
  '........#rrrrrrrrrrrr#..........',
  '.......#rrwwrrrrrrrrrr#.........',
  '......#rrwwwrrrrrrrrrrr#........',
  '......#rrwwrrrrrrrrrrrr#........',
  '.....#rrrrrrrrrrrrrrrrrr#.......',
  '.....#rrrr###rrrrr###rrr#.......',
  '.....#rrrr#b#rrrrr#b#rrr#.......',
  '.....#rrrr###rrrrr###rrr#.......',
  '.....#rrrrrrrrrrrrrrrrrr#.......',
  '.....#rrrrrrrrrrrrrrrrrr#.......',
  '.....#rrrr#rrrrrrrr#rrrr#.......',
  '.....#rrrrr########rrrrr#.......',
  '......#rrrrrrrrrrrrrrrr#........',
  '......#rrrrrrrrrrrrrrrr#........',
  '.......#rrrrrrrrrrrrrr#.........',
  '........##rrrrrrrrrr##..........',
  '..........##########............',
  '..........#gggggggg#............',
  '.........#gggggggggg#...........',
  '........#gggggggggggg#..........',
  '.......#ggg#gggggg#ggg#.........',
  '.......#gg#.#gggg#.#gg#.........',
  '.......####.#gggg#.####.........',
  '............#g##g#..............',
  '...........#bb##bb#.............',
  '...........#bb#.#bb#............',
  '...........####.####............',
  '................................',
  '................................',
];

function source(rows: string[]): MapSource & { pixels: Uint32Array } {
  const img = fromAscii(rows);
  const mask = new Uint8Array(img.pixels.length).fill(1);
  return { w: img.width, h: img.height, mask, pixels: img.pixels };
}

/** Renders `p` (sprite coords) into a w x h canvas as ASCII rows. */
function render(p: TransformParams, src: ReturnType<typeof source>, w: number, h: number) {
  const map = transformMap(p, src);
  const vals = applyMap(map, src.pixels, new Uint32Array(map.pos.length));
  const out = fromAscii(Array.from({ length: h }, () => '.'.repeat(w)));
  for (let y = 0; y < map.rect.h; y++) {
    for (let x = 0; x < map.rect.w; x++) {
      const X = map.rect.x + x;
      const Y = map.rect.y + y;
      if (X < 0 || Y < 0 || X >= w || Y >= h || map.pos[y * map.rect.w + x]! < 0) continue;
      out.pixels[Y * w + X] = vals[y * map.rect.w + x]!;
    }
  }
  return toAscii(out);
}

const small = ['rg.', 'bw#'];
const at = (r: { x: number; y: number; w: number; h: number }): AffineParams => identityParams(r);

describe('affine transforms (nearest)', () => {
  it('identity and translation copy exactly', () => {
    const s = source(small);
    expect(render(at({ x: 0, y: 0, w: 3, h: 2 }), s, 3, 2)).toEqual(small);
    expect(render(at({ x: 1, y: 1, w: 3, h: 2 }), s, 4, 3)).toEqual(['....', '.rg.', '.bw#']);
  });

  it('flip by negative scale, quarter turns are exact', () => {
    const s = source(small);
    const p = at({ x: 0, y: 0, w: 3, h: 2 });
    expect(render({ ...p, sx: -1 }, s, 3, 2)).toEqual(['.gr', '#wb']);
    expect(render({ ...p, sy: -1 }, s, 3, 2)).toEqual(['bw#', 'rg.']);
    // 90° clockwise about the centre (1.5, 1): result is 2 wide, 3 high at (0.5..2.5, -0.5..2.5).
    const sq = source(['rg', 'bw']);
    const q = at({ x: 0, y: 0, w: 2, h: 2 });
    expect(render({ ...q, angle: 90 }, sq, 2, 2)).toEqual(['br', 'wg']);
    expect(render({ ...q, angle: 180 }, sq, 2, 2)).toEqual(['wb', 'gr']);
  });

  it('integer scale repeats pixels (nearest-neighbour)', () => {
    const s = source(['rg']);
    const p: AffineParams = { ...at({ x: 0, y: 0, w: 2, h: 1 }), cx: 2, cy: 1, sx: 2, sy: 2 };
    expect(render(p, s, 4, 2)).toEqual(['rrgg', 'rrgg']);
  });

  it('matrix and inverse agree; skew shears rows', () => {
    const m = affineMatrix({ ...at({ x: 0, y: 0, w: 4, h: 4 }), angle: 30, skewX: 10 }, 4, 4);
    const c = applyAffine(m, 2, 2);
    expect(c.x).toBeCloseTo(2);
    expect(c.y).toBeCloseTo(2);
    const s = source(['rrrr', 'gggg', 'bbbb', 'wwww']);
    const out = render({ ...at({ x: 2, y: 0, w: 4, h: 4 }), skewX: 45 }, s, 8, 4);
    // Top row shifts left, bottom row right, by about 1.5 px each.
    expect(out[0]!.indexOf('r')).toBeLessThan(out[3]!.indexOf('w'));
    expect(out.join('')).not.toMatch(/[^rgbw.]/);
  });
});

describe('RotSprite', () => {
  it('Scale2x follows the reference rules', () => {
    // A diagonal of 'r' on '.' (edges clamped): worked out by hand from the four rules.
    const px = fromAscii(['r.', '.r']).pixels;
    const pos = scale2xPositions(Int32Array.from([0, 1, 2, 3]), 2, 2, (p) => px[p]!);
    const vals = Array.from(pos, (p) => (px[p] === 0 ? '.' : 'r'));
    expect(vals.join('')).toBe('rr..' + 'r.r.' + '.r.r' + '..rr');
  });

  it('only uses source colors and keeps unrotated images exact', () => {
    const s = source(SPRITE_32);
    const up8 = rotspriteUpscale(s.pixels, s.mask, 32, 32);
    expect(up8.length).toBe(256 * 256);
    const ident = render(at({ x: 0, y: 0, w: 32, h: 32 }), { ...s, up8 }, 32, 32);
    expect(ident).toEqual(SPRITE_32);
    const out = render({ ...at({ x: 0, y: 0, w: 32, h: 32 }), angle: 30 }, { ...s, up8 }, 32, 32);
    expect(out.join('')).not.toContain('?');
  });

  it('rotating the 32x32 test sprite by 30° matches the stored fixture', () => {
    const s = source(SPRITE_32);
    const up8 = rotspriteUpscale(s.pixels, s.mask, 32, 32);
    const out = render({ ...at({ x: 0, y: 0, w: 32, h: 32 }), angle: 30 }, { ...s, up8 }, 32, 32);
    expect(out.join('\n')).toBe(rotsprite30.trim());
  });
});

describe('perspective, mesh warp and bend', () => {
  it('homography maps the corners', () => {
    const from = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    const to = [
      { x: 1, y: 0 },
      { x: 3, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    const H = homography(from, to)!;
    const map = (x: number, y: number) => {
      const z = H[6]! * x + H[7]! * y + H[8]!;
      return [(H[0]! * x + H[1]! * y + H[2]!) / z, (H[3]! * x + H[4]! * y + H[5]!) / z];
    };
    expect(map(4, 0)[0]).toBeCloseTo(3);
    expect(map(0, 4)[1]).toBeCloseTo(4);
  });

  it('a perspective with the original corners is the identity', () => {
    const s = source(small);
    const p: TransformParams = {
      kind: 'perspective',
      corners: [
        { x: 0, y: 0 },
        { x: 3, y: 0 },
        { x: 3, y: 2 },
        { x: 0, y: 2 },
      ],
    };
    expect(render(p, s, 3, 2)).toEqual(small);
    // Pulling the top corners in makes a trapezoid: the top row gets narrower.
    const sq = source(Array.from({ length: 8 }, () => 'rrrrrrrr'));
    const t = render(
      {
        kind: 'perspective',
        corners: [
          { x: 2, y: 0 },
          { x: 6, y: 0 },
          { x: 8, y: 8 },
          { x: 0, y: 8 },
        ],
      },
      sq,
      8,
      8,
    );
    expect(t[0]).toBe('..rrrr..');
    expect(t[7]).toBe('rrrrrrrr');
  });

  it('perspective and mesh warp of the 32x32 test sprite match their stored fixtures', () => {
    const s = source(SPRITE_32);
    const persp = render(
      {
        kind: 'perspective',
        corners: [
          { x: 8, y: 2 },
          { x: 24, y: 2 },
          { x: 31, y: 30 },
          { x: 1, y: 30 },
        ],
      },
      s,
      32,
      32,
    );
    expect(persp.join('\n')).toBe(perspectiveFixture.trim());
    const m = regularMesh({ x: 0, y: 0, w: 32, h: 32 }, 3, 3);
    m.pts[1] = { x: 16, y: 6 };
    m.pts[4] = { x: 20, y: 14 };
    m.pts[7] = { x: 14, y: 30 };
    expect(render(m, s, 32, 32).join('\n')).toBe(meshFixture.trim());
  });

  it('inverse bilinear round-trips', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 10, y: 1 };
    const c = { x: 12, y: 9 };
    const d = { x: -1, y: 8 };
    const st = { x: 0, y: 0 };
    for (const [s, t] of [
      [0.25, 0.5],
      [0.9, 0.1],
      [0, 0],
      [1, 1],
    ] as const) {
      const px = a.x + (b.x - a.x) * s + (d.x - a.x) * t + (a.x - b.x + c.x - d.x) * s * t;
      const py = a.y + (b.y - a.y) * s + (d.y - a.y) * t + (a.y - b.y + c.y - d.y) * s * t;
      expect(invBilinear(px, py, a, b, c, d, st)).toBe(true);
      expect(st.x).toBeCloseTo(s);
      expect(st.y).toBeCloseTo(t);
    }
    expect(invBilinear(50, 50, a, b, c, d, st)).toBe(false);
  });

  it('an undeformed mesh and a zero bend are the identity; a bend curves the rows', () => {
    const s = source(SPRITE_32);
    const r = { x: 0, y: 0, w: 32, h: 32 };
    expect(render(regularMesh(r, 3, 3), s, 32, 32)).toEqual(SPRITE_32);
    expect(render(regularMesh(r, 4, 4), s, 32, 32)).toEqual(SPRITE_32);
    expect(render(bendMesh(r, 0), s, 32, 32)).toEqual(SPRITE_32);
    const line = source(['.'.repeat(16), 'r'.repeat(16), '.'.repeat(16)]);
    const bent = render(bendMesh({ x: 0, y: 8, w: 16, h: 3 }, 40), line, 16, 16);
    const rowOf = (x: number) => bent.findIndex((row) => row[x] === 'r');
    expect(rowOf(8)).toBe(9);
    expect(rowOf(0)).toBeGreaterThan(rowOf(8)); // ends bend down
    expect(rowOf(15)).toBeGreaterThan(rowOf(8));
  });

  it('a dragged mesh point moves that part of the image', () => {
    const s = source(Array.from({ length: 8 }, () => 'rrrrrrrr'));
    const m = regularMesh({ x: 0, y: 0, w: 8, h: 8 }, 3, 3);
    m.pts[4] = { x: 6, y: 6 }; // centre point pulled to the bottom right
    const out = render(m, s, 10, 10);
    expect(out.join('')).toContain('r');
    expect(out[7]![7]).toBe('r');
  });
});

describe('cleanup and exact flips', () => {
  it('removes stray pixels and L-corner doubles of colors that had none in the source', () => {
    const src = fromAscii(['rr..', '..rr', '....', '.g..']);
    // Output: a stray 'r' and an L-corner in an 'r' line; the 'g' dot existed in the source.
    const out = fromAscii(['r...', '....', '.rr.', '..r.', '....', 'g...']);
    const pos = new Int32Array(out.pixels.length).fill(0);
    const n = cleanupTransformed(out.pixels, pos, 4, 6, src.pixels, 4, 4);
    expect(toAscii(out)).toEqual(['....', '....', '.r..', '..r.', '....', 'g...']);
    expect(n).toBe(2);
  });

  it('rotateFlip is exact', () => {
    const px = fromAscii(small).pixels;
    const mk = (n: number) => new Uint32Array(n);
    const cw = rotateFlip(px, 3, 2, 'cw', mk);
    const img = { width: 2, height: 3, pixels: cw };
    expect(toAscii(img)).toEqual(['br', 'wg', '#.']);
    const back = rotateFlip(cw, 2, 3, 'ccw', mk);
    expect(Array.from(back)).toEqual(Array.from(px));
    expect(toAscii({ width: 3, height: 2, pixels: rotateFlip(px, 3, 2, '180', mk) })).toEqual([
      '#wb',
      '.gr',
    ]);
  });
});
