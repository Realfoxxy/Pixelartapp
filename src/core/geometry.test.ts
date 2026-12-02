import { describe, expect, it } from 'vitest';
import { grid } from '../test/ascii';
import { cubicBezierPath } from './bezier';
import { snapLineEnd } from './line';
import { PathBuffer } from './path';
import { fillPolygon } from './polygon';
import { mulberry32, sprayDots } from './spray';
import { getBrush } from './brush';

describe('cubicBezierPath', () => {
  it('with control points on the chord equals a straight connected line', () => {
    const p = new PathBuffer();
    cubicBezierPath(0, 0, 3, 0, 6, 0, 9, 0, p);
    expect(p.toArray()).toEqual(Array.from({ length: 10 }, (_, i) => [i, 0]));
  });

  it('bends towards the control points, is 8-connected and ends exactly', () => {
    const p = new PathBuffer();
    cubicBezierPath(0, 15, 0, 0, 15, 0, 15, 15, p);
    const pts = p.toArray();
    expect(pts[0]).toEqual([0, 15]);
    expect(pts.at(-1)).toEqual([15, 15]);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!;
      const [bx, by] = pts[i]!;
      expect(Math.max(Math.abs(ax - bx), Math.abs(ay - by))).toBe(1);
    }
    expect(Math.min(...pts.map(([, y]) => y))).toBeLessThanOrEqual(4);
  });
});

describe('fillPolygon', () => {
  const fill = (xs: number[], ys: number[], h = 8) => {
    const pts: [number, number][] = [];
    fillPolygon(xs, ys, xs.length, h, new Float64Array(16), (y, a, b) => {
      for (let x = a; x <= b; x++) pts.push([x, y]);
    });
    return pts;
  };
  it('fills a triangle (interior incl. edges where they hit pixel centres)', () => {
    expect(grid(8, 8, fill([0, 6, 0], [0, 6, 6]))).toEqual([
      '#.......',
      '##......',
      '###.....',
      '####....',
      '#####...',
      '######..',
      '........',
      '........',
    ]);
  });
  it('fills a concave polygon with even-odd and clips rows to the canvas', () => {
    const g = grid(8, 4, fill([0, 7, 7, 4, 4, 0], [0, 0, 6, 6, 3, 3], 4));
    expect(g).toEqual(['########', '########', '########', '....####']);
  });
});

describe('snapLineEnd', () => {
  const snap = (x: number, y: number) => {
    const o = { x: 0, y: 0 };
    snapLineEnd(0, 0, x, y, o);
    return [o.x, o.y];
  };
  it('snaps to horizontal, vertical and 45°', () => {
    expect(snap(10, 1)).toEqual([10, 0]);
    expect(snap(-1, -9)).toEqual([0, -9]);
    expect(snap(7, 8)).toEqual([8, 8]);
  });
  it('snaps to exact 2:1 and 1:2 ratios', () => {
    expect(snap(9, 4)).toEqual([7, 3]);
    expect(snap(-4, 9)).toEqual([-3, 7]);
  });
  it('snaps to 15° steps', () => {
    const [x, y] = snap(20, 6); // ~16.7° -> 15°
    expect(Math.abs((Math.atan2(y!, x!) * 180) / Math.PI - 15)).toBeLessThan(1);
  });
});

describe('sprayDots', () => {
  it('stays inside the radius and is deterministic with a seed', () => {
    const a: [number, number][] = [];
    sprayDots(8, 8, 4, 500, mulberry32(1), (x, y) => a.push([x, y]));
    for (const [x, y] of a) expect((x - 8) ** 2 + (y - 8) ** 2).toBeLessThanOrEqual(16);
    expect(a.length).toBeGreaterThan(400);
    const b: [number, number][] = [];
    sprayDots(8, 8, 4, 500, mulberry32(1), (x, y) => b.push([x, y]));
    expect(b).toEqual(a);
  });
});

describe('line brush', () => {
  const rows = (size: number, angle: number) => {
    const b = getBrush(size, 'line', angle);
    const out: string[] = [];
    for (let y = 0; y < b.span; y++) {
      let r = '';
      for (let x = 0; x < b.span; x++) r += b.mask[y * b.span + x] ? '#' : '.';
      out.push(r);
    }
    return out;
  };
  it('draws a 1 px line through the centre at the angle', () => {
    expect(rows(5, 0)).toEqual(['.....', '.....', '#####', '.....', '.....']);
    expect(rows(5, 90)).toEqual(['..#..', '..#..', '..#..', '..#..', '..#..']);
    expect(rows(3, 45)).toEqual(['..#', '.#.', '#..']);
    expect(rows(3, 135)).toEqual(['#..', '.#.', '..#']);
    expect(getBrush(5, 'line', 180).angle).toBe(0);
    expect(getBrush(5, 'line', -45).angle).toBe(135);
  });
});
