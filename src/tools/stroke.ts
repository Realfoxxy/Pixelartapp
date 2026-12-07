import { TRANSPARENT, type Rgba } from '../core/color';
import type { PixelImage } from '../core/image';
import { Painter } from '../core/painter';
import type { DocumentSession } from '../state/documentSession';
import type { ToolContext } from './tool';
import { DEFAULT_TOOL_OPTIONS, type ToolOptions } from './toolOptions';

/**
 * Coalesces redraws of whole-shape tools: with batching on (the canvas view), move() only marks
 * the shape dirty and flush() redraws once per pointer event, however many coalesced samples it
 * carried. Without batching (tests), every request redraws at once.
 */
export class RedrawBatch {
  batch = false;
  private dirty = false;
  constructor(private readonly redraw: () => void) {}
  request(): void {
    if (this.batch) this.dirty = true;
    else this.redraw();
  }
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.redraw();
  }
  reset(batch: boolean): void {
    this.batch = batch;
    this.dirty = false;
  }
}

/**
 * Shading ramp: the chosen range of the active palette's swatches ("Use palette ramp"), or the
 * tool's own ramp. A reversed range (from > to) gives a reversed ramp.
 */
export function shadeRampOf(session: DocumentSession, o: ToolOptions): readonly Rgba[] {
  if (!o.shadeUsePalette) return o.shadeRamp;
  const colors = session.palette.colors;
  if (colors.length === 0) return [];
  const clamp = (i: number) => Math.max(0, Math.min(colors.length - 1, i));
  const a = clamp(o.shadePaletteFrom);
  const b = clamp(o.shadePaletteTo);
  const out = colors.slice(Math.min(a, b), Math.max(a, b) + 1);
  return a > b ? out.reverse() : out;
}

/** Quick mask paint color (the overlay shows it half transparent). */
export const QUICK_MASK_COLOR: Rgba = 0xff0000ff;

export const optionsOf = (ctx: ToolContext): ToolOptions => ctx.options ?? DEFAULT_TOOL_OPTIONS;

/**
 * One live edit of the active cel: a StrokeRecorder (one undo step, cancelable) plus a Painter
 * (ink, selection clipping). Tools either paint incrementally (flush after each move) or
 * redraw their whole shape from the stroke-start pixels on every move (restore + flush).
 */
export class Stroke {
  session: DocumentSession | null = null;
  image: PixelImage | null = null;
  readonly painter = new Painter();

  get active(): boolean {
    return this.session !== null;
  }

  /** `erase`: writes transparent pixels with Simple ink (Eraser). */
  begin(ctx: ToolContext, erase = false, trackCounts = false): void {
    const session = ctx.session;
    // Drawing on an empty cel creates it (same undo step as the stroke). Quick mask: the mask.
    const quick = session.quickMask !== null;
    const image = session.drawTarget();
    const o = optionsOf(ctx);
    session.recorder.begin(image);
    // A background is opaque: erasing there paints the background (secondary) color.
    const bg = !quick && session.activeLayer.type === 'background';
    const eraseColor = bg
      ? session.constrainColor((ctx.backgroundColor ?? 0) | 0xff000000)
      : TRANSPARENT;
    let color: Rgba = erase ? eraseColor : session.constrainColor(ctx.color);
    // Quick mask: any visible color adds to the selection (shown red), transparent removes.
    if (quick) color = color >>> 24 === 0 ? TRANSPARENT : QUICK_MASK_COLOR;
    this.painter.begin(
      image,
      session.recorder.base,
      quick ? null : ctx.mask,
      color,
      erase || quick ? 'simple' : o.ink,
      shadeRampOf(session, o),
      ctx.variant === 'secondary' ? -1 : 1,
      trackCounts,
    );
    this.session = session;
    this.image = image;
  }

  /** Records and shows what the painter touched since the last flush. */
  flush(): void {
    const d = this.painter.dirty;
    if (!this.session || d.w <= 0) return;
    this.session.recorder.touch(d.x, d.y, d.w, d.h);
    this.session.emitPixels(this.image!, d);
    this.painter.resetDirty();
  }

  /** Puts every touched pixel back to its stroke-start value (still one recording). */
  restore(): void {
    if (!this.session) return;
    this.session.recorder.restore();
    this.painter.resetCounts();
  }

  /** After restore() + redraw: records the new pixels and redraws everything touched. */
  flushRedraw(): void {
    const s = this.session;
    if (!s) return;
    const d = this.painter.dirty;
    if (d.w > 0) s.recorder.touch(d.x, d.y, d.w, d.h);
    this.painter.resetDirty();
    if (s.recorder.dirty.w > 0) s.emitPixels(this.image!, s.recorder.dirty);
  }

  /** Ends the stroke as one undo step (none if nothing changed). */
  finish(label: string): void {
    const s = this.session;
    if (!s) return;
    const cmd = s.recorder.finish(label, s.conform);
    if (!cmd) s.discardCreatedCel();
    if (cmd) {
      s.pushApplied(cmd);
      // Color modes may have snapped painted pixels: show the final values.
      if (s.conform) s.emitPixels(cmd.image, cmd.rect);
    }
    this.session = null;
    this.image = null;
  }

  /** Aborts: every touched pixel restored, no undo step. */
  cancel(): void {
    const s = this.session;
    if (!s) return;
    const rect = s.recorder.cancel();
    s.discardCreatedCel();
    if (rect.w > 0) s.emitPixels(this.image!, rect);
    this.session = null;
    this.image = null;
  }
}
