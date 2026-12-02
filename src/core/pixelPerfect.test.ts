import { describe, expect, it } from 'vitest';
import { grid } from '../test/ascii';
import { PathBuffer } from './path';
import { evenStaircase, isLCorner, removeLCorners } from './pixelPerfect';

const path = (pts: [number, number][]) => {
  const p = new PathBuffer(4);
  for (const [x, y] of pts) p.push(x, y);
  return p;
};
const isConnected = (pts: [number, number][]) =>
  pts.every(
    ([x, y], i) =>
      i === 0 || Math.max(Math.abs(x - pts[i - 1]![0]), Math.abs(y - pts[i - 1]![1])) === 1,
  );

describe('L-corner removal', () => {
  it('detects L corners only', () => {
    expect(isLCorner(0, 0, 1, 0, 1, 1)).toBe(true);
    expect(isLCorner(0, 0, 1, 0, 2, 0)).toBe(false);
    expect(isLCorner(0, 0, 1, 1, 2, 1)).toBe(false);
  });

  it('removes the doubles of a hand-drawn staircase', () => {
    const p = path([
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [2, 2],
      [3, 2],
    ]);
    removeLCorners(p);
    expect(p.toArray()).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 2],
    ]);
  });
});

describe('PathBuffer', () => {
  it('drops consecutive duplicates, grows, and joins with lines', () => {
    const p = new PathBuffer(2);
    p.lineTo(0, 0);
    p.lineTo(3, 0);
    p.lineTo(3, 0);
    p.push(3, 1);
    expect(p.toArray()).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [3, 1],
    ]);
    p.removeAt(1);
    expect(p.n).toBe(4);
  });
});

describe('staircase evening', () => {
  it('turns an uneven straight staircase into even steps', () => {
    // Runs 3,2,4,3 to the right, one step down between them (a shaky ~1:3 line).
    const pts: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (const run of [3, 2, 4, 3]) {
      for (let i = 0; i < run; i++) pts.push([x++, y]);
      y++;
    }
    const out = new PathBuffer();
    evenStaircase(path(pts), out);
    const res = out.toArray();
    expect(res[0]).toEqual([0, 0]);
    expect(res.at(-1)).toEqual(pts.at(-1));
    expect(isConnected(res)).toBe(true);
    // Every row (step) now has 3 pixels.
    const g = grid(12, 4, res);
    expect(g.map((r) => r.split('#').length - 1)).toEqual([3, 3, 3, 3]);
  });

  it('keeps a curve (step lengths growing) within one pixel of its shape', () => {
    const pts: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (const run of [1, 1, 2, 3, 5, 8]) {
      for (let i = 0; i < run; i++) pts.push([x++, y]);
      y++;
    }
    const out = new PathBuffer();
    evenStaircase(path(pts), out);
    const res = out.toArray();
    expect(isConnected(res)).toBe(true);
    expect(res.length).toBeGreaterThan(10);
    for (const [px, py] of res) {
      const d = Math.min(...pts.map(([qx, qy]) => Math.hypot(px - qx, py - qy)));
      expect(d).toBeLessThanOrEqual(1);
    }
  });

  it('leaves short paths and corners alone', () => {
    const out = new PathBuffer();
    const corner: [number, number][] = [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 1],
      [3, 2],
    ];
    evenStaircase(path(corner), out);
    expect(out.toArray()).toEqual(corner);
  });
});
