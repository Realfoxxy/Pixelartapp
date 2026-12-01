import { getBrush, MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type Brush } from '../core/brush';
import { TRANSPARENT, type Rgba } from '../core/color';
import type { PixelImage } from '../core/image';
import { bresenhamLine } from '../core/line';
import { stampBrush } from '../core/paint';
import { emptyRect } from '../core/rect';
import type { DocumentSession } from '../state/documentSession';
import type { Tool, ToolContext, ToolId } from './tool';

/**
 * Pencil and Eraser. Consecutive pointer samples are joined with Bresenham lines, so fast strokes
 * have no gaps. No allocations in move().
 */
export function createBrushTool(id: Extract<ToolId, 'pencil' | 'eraser'>): Tool {
  let session: DocumentSession | null = null;
  let image: PixelImage | null = null;
  let brush: Brush = getBrush(1, 'square');
  let color: Rgba = 0;
  let mask: Uint8Array | null = null;
  let lastX = 0;
  let lastY = 0;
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
      lastX = x;
      lastY = y;
      plot(x, y);
      flush();
    },

    move(x: number, y: number) {
      if (!session || (x === lastX && y === lastY)) return;
      bresenhamLine(lastX, lastY, x, y, plot);
      lastX = x;
      lastY = y;
      flush();
    },

    up() {
      if (!session) return;
      const cmd = session.recorder.finish(id === 'eraser' ? 'Eraser' : 'Pencil');
      if (cmd) session.pushApplied(cmd);
      session = null;
      image = null;
    },

    cancel() {
      if (!session || !image) return;
      const rect = session.recorder.cancel();
      if (rect.w > 0) session.emitPixels(image, rect);
      session = null;
      image = null;
    },

    preview(x: number, y: number, size: number) {
      const b = getBrush(size, 'square');
      return { x: x - b.offset, y: y - b.offset, w: b.size, h: b.size };
    },
  };
}
