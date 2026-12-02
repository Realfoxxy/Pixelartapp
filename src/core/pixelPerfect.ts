import { PathBuffer } from './path';

/**
 * Pixel-perfect stroke cleanup (own implementation of the well-known "remove L-corners" rule
 * for 1 px pixel-art lines, plus an optional staircase evening pass).
 */

/** True if b is the corner of an "L": orthogonally next to a and c, while a and c touch diagonally. */
export function isLCorner(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  return (
    Math.abs(ax - bx) + Math.abs(ay - by) === 1 &&
    Math.abs(bx - cx) + Math.abs(by - cy) === 1 &&
    Math.abs(ax - cx) === 1 &&
    Math.abs(ay - cy) === 1
  );
}

/** True if the last three points of `p` form an L (the middle one is the double). */
export function tailIsLCorner(p: PathBuffer): boolean {
  const n = p.n;
  if (n < 3) return false;
  const { xs, ys } = p;
  return isLCorner(xs[n - 3]!, ys[n - 3]!, xs[n - 2]!, ys[n - 2]!, xs[n - 1]!, ys[n - 1]!);
}

/** Removes every L-corner point from an 8-connected path, in place. */
export function removeLCorners(p: PathBuffer): void {
  const { xs, ys } = p;
  let w = 0;
  for (let i = 0; i < p.n; i++) {
    xs[w] = xs[i]!;
    ys[w] = ys[i]!;
    if (w >= 2 && isLCorner(xs[w - 2]!, ys[w - 2]!, xs[w - 1]!, ys[w - 1]!, xs[w]!, ys[w]!)) {
      xs[w - 1] = xs[w]!;
      ys[w - 1] = ys[w]!;
    } else {
      w++;
    }
  }
  p.n = w;
}

/**
 * Line from a to b whose steps are spread evenly: along the longer axis, pixel i sits at minor
 * offset floor(i * M / L) (L, M = pixel counts along the two axes). Unlike Bresenham, the end
 * runs are not halved: 12 x 4 px gives runs 3, 3, 3, 3, the even pixel-art staircase.
 */
export function evenLine(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  plot: (x: number, y: number) => void,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const xMajor = Math.abs(dx) >= Math.abs(dy);
  const L = (xMajor ? Math.abs(dx) : Math.abs(dy)) + 1;
  const M = (xMajor ? Math.abs(dy) : Math.abs(dx)) + 1;
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  for (let i = 0; i < L; i++) {
    const m = Math.floor((i * M) / L);
    if (xMajor) plot(ax + i * sx, ay + m * sy);
    else plot(ax + m * sx, ay + i * sy);
  }
}

/** Max distance (px) of a staircase's pixels from its straight chord for it to be evened. */
export const STAIRCASE_TOLERANCE = 1;

let runDir = new Int32Array(64);
let runLen = new Int32Array(64);
let runStart = new Int32Array(64);

const dirCode = (dx: number, dy: number) => (dx + 1) * 3 + (dy + 1);
const dirX = (d: number) => Math.floor(d / 3) - 1;
const dirY = (d: number) => (d % 3) - 1;
/** One orthogonal and one diagonal step that share a direction (e.g. right and down-right). */
const adjacentDirs = (a: number, b: number) =>
  Math.abs(dirX(a) - dirX(b)) + Math.abs(dirY(a) - dirY(b)) === 1;

/**
 * Staircase evening: where a path is a nearly straight staircase (steps in only two
 * neighbouring directions, every pixel within STAIRCASE_TOLERANCE of the straight chord), that
 * section is redrawn with evenLine() so its steps become even. Curves are split into such
 * sections greedily, so their overall shape is kept within the tolerance. The input must be an
 * 8-connected path without duplicates; `out` receives the result (L-corners removed).
 */
export function evenStaircase(p: PathBuffer, out: PathBuffer): void {
  out.reset();
  const n = p.n;
  const { xs, ys } = p;
  if (n < 3) {
    out.copyFrom(p);
    return;
  }
  if (runDir.length < n) {
    runDir = new Int32Array(n * 2);
    runLen = new Int32Array(n * 2);
    runStart = new Int32Array(n * 2);
  }
  let runs = 0;
  for (let i = 0; i < n - 1; i++) {
    const d = dirCode(xs[i + 1]! - xs[i]!, ys[i + 1]! - ys[i]!);
    if (runs > 0 && runDir[runs - 1] === d) {
      runLen[runs - 1]!++;
    } else {
      runDir[runs] = d;
      runLen[runs] = 1;
      runStart[runs] = i;
      runs++;
    }
  }
  const push = (x: number, y: number) => {
    out.push(x, y);
  };
  const emit = (first: number, last: number) => {
    // Window of runs [first, last]: points runStart[first] .. end of run `last`.
    const a = runStart[first]!;
    const b = runStart[last]! + runLen[last]!;
    if (last - first >= 2) evenLine(xs[a]!, ys[a]!, xs[b]!, ys[b]!, push);
    else for (let i = a; i <= b; i++) out.push(xs[i]!, ys[i]!);
  };
  /** Every point of runs [first, last] lies within the tolerance of their chord. */
  const nearlyStraight = (first: number, last: number) => {
    const a = runStart[first]!;
    const b = runStart[last]! + runLen[last]!;
    const ax = xs[a]!;
    const ay = ys[a]!;
    const dx = xs[b]! - ax;
    const dy = ys[b]! - ay;
    const limit = STAIRCASE_TOLERANCE * STAIRCASE_TOLERANCE * (dx * dx + dy * dy);
    for (let i = a + 1; i < b; i++) {
      const c = dx * (ys[i]! - ay) - dy * (xs[i]! - ax);
      if (c * c > limit) return false;
    }
    return true;
  };
  // Greedy windows of runs; consecutive windows share one point (deduplicated by push).
  let first = 0;
  while (first < runs) {
    let last = first;
    while (last + 1 < runs) {
      const j = last + 1;
      const family =
        j - first === 1 ? adjacentDirs(runDir[first]!, runDir[j]!) : runDir[j] === runDir[j - 2];
      if (!family || !nearlyStraight(first, j)) break;
      last = j;
    }
    emit(first, last);
    first = last + 1;
  }
  removeLCorners(out);
}
