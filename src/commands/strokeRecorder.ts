import { readRect, writeRect, type PixelImage } from '../core/image';
import { clipInto, emptyRect, isEmptyRect, unionInto, type Rect } from '../core/rect';
import { PixelDiffCommand } from './pixelDiff';

/**
 * Records a live edit (brush stroke) so it can become ONE undo step or be cancelled.
 * The snapshot buffer is allocated at begin() (pointerdown) and reused across strokes; nothing
 * is allocated while drawing.
 */
export class StrokeRecorder {
  private snapshot = new Uint32Array(0);
  private image: PixelImage | null = null;
  readonly dirty: Rect = emptyRect();

  /** The image as it was at begin() (valid while active). Tools compute ink from it. */
  get base(): Uint32Array {
    return this.snapshot;
  }

  get active(): boolean {
    return this.image !== null;
  }

  begin(image: PixelImage): void {
    if (this.snapshot.length !== image.pixels.length) {
      this.snapshot = new Uint32Array(image.pixels.length);
    }
    this.snapshot.set(image.pixels);
    this.image = image;
    this.dirty.x = this.dirty.y = this.dirty.w = this.dirty.h = 0;
  }

  /** Marks a region as touched. Called by tools while drawing. */
  touch(x: number, y: number, w: number, h: number): void {
    unionInto(this.dirty, x, y, w, h);
  }

  /**
   * Puts every pixel touched so far back to its state at begin(), but keeps recording: the
   * touched area stays in `dirty`, so the stroke is still one undo step. Allocates nothing.
   */
  restore(): void {
    const image = this.image;
    if (!image) return;
    const { width, height, pixels } = image;
    const x0 = Math.max(0, this.dirty.x);
    const y0 = Math.max(0, this.dirty.y);
    const x1 = Math.min(width, this.dirty.x + this.dirty.w);
    const y1 = Math.min(height, this.dirty.y + this.dirty.h);
    const snap = this.snapshot;
    for (let y = y0; y < y1; y++) {
      const row = y * width;
      for (let i = row + x0, end = row + x1; i < end; i++) pixels[i] = snap[i]!;
    }
  }

  /** Ends the stroke. Returns a diff command, or null if no pixel actually changed. */
  finish(label: string): PixelDiffCommand | null {
    const image = this.image;
    this.image = null;
    if (!image) return null;
    const rect = { ...this.dirty };
    clipInto(rect, image.width, image.height);
    if (isEmptyRect(rect)) return null;
    const before = readRect(this.snapshot, image.width, rect);
    const after = readRect(image.pixels, image.width, rect);
    let changed = false;
    for (let i = 0; i < before.length; i++) {
      if (before[i] !== after[i]) {
        changed = true;
        break;
      }
    }
    return changed ? new PixelDiffCommand(label, image, rect, before, after) : null;
  }

  /** Restores every touched pixel and returns the restored rect (empty if nothing to redraw). */
  cancel(): Rect {
    const image = this.image;
    this.image = null;
    const rect = { ...this.dirty };
    if (!image) return emptyRect();
    clipInto(rect, image.width, image.height);
    if (!isEmptyRect(rect)) {
      writeRect(image.pixels, image.width, rect, readRect(this.snapshot, image.width, rect));
    }
    return rect;
  }
}
