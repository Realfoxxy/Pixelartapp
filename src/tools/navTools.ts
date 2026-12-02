import { stepZoom } from '../render/viewMath';
import { optionsOf } from './stroke';
import { NO_CURSOR, type Tool, type ToolContext, type ViewControl } from './tool';

/** Hand: drag pans the view (for users without multi-touch). */
export function createHandTool(): Tool {
  let view: ViewControl | null = null;
  let sx = 0;
  let sy = 0;
  let px = 0;
  let py = 0;
  return {
    id: 'hand',
    navigates: true,
    options: {},
    down(ctx: ToolContext, _x, _y, devX = 0, devY = 0) {
      view = ctx.view ?? null;
      if (!view) return;
      const v = view.getView();
      sx = devX;
      sy = devY;
      px = v.panX;
      py = v.panY;
    },
    move(_x, _y, devX = 0, devY = 0) {
      if (!view) return;
      view.setView(view.getView().zoom, Math.round(px + devX - sx), Math.round(py + devY - sy));
    },
    up() {
      view = null;
    },
    cancel() {
      if (view) view.setView(view.getView().zoom, px, py);
      view = null;
    },
    preview: () => NO_CURSOR,
  };
}

/** Vertical drag distance (CSS px) for one zoom step. */
export const ZOOM_DRAG_STEP_PX = 40;
/** Movement (CSS px) below which a press counts as a tap. */
const TAP_SLOP_PX = 8;

/**
 * Zoom: tap zooms one step in at the point (out with the secondary button or the "zoom out"
 * option); dragging up / down zooms in / out continuously around the press point.
 */
export function createZoomTool(): Tool {
  let view: ViewControl | null = null;
  let sx = 0;
  let sy = 0;
  let startZoom = 1;
  let dragged = false;
  let dir: 1 | -1 = 1;
  return {
    id: 'zoom',
    navigates: true,
    options: { zoom: true },
    down(ctx: ToolContext, _x, _y, devX = 0, devY = 0) {
      view = ctx.view ?? null;
      if (!view) return;
      sx = devX;
      sy = devY;
      startZoom = view.getView().zoom;
      dragged = false;
      const out = optionsOf(ctx).zoomOut !== (ctx.variant === 'secondary');
      dir = out ? -1 : 1;
    },
    move(_x, _y, devX = 0, devY = 0) {
      if (!view) return;
      const dpr = view.dpr;
      if (!dragged && Math.hypot(devX - sx, devY - sy) < TAP_SLOP_PX * dpr) return;
      dragged = true;
      const steps = Math.round((sy - devY) / (ZOOM_DRAG_STEP_PX * dpr));
      let z = startZoom;
      for (let i = 0; i < Math.abs(steps); i++) z = stepZoom(z, Math.sign(steps));
      if (z !== view.getView().zoom) view.zoomAt(z, sx, sy);
    },
    up() {
      if (view && !dragged) view.zoomAt(stepZoom(view.getView().zoom, dir), sx, sy);
      view = null;
    },
    cancel() {
      if (view && dragged) view.zoomAt(startZoom, sx, sy);
      view = null;
    },
    preview: () => NO_CURSOR,
  };
}
