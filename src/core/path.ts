import { bresenhamLine } from './line';

/**
 * A growable list of pixel points (a stroke path). Consecutive duplicates are dropped.
 * Storage grows by doubling, so pushing is amortised O(1) and allocates only rarely.
 */
export class PathBuffer {
  xs: Int32Array;
  ys: Int32Array;
  n = 0;

  constructor(capacity = 256) {
    this.xs = new Int32Array(capacity);
    this.ys = new Int32Array(capacity);
  }

  reset(): void {
    this.n = 0;
  }

  /** Appends (x, y) unless it equals the last point. Returns true if appended. */
  push(x: number, y: number): boolean {
    const n = this.n;
    if (n > 0 && this.xs[n - 1] === x && this.ys[n - 1] === y) return false;
    if (n === this.xs.length) {
      const xs = new Int32Array(n * 2);
      const ys = new Int32Array(n * 2);
      xs.set(this.xs);
      ys.set(this.ys);
      this.xs = xs;
      this.ys = ys;
    }
    this.xs[n] = x;
    this.ys[n] = y;
    this.n = n + 1;
    return true;
  }

  private readonly pushFn = (x: number, y: number) => {
    this.push(x, y);
  };

  /** Bresenham line from the last point (or a single point if empty) to (x, y). */
  lineTo(x: number, y: number): void {
    if (this.n === 0) this.push(x, y);
    else bresenhamLine(this.xs[this.n - 1]!, this.ys[this.n - 1]!, x, y, this.pushFn);
  }

  /** Removes point i (shifts the rest down). */
  removeAt(i: number): void {
    this.xs.copyWithin(i, i + 1, this.n);
    this.ys.copyWithin(i, i + 1, this.n);
    this.n--;
  }

  copyFrom(o: PathBuffer): void {
    this.n = 0;
    for (let i = 0; i < o.n; i++) this.push(o.xs[i]!, o.ys[i]!);
  }

  toArray(): [number, number][] {
    const out: [number, number][] = [];
    for (let i = 0; i < this.n; i++) out.push([this.xs[i]!, this.ys[i]!]);
    return out;
  }
}
