import {
  getBrush,
  MAX_BRUSH_SIZE,
  MIN_BRUSH_SIZE,
  type Brush,
  type BrushShape,
} from '../core/brush';
import { TRANSPARENT, type Rgba } from '../core/color';
import type { PixelImage } from '../core/image';
import { bresenhamLine } from '../core/line';
import { stampBrush } from '../core/paint';
import { emptyRect } from '../core/rect';
import type { DocumentSession } from '../state/documentSession';
import type { LineInfo, Tool, ToolContext, ToolId } from './tool';

/**
 * Pencil and Eraser. Consecutive pointer samples are joined with Bresenham lines, so fast strokes
 * have no gaps. Line mode (Shift+click from the previous stroke's end, or hold-to-straighten)
 * draws one Bresenham line from a start point to the current point; moving redraws it.
 * Either way the stroke is one undo step and clipped to the selection mask.
 * No allocations in move().
 */
export function createBrushTool(id: Extract<ToolId, 'pencil' | 'eraser'>): Tool {
  let session: DocumentSession | null = null;
  let image: PixelImage | null = null;
  let brush: Brush = getBrush(1, 'square');
  let color: Rgba = 0;
  let mask: Uint8Array | null = null;
  let lastX = 0;
  let lastY = 0;
  let startX = 0;
  let startY = 0;
  let lineMode = false;
  const frameDirty = emptyRect();

  const plot = (x: number, y: number) => {
    stampBrush(image!, x, y, brush, color, mask, frameDirty);
  };

  const flush = () => {
    if (!session || !image || frameDirty.w <= 0) return;
    session.recorder.touch(frameDirty.x, frameDirty.y, frameDirty.w, frameDirty.h);
    session.emitPixels(image, frameDirty);
    frameDirty.x = frameDirty.y = frameDirty.w = frameDirty.h = 0;
  };

  /** Restores everything this stroke touched and draws the line start -> (x, y). */
  const drawLine = (x: number, y: number) => {
    const rec = session!.recorder;
    rec.restore();
    bresenhamLine(startX, startY, x, y, plot);
    if (frameDirty.w > 0) rec.touch(frameDirty.x, frameDirty.y, frameDirty.w, frameDirty.h);
    frameDirty.x = frameDirty.y = frameDirty.w = frameDirty.h = 0;
    // Redraw the whole touched area: the previous line or freehand pixels were restored too.
    if (rec.dirty.w > 0) session!.emitPixels(image!, rec.dirty);
    lastX = x;
    lastY = y;
  };

  return {
    id,
    options: { brushSize: { min: MIN_BRUSH_SIZE, max: MAX_BRUSH_SIZE }, brushShape: true },

    down(ctx: ToolContext, x: number, y: number) {
      session = ctx.session;
      image = session.activeCel.image;
      brush = getBrush(ctx.brushSize, ctx.brushShape);
      color = id === 'eraser' ? TRANSPARENT : ctx.color;
      mask = ctx.mask;
      session.recorder.begin(image);
      const from = ctx.lineFrom;
      lineMode = !!from;
      startX = from ? from.x : x;
      startY = from ? from.y : y;
      lastX = x;
      lastY = y;
      if (lineMode) {
        drawLine(x, y);
        return;
      }
      plot(x, y);
      flush();
    },

    move(x: number, y: number) {
      if (!session || (x === lastX && y === lastY)) return;
      if (lineMode) {
        drawLine(x, y);
        return;
      }
      bresenhamLine(lastX, lastY, x, y, plot);
      lastX = x;
      lastY = y;
      flush();
    },

    up() {
      if (!session) return;
      const cmd = session.recorder.finish(id === 'eraser' ? 'Eraser' : 'Pencil');
      if (cmd) session.pushApplied(cmd);
      session.lastStrokePoint = { x: lastX, y: lastY };
      lineMode = false;
      session = null;
      image = null;
    },

    cancel() {
      if (!session || !image) return;
      const rect = session.recorder.cancel();
      if (rect.w > 0) session.emitPixels(image, rect);
      session = null;
      image = null;
      lineMode = false;
    },

    straighten() {
      if (!session || lineMode) return false;
      lineMode = true;
      drawLine(lastX, lastY);
      return true;
    },

    lineInfo(out: LineInfo) {
      if (!session || !lineMode) return false;
      out.x0 = startX;
      out.y0 = startY;
      out.x1 = lastX;
      out.y1 = lastY;
      return true;
    },

    preview(x: number, y: number, size: number, shape: BrushShape) {
      // The same mask and hot spot the stroke stamps.
      const b = getBrush(size, shape);
      return { x: x - b.offset, y: y - b.offset, w: b.span, h: b.span, mask: b.mask };
    },
  };
}
