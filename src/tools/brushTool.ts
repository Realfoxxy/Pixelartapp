import { getBrush, MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type Brush } from '../core/brush';
import { bresenhamLine } from '../core/line';
import { PathBuffer } from '../core/path';
import { evenStaircase, tailIsLCorner } from '../core/pixelPerfect';
import { PathDrawer, pixelPerfectMode, type PixelPerfectMode } from './pathDraw';
import { optionsOf, Stroke } from './stroke';
import type { LineInfo, PreviewOptions, Tool, ToolContext, ToolId } from './tool';

/** Cursor of brush-based tools: the same mask and hot spot the stroke stamps. */
export function brushCursor(x: number, y: number, o: PreviewOptions) {
  const b = getBrush(o.brushSize, o.brushShape, o.brushAngle);
  return { x: x - b.offset, y: y - b.offset, w: b.span, h: b.span, mask: b.mask };
}

/**
 * Pencil and Eraser. Consecutive pointer samples are joined with Bresenham lines, so fast strokes
 * have no gaps. Pixel-perfect mode (1 px brush) removes L-shaped doubles while drawing; its
 * staircase strength evens out the steps when the stroke ends. Line mode (Shift+click from the
 * previous stroke's end, or hold-to-straighten) draws one line from a start point to the current
 * point; moving redraws it. Either way the stroke is one undo step, clipped to the selection,
 * and uses the ink mode (Eraser always writes transparent). No allocations in move() (the path
 * buffer grows by doubling).
 */
export function createBrushTool(id: Extract<ToolId, 'pencil' | 'eraser'>): Tool {
  const stroke = new Stroke();
  const painter = stroke.painter;
  const path = new PathBuffer();
  const even = new PathBuffer();
  const drawer = new PathDrawer();
  let brush: Brush = getBrush(1, 'square');
  let pp: PixelPerfectMode = 'off';
  let lastX = 0;
  let lastY = 0;
  let startX = 0;
  let startY = 0;
  let lineMode = false;

  /** Freehand: next pixel of the path. */
  const addPoint = (x: number, y: number) => {
    if (!path.push(x, y)) return;
    painter.stamp(x, y, brush);
    if (pp !== 'off' && tailIsLCorner(path)) {
      const i = path.n - 2;
      painter.unplot(path.xs[i]!, path.ys[i]!);
      path.removeAt(i);
    }
  };

  /** Restores everything this stroke touched and draws the line start -> (x, y). */
  const drawLine = (x: number, y: number) => {
    stroke.restore();
    path.reset();
    path.push(startX, startY);
    path.lineTo(x, y);
    drawer.draw(painter, path, brush, pp);
    stroke.flushRedraw();
    lastX = x;
    lastY = y;
  };

  return {
    id,
    options: {
      brushSize: { min: MIN_BRUSH_SIZE, max: MAX_BRUSH_SIZE },
      brushShape: true,
      ink: id === 'pencil',
      pixelPerfect: true,
    },

    down(ctx: ToolContext, x: number, y: number) {
      const o = optionsOf(ctx);
      brush = getBrush(ctx.brushSize, ctx.brushShape, o.brushAngle);
      pp = pixelPerfectMode(o, id, brush);
      stroke.begin(ctx, id === 'eraser', pp !== 'off');
      path.reset();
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
      addPoint(x, y);
      stroke.flush();
    },

    move(x: number, y: number) {
      if (!stroke.active || (x === lastX && y === lastY)) return;
      if (lineMode) {
        drawLine(x, y);
        return;
      }
      bresenhamLine(lastX, lastY, x, y, addPoint);
      lastX = x;
      lastY = y;
      stroke.flush();
    },

    up() {
      const session = stroke.session;
      if (!session) return;
      if (!lineMode && pp === 'staircase' && path.n > 2) {
        evenStaircase(path, even);
        stroke.restore();
        for (let i = 0; i < even.n; i++) painter.stamp(even.xs[i]!, even.ys[i]!, brush);
        stroke.flushRedraw();
      }
      stroke.finish(id === 'eraser' ? 'Eraser' : 'Pencil');
      session.lastStrokePoint = { x: lastX, y: lastY };
      lineMode = false;
    },

    cancel() {
      stroke.cancel();
      lineMode = false;
    },

    straighten() {
      if (!stroke.active || lineMode) return false;
      lineMode = true;
      drawLine(lastX, lastY);
      return true;
    },

    lineInfo(out: LineInfo) {
      if (!stroke.active || !lineMode) return false;
      out.x0 = startX;
      out.y0 = startY;
      out.x1 = lastX;
      out.y1 = lastY;
      return true;
    },

    preview: brushCursor,
  };
}
