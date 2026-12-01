import { describe, expect, it } from 'vitest';
import { bresenhamLine } from './line';

function line(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const pts: [number, number][] = [];
  bresenhamLine(x0, y0, x1, y1, (x, y) => pts.push([x, y]));
  return pts;
}

describe('bresenhamLine', () => {
  it('plots a single point', () => {
    expect(line(3, 4, 3, 4)).toEqual([[3, 4]]);
  });

  it('plots horizontal, vertical and diagonal lines exactly', () => {
    expect(line(0, 0, 3, 0)).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
    expect(line(0, 2, 0, -1)).toEqual([
      [0, 2],
      [0, 1],
      [0, 0],
      [0, -1],
    ]);
    expect(line(0, 0, 3, 3)).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
  });

  it('plots the textbook shallow line', () => {
    expect(line(0, 0, 6, 2)).toEqual([
      [0, 0],
      [1, 0],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 2],
      [6, 2],
    ]);
  });

  it('is gap-free and hits both endpoints in every octant', () => {
    const ends = [
      [9, 2],
      [2, 9],
      [-2, 9],
      [-9, 2],
      [-9, -2],
      [-2, -9],
      [2, -9],
      [9, -2],
    ] as const;
    for (const [ex, ey] of ends) {
      const pts = line(0, 0, ex, ey);
      expect(pts[0]).toEqual([0, 0]);
      expect(pts.at(-1)).toEqual([ex, ey]);
      expect(pts).toHaveLength(Math.max(Math.abs(ex), Math.abs(ey)) + 1);
      for (let i = 1; i < pts.length; i++) {
        expect(Math.abs(pts[i]![0] - pts[i - 1]![0])).toBeLessThanOrEqual(1);
        expect(Math.abs(pts[i]![1] - pts[i - 1]![1])).toBeLessThanOrEqual(1);
      }
    }
  });
});
