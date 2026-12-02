import { getBrush, MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type Brush } from '../core/brush';
import { snapLineEnd } from '../core/line';
import { PathBuffer } from '../core/path';
import { brushCursor } from './brushTool';
import { PathDrawer, pixelPerfectMode, type PixelPerfectMode } from './pathDraw';
import { optionsOf, RedrawBatch, Stroke } from './stroke';
import type { LineInfo, Tool, ToolContext } from './tool';

/**
 * Line: drag from start to end; the line is redrawn from the stroke-start pixels on every move
 * (live preview = final pixels) and committed as one undo step on release. Angle snap moves the
 * end to 15° steps or the 1:1, 2:1, 1:2 pixel-art ratios.
 */
export function createLineTool(): Tool {
  const stroke = new Stroke();
  const path = new PathBuffer();
  const drawer = new PathDrawer();
  const end = { x: 0, y: 0 };
  let brush: Brush = getBrush(1, 'square');
  let pp: PixelPerfectMode = 'off';
  let snap = false;
  let x0 = 0;
  let y0 = 0;
  let lastX = 0;
  let lastY = 0;

  const redraw = () => {
    if (snap) snapLineEnd(x0, y0, lastX, lastY, end);
    else {
      end.x = lastX;
      end.y = lastY;
    }
    stroke.restore();
    path.reset();
    path.push(x0, y0);
    path.lineTo(end.x, end.y);
    drawer.draw(stroke.painter, path, brush, pp);
    stroke.flushRedraw();
  };
  const batch = new RedrawBatch(redraw);

  return {
    id: 'line',
    options: {
      brushSize: { min: MIN_BRUSH_SIZE, max: MAX_BRUSH_SIZE },
      brushShape: true,
      ink: true,
      pixelPerfect: true,
      lineSnap: true,
    },
    down(ctx: ToolContext, x: number, y: number) {
      const o = optionsOf(ctx);
      brush = getBrush(ctx.brushSize, ctx.brushShape, o.brushAngle);
      pp = pixelPerfectMode(o, 'line', brush);
      snap = o.lineSnap;
      stroke.begin(ctx, false, false);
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
      const s = stroke.session;
      stroke.finish('Line');
      if (s) s.lastStrokePoint = { x: end.x, y: end.y };
    },
    cancel() {
      stroke.cancel();
    },
    lineInfo(out: LineInfo) {
      if (!stroke.active) return false;
      out.x0 = x0;
      out.y0 = y0;
      out.x1 = end.x;
      out.y1 = end.y;
      return true;
    },
    preview: brushCursor,
  };
}
