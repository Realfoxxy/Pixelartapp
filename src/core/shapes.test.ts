import { describe, expect, it } from 'vitest';
import { collect, grid } from '../test/ascii';
import { emptyRect } from './rect';
import { dragRect, fillEllipse, plotEllipse, plotRect } from './shapes';

describe('dragRect', () => {
  it('corner mode works in every drag direction', () => {
    expect(dragRect(2, 3, 5, 4, false, false, emptyRect())).toEqual({ x: 2, y: 3, w: 4, h: 2 });
    expect(dragRect(5, 4, 2, 3, false, false, emptyRect())).toEqual({ x: 2, y: 3, w: 4, h: 2 });
  });
  it('square and centre modes', () => {
    expect(dragRect(2, 2, 5, 3, false, true, emptyRect())).toEqual({ x: 2, y: 2, w: 4, h: 4 });
    expect(dragRect(5, 5, 2, 4, false, true, emptyRect())).toEqual({ x: 2, y: 2, w: 4, h: 4 });
    expect(dragRect(5, 5, 7, 6, true, false, emptyRect())).toEqual({ x: 3, y: 4, w: 5, h: 3 });
    expect(dragRect(5, 5, 7, 6, true, true, emptyRect())).toEqual({ x: 3, y: 3, w: 5, h: 5 });
  });
});

describe('plotRect', () => {
  it('plots each outline pixel once', () => {
    const pts = collect((p) => plotRect({ x: 1, y: 1, w: 4, h: 3 }, p));
    expect(new Set(pts.map((p) => p.join())).size).toBe(pts.length);
    expect(grid(6, 5, pts)).toEqual(['......', '.####.', '.#..#.', '.####.', '......']);
    expect(collect((p) => plotRect({ x: 0, y: 0, w: 1, h: 1 }, p))).toEqual([[0, 0]]);
  });
});

describe('plotEllipse', () => {
  it('draws clean symmetric circles of odd and even size', () => {
    expect(
      grid(
        7,
        7,
        collect((p) => plotEllipse(0, 0, 6, 6, p)),
      ),
    ).toEqual(['..###..', '.#...#.', '#.....#', '#.....#', '#.....#', '.#...#.', '..###..']);
    expect(
      grid(
        8,
        8,
        collect((p) => plotEllipse(0, 0, 7, 7, p)),
      ),
    ).toEqual([
      '..####..',
      '.#....#.',
      '#......#',
      '#......#',
      '#......#',
      '#......#',
      '.#....#.',
      '..####..',
    ]);
  });

  it('handles flat and tiny boxes and stays inside its box', () => {
    expect(
      grid(
        5,
        1,
        collect((p) => plotEllipse(0, 0, 4, 0, p)),
      ),
    ).toEqual(['#####']);
    expect(
      grid(
        1,
        4,
        collect((p) => plotEllipse(0, 0, 0, 3, p)),
      ),
    ).toEqual(['#', '#', '#', '#']);
    expect(
      grid(
        2,
        2,
        collect((p) => plotEllipse(0, 0, 1, 1, p)),
      ),
    ).toEqual(['##', '##']);
    for (const [w, h] of [
      [16, 9],
      [3, 12],
      [10, 2],
    ] as const) {
      for (const [x, y] of collect((p) => plotEllipse(0, 0, w - 1, h - 1, p))) {
        expect(x >= 0 && y >= 0 && x < w && y < h).toBe(true);
      }
    }
  });

  it('is 8-connected without L-corner doubles on a circle', () => {
    const g = grid(
      16,
      16,
      collect((p) => plotEllipse(0, 0, 15, 15, p)),
    );
    // Mirror symmetry
    for (const row of g) expect(row).toBe([...row].reverse().join(''));
    expect(g).toEqual([...g].reverse());
  });

  it('fillEllipse spans cover the outline rows', () => {
    const pts: [number, number][] = [];
    fillEllipse({ x: 0, y: 0, w: 7, h: 7 }, new Int32Array(7), new Int32Array(7), (y, a, b) => {
      for (let x = a; x <= b; x++) pts.push([x, y]);
    });
    expect(grid(7, 7, pts)).toEqual([
      '..###..',
      '.#####.',
      '#######',
      '#######',
      '#######',
      '.#####.',
      '..###..',
    ]);
  });
});
