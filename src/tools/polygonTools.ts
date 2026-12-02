import { getBrush, MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type Brush } from '../core/brush';
import { PathBuffer } from '../core/path';
import { fillPolygon } from '../core/polygon';
import type { PendingEdit } from '../state/documentSession';
import { brushCursor } from './brushTool';
import { optionsOf, RedrawBatch, Stroke } from './stroke';
import { addGuide, addHandle, type Tool, type ToolContext, type ToolOverlay } from './tool';

/** Shared drawing of a closed polygon through `verts`: optional fill, then the brush outline. */
class PolygonDrawer {
  private cross = new Float64Array(64);
  private readonly outline = new PathBuffer();

  draw(stroke: Stroke, verts: PathBuffer, brush: Brush, filled: boolean): void {
    const painter = stroke.painter;
    stroke.restore();
    if (filled && verts.n >= 3) {
      if (this.cross.length < verts.n) this.cross = new Float64Array(verts.n * 2);
      fillPolygon(verts.xs, verts.ys, verts.n, stroke.image!.height, this.cross, (y, a, b) =>
        painter.span(y, a, b),
      );
    }
    const o = this.outline;
    o.reset();
    for (let i = 0; i < verts.n; i++) o.lineTo(verts.xs[i]!, verts.ys[i]!);
    if (verts.n > 2) o.lineTo(verts.xs[0]!, verts.ys[0]!);
    for (let i = 0; i < o.n; i++) painter.stamp(o.xs[i]!, o.ys[i]!, brush);
    stroke.flushRedraw();
  }
}

/**
 * Contour: draw a freehand outline; it is closed and filled live (preview = final pixels) and
 * committed as one undo step on release. Vertices are the pointer samples.
 */
export function createContourTool(): Tool {
  const stroke = new Stroke();
  const verts = new PathBuffer();
  const drawer = new PolygonDrawer();
  let brush: Brush = getBrush(1, 'square');
  const batch = new RedrawBatch(() => drawer.draw(stroke, verts, brush, true));
  return {
    id: 'contour',
    options: {
      brushSize: { min: MIN_BRUSH_SIZE, max: MAX_BRUSH_SIZE },
      brushShape: true,
      ink: true,
    },
    down(ctx: ToolContext, x: number, y: number) {
      brush = getBrush(ctx.brushSize, ctx.brushShape, optionsOf(ctx).brushAngle);
      stroke.begin(ctx);
      batch.reset(!!ctx.batchMoves);
      verts.reset();
      verts.push(x, y);
      drawer.draw(stroke, verts, brush, true);
    },
    move(x: number, y: number) {
      if (stroke.active && verts.push(x, y)) batch.request();
    },
    flush: () => batch.flush(),
    up() {
      batch.flush();
      stroke.finish('Contour');
    },
    cancel() {
      stroke.cancel();
    },
    preview: brushCursor,
  };
}

/**
 * Polygon: each tap (or drag) adds a vertex; the closed shape is drawn live. Tapping the first
 * vertex, Commit / Enter or switching tools commits it as ONE undo step; Cancel / Esc / undo
 * discards it. Outline or filled (shape fill option).
 */
export function createPolygonTool(): Tool {
  const stroke = new Stroke();
  const verts = new PathBuffer();
  const drawer = new PolygonDrawer();
  let brush: Brush = getBrush(1, 'square');
  let filled = true;
  let pending = false;
  let dragging = false;
  const batch = new RedrawBatch(() => drawer.draw(stroke, verts, brush, filled));

  const setPending = (on: boolean) => {
    pending = on;
    stroke.session?.setPendingEdit(on ? edit : null);
  };
  const commit = () => {
    if (!stroke.active) return;
    setPending(false);
    dragging = false;
    stroke.finish('Polygon');
  };
  const cancel = () => {
    if (!stroke.active) return;
    setPending(false);
    dragging = false;
    stroke.cancel();
  };
  const edit: PendingEdit = { commit, cancel };

  return {
    id: 'polygon',
    options: {
      brushSize: { min: MIN_BRUSH_SIZE, max: MAX_BRUSH_SIZE },
      brushShape: true,
      ink: true,
      fill: true,
    },
    down(ctx: ToolContext, x: number, y: number) {
      batch.reset(!!ctx.batchMoves);
      if (pending && stroke.session !== ctx.session) commit();
      if (pending) {
        const r = ctx.handleRadius ?? 1.5;
        if (verts.n >= 3 && Math.hypot(verts.xs[0]! - x, verts.ys[0]! - y) <= r) {
          commit();
          return;
        }
        verts.push(x, y);
        dragging = true;
        drawer.draw(stroke, verts, brush, filled);
        return;
      }
      const o = optionsOf(ctx);
      brush = getBrush(ctx.brushSize, ctx.brushShape, o.brushAngle);
      filled = o.shapeFilled;
      stroke.begin(ctx);
      verts.reset();
      verts.push(x, y);
      dragging = true;
      drawer.draw(stroke, verts, brush, filled);
    },
    move(x: number, y: number) {
      if (!stroke.active || !dragging) return;
      const i = verts.n - 1;
      if (verts.xs[i] === x && verts.ys[i] === y) return;
      // The first drag already places a second vertex, so a drag draws an edge.
      if (verts.n === 1) verts.push(x, y);
      else {
        verts.xs[i] = x;
        verts.ys[i] = y;
      }
      batch.request();
    },
    flush: () => batch.flush(),
    up() {
      if (!stroke.active) return;
      batch.flush();
      dragging = false;
      setPending(true);
    },
    /** Aborts the current gesture; with vertices already placed the polygon stays pending. */
    cancel() {
      batch.reset(false);
      if (pending && dragging && verts.n > 1) {
        verts.n--;
        dragging = false;
        drawer.draw(stroke, verts, brush, filled);
        return;
      }
      cancel();
    },
    pending: () => pending,
    commit,
    overlay(out: ToolOverlay) {
      if (!stroke.active || verts.n === 0) return;
      addHandle(out, verts.xs[0]!, verts.ys[0]!);
      const last = verts.n - 1;
      if (last > 0) {
        addHandle(out, verts.xs[last]!, verts.ys[last]!);
        if (pending) addGuide(out, verts.xs[last]!, verts.ys[last]!, verts.xs[0]!, verts.ys[0]!);
      }
    },
    preview: brushCursor,
  };
}
