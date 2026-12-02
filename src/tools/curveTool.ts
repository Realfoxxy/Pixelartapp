import { cubicBezierPath } from '../core/bezier';
import { getBrush, MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type Brush } from '../core/brush';
import { PathBuffer } from '../core/path';
import type { PendingEdit } from '../state/documentSession';
import { brushCursor } from './brushTool';
import { PathDrawer, pixelPerfectMode, type PixelPerfectMode } from './pathDraw';
import { optionsOf, RedrawBatch, Stroke } from './stroke';
import { addGuide, addHandle, type Tool, type ToolContext, type ToolOverlay } from './tool';

/**
 * Curve: a cubic Bezier with 2 control points, adjustable before commit.
 * 1. Drag from start to end: a straight curve (control points at 1/3 and 2/3).
 * 2. The curve stays pending with 4 handles (ends + control points); dragging a handle moves it,
 *    and the curve is redrawn live.
 * 3. Commit: the Commit button / Enter, starting a new curve away from the handles, or switching
 *    tools or documents. Cancel / Esc / undo discards it (session.pendingEdit). The committed
 *    curve is ONE undo step.
 */
export function createCurveTool(): Tool {
  const stroke = new Stroke();
  const path = new PathBuffer();
  const drawer = new PathDrawer();
  /** p0, c1, c2, p3 interleaved. */
  const pts = new Float64Array(8);
  let brush: Brush = getBrush(1, 'square');
  let pp: PixelPerfectMode = 'off';
  /** -1 = defining the end point (first drag); 0–3 = dragging that handle; -2 = idle/pending. */
  let dragging = -2;
  let pending = false;
  let grabX = 0;
  let grabY = 0;

  const redraw = () => {
    stroke.restore();
    path.reset();
    cubicBezierPath(pts[0]!, pts[1]!, pts[2]!, pts[3]!, pts[4]!, pts[5]!, pts[6]!, pts[7]!, path);
    drawer.draw(stroke.painter, path, brush, pp);
    stroke.flushRedraw();
  };
  const batch = new RedrawBatch(redraw);

  const setPending = (on: boolean) => {
    pending = on;
    stroke.session?.setPendingEdit(on ? edit : null);
  };

  const commit = () => {
    if (!stroke.active) return;
    const s = stroke.session!;
    setPending(false);
    dragging = -2;
    stroke.finish('Curve');
    s.lastStrokePoint = { x: pts[6]!, y: pts[7]! };
  };

  const cancel = () => {
    if (!stroke.active) return;
    setPending(false);
    dragging = -2;
    stroke.cancel();
  };

  const edit: PendingEdit = { commit, cancel };

  const hitHandle = (x: number, y: number, r: number) => {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < 4; i++) {
      const d = Math.hypot(pts[i * 2]! - x, pts[i * 2 + 1]! - y);
      if (d <= r && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    return best;
  };

  return {
    id: 'curve',
    options: {
      brushSize: { min: MIN_BRUSH_SIZE, max: MAX_BRUSH_SIZE },
      brushShape: true,
      ink: true,
      pixelPerfect: true,
    },
    down(ctx: ToolContext, x: number, y: number) {
      batch.reset(!!ctx.batchMoves);
      if (pending && stroke.session === ctx.session) {
        const h = hitHandle(x, y, ctx.handleRadius ?? 1.5);
        if (h >= 0) {
          dragging = h;
          grabX = pts[h * 2]!;
          grabY = pts[h * 2 + 1]!;
          return;
        }
      }
      if (pending) commit();
      const o = optionsOf(ctx);
      brush = getBrush(ctx.brushSize, ctx.brushShape, o.brushAngle);
      pp = pixelPerfectMode(o, 'curve', brush);
      stroke.begin(ctx, false, false);
      pts.fill(0);
      for (let i = 0; i < 4; i++) {
        pts[i * 2] = x;
        pts[i * 2 + 1] = y;
      }
      dragging = -1;
      redraw();
    },
    move(x: number, y: number) {
      if (!stroke.active || dragging === -2) return;
      if (dragging === -1) {
        const x0 = pts[0]!;
        const y0 = pts[1]!;
        pts[2] = Math.round(x0 + (x - x0) / 3);
        pts[3] = Math.round(y0 + (y - y0) / 3);
        pts[4] = Math.round(x0 + ((x - x0) * 2) / 3);
        pts[5] = Math.round(y0 + ((y - y0) * 2) / 3);
        pts[6] = x;
        pts[7] = y;
      } else {
        if (pts[dragging * 2] === x && pts[dragging * 2 + 1] === y) return;
        pts[dragging * 2] = x;
        pts[dragging * 2 + 1] = y;
      }
      batch.request();
    },
    flush: () => batch.flush(),
    up() {
      if (!stroke.active) return;
      batch.flush();
      dragging = -2;
      setPending(true);
    },
    /** Aborts the current gesture: a handle drag puts the handle back (still pending). */
    cancel() {
      batch.reset(false);
      if (pending && dragging >= 0) {
        pts[dragging * 2] = grabX;
        pts[dragging * 2 + 1] = grabY;
        dragging = -2;
        redraw();
        return;
      }
      cancel();
    },
    pending: () => pending,
    commit,
    overlay(out: ToolOverlay) {
      if (!stroke.active) return;
      for (let i = 0; i < 4; i++) addHandle(out, pts[i * 2]!, pts[i * 2 + 1]!);
      addGuide(out, pts[0]!, pts[1]!, pts[2]!, pts[3]!);
      addGuide(out, pts[6]!, pts[7]!, pts[4]!, pts[5]!);
    },
    preview: brushCursor,
  };
}
