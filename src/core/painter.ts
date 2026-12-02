import type { Brush } from './brush';
import type { Rgba } from './color';
import type { PixelImage } from './image';
import { applyInk, type InkMode } from './ink';
import { emptyRect, unionInto, type Rect } from './rect';

/**
 * Writes tool pixels into an image with an ink mode, clipped to the canvas and the selection
 * mask (pixels where mask is 0 are never touched). Every pixel's new value is computed from
 * `base` (the image at stroke start), so painting a pixel twice in one stroke gives the same
 * result as once: no double blending or double shading. Allocates nothing while painting.
 */
export class Painter {
  image: PixelImage | null = null;
  private base: Uint32Array = new Uint32Array(0);
  mask: Uint8Array | null = null;
  color: Rgba = 0;
  ink: InkMode = 'simple';
  ramp: readonly Rgba[] = [];
  dir: 1 | -1 = 1;
  /** Area touched since the last takeDirty(). */
  readonly dirty: Rect = emptyRect();
  /** Per-pixel paint count, so unplot() keeps pixels painted again later in the stroke. */
  private counts = new Uint16Array(0);
  private tracking = false;

  begin(
    image: PixelImage,
    base: Uint32Array,
    mask: Uint8Array | null,
    color: Rgba,
    ink: InkMode,
    ramp: readonly Rgba[],
    dir: 1 | -1,
    trackCounts = false,
  ): void {
    this.image = image;
    this.base = base;
    this.mask = mask;
    this.color = color;
    this.ink = ink;
    this.ramp = ramp;
    this.dir = dir;
    this.tracking = trackCounts;
    if (trackCounts) {
      if (this.counts.length !== image.pixels.length) {
        this.counts = new Uint16Array(image.pixels.length);
      } else {
        this.counts.fill(0);
      }
    }
    this.resetDirty();
  }

  resetDirty(): void {
    const d = this.dirty;
    d.x = d.y = d.w = d.h = 0;
  }

  /** Clears the paint counts (after the touched pixels were restored from base). */
  resetCounts(): void {
    if (this.tracking) this.counts.fill(0);
  }

  private write(i: number): void {
    const { pixels } = this.image!;
    pixels[i] = applyInk(this.base[i]!, this.color, this.ink, this.ramp, this.dir);
    if (this.tracking && this.counts[i]! < 0xffff) this.counts[i]!++;
  }

  /** One pixel. */
  plot(x: number, y: number): void {
    const img = this.image!;
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
    const i = y * img.width + x;
    if (this.mask !== null && this.mask[i] === 0) return;
    this.write(i);
    unionInto(this.dirty, x, y, 1, 1);
  }

  /** Undoes one plot() of (x, y): back to its stroke-start value once no other plot covers it. */
  unplot(x: number, y: number): void {
    const img = this.image!;
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
    const i = y * img.width + x;
    if (this.mask !== null && this.mask[i] === 0) return;
    if (this.tracking) {
      if (this.counts[i]! > 0) this.counts[i]!--;
      if (this.counts[i]! > 0) return;
    }
    img.pixels[i] = this.base[i]!;
    unionInto(this.dirty, x, y, 1, 1);
  }

  /** The brush centred on (cx, cy) (hot spot = brush.offset). */
  stamp(cx: number, cy: number, brush: Brush): void {
    if (brush.span === 1) {
      this.plot(cx, cy);
      return;
    }
    const { width, height } = this.image!;
    const n = brush.span;
    const left = cx - brush.offset;
    const top = cy - brush.offset;
    const x0 = Math.max(0, left);
    const y0 = Math.max(0, top);
    const x1 = Math.min(width, left + n);
    const y1 = Math.min(height, top + n);
    if (x0 >= x1 || y0 >= y1) return;
    const bm = brush.mask;
    const mask = this.mask;
    for (let y = y0; y < y1; y++) {
      const row = y * width;
      const brow = (y - top) * n - left;
      for (let x = x0; x < x1; x++) {
        if (bm[brow + x] === 0) continue;
        const i = row + x;
        if (mask !== null && mask[i] === 0) continue;
        this.write(i);
      }
    }
    unionInto(this.dirty, x0, y0, x1 - x0, y1 - y0);
  }

  /** Horizontal run xa..xb (inclusive) on row y. */
  span(y: number, xa: number, xb: number): void {
    const { width, height } = this.image!;
    if (y < 0 || y >= height) return;
    const x0 = Math.max(0, xa);
    const x1 = Math.min(width - 1, xb);
    if (x0 > x1) return;
    const row = y * width;
    const mask = this.mask;
    for (let x = x0; x <= x1; x++) {
      const i = row + x;
      if (mask !== null && mask[i] === 0) continue;
      this.write(i);
    }
    unionInto(this.dirty, x0, y, x1 - x0 + 1, 1);
  }

  /** Every pixel where `region` (image-sized) is non-zero, inside `bounds`. */
  region(region: Uint8Array, bounds: Rect): void {
    const { width } = this.image!;
    const mask = this.mask;
    for (let y = bounds.y; y < bounds.y + bounds.h; y++) {
      const row = y * width;
      for (let x = bounds.x; x < bounds.x + bounds.w; x++) {
        const i = row + x;
        if (region[i] === 0 || (mask !== null && mask[i] === 0)) continue;
        this.write(i);
      }
    }
    unionInto(this.dirty, bounds.x, bounds.y, bounds.w, bounds.h);
  }
}
