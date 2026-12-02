import { getBrush, MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type Brush } from '../core/brush';
import { emptyRect } from '../core/rect';
import { dragRect, fillEllipse, plotEllipse, plotRect } from '../core/shapes';
import { brushCursor } from './brushTool';
import { optionsOf, RedrawBatch, Stroke } from './stroke';
import type { Tool, ToolContext } from './tool';

/**
 * Rectangle and Ellipse: drag a box (from a corner or the centre, optionally a perfect square /
 * circle); outline (stamped with the brush) or filled. Redrawn from the stroke-start pixels on
 * every move and committed as one undo step on release.
 */
export function createShapeTool(kind: 'rectangle' | 'ellipse'): Tool {
  const stroke = new Stroke();
  const painter = stroke.painter;
  const r = emptyRect();
  let minX = new Int32Array(64);
  let maxX = new Int32Array(64);
  let brush: Brush = getBrush(1, 'square');
  let filled = false;
  let fromCenter = false;
  let square = false;
  let x0 = 0;
  let y0 = 0;
  let lastX = 0;
  let lastY = 0;
  const stamp = (x: number, y: number) => painter.stamp(x, y, brush);
  const span = (y: number, a: number, b: number) => painter.span(y, a, b);

  const redraw = () => {
    dragRect(x0, y0, lastX, lastY, fromCenter, square, r);
    stroke.restore();
    if (kind === 'rectangle') {
      if (filled) for (let yy = r.y; yy < r.y + r.h; yy++) span(yy, r.x, r.x + r.w - 1);
      plotRect(r, stamp);
    } else {
      if (filled) {
        if (minX.length < r.h) {
          minX = new Int32Array(r.h * 2);
          maxX = new Int32Array(r.h * 2);
        }
        fillEllipse(r, minX, maxX, span);
      }
      plotEllipse(r.x, r.y, r.x + r.w - 1, r.y + r.h - 1, stamp);
    }
    stroke.flushRedraw();
  };
  const batch = new RedrawBatch(redraw);

  return {
    id: kind,
    options: {
      brushSize: { min: MIN_BRUSH_SIZE, max: MAX_BRUSH_SIZE },
      brushShape: true,
      ink: true,
      shape: true,
      fill: true,
    },
    down(ctx: ToolContext, x: number, y: number) {
      const o = optionsOf(ctx);
      brush = getBrush(ctx.brushSize, ctx.brushShape, o.brushAngle);
      filled = o.shapeFilled;
      fromCenter = o.shapeFromCenter;
      square = o.shapeSquare;
      stroke.begin(ctx);
      batch.reset(!!ctx.batchMoves);
      x0 = lastX = x;
      y0 = lastY = y;
      redraw();
    },
    move(x: number, y: number) {
      if (!stroke.active || (x === lastX && y === lastY)) return;
      lastX = x;
      lastY = y;
      batch.request();
    },
    flush: () => batch.flush(),
    up() {
      batch.flush();
      stroke.finish(kind === 'rectangle' ? 'Rectangle' : 'Ellipse');
    },
    cancel() {
      stroke.cancel();
    },
    preview: brushCursor,
  };
}
