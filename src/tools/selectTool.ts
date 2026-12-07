import { flattenFrame } from '../core/flatten';
import { emptyRect } from '../core/rect';
import { noSelection } from '../core/selection';
import {
  combineSelection,
  computeSelectMask,
  ellipseMask,
  polygonMask,
  rectMask,
  type SelectMaskRequest,
  type SelectMode,
} from '../core/selectionOps';
import { dragRect } from '../core/shapes';
import { getCel } from '../core/sprite';
import type { DocumentSession } from '../state/documentSession';
import { optionsOf } from './stroke';
import {
  addHandle,
  pixelCursor,
  SELECT_TOOL,
  type SelectMethod,
  type Tool,
  type ToolContext,
  type ToolOverlay,
} from './tool';

const LABEL: Record<SelectMode, string> = {
  replace: 'Select',
  add: 'Add to selection',
  subtract: 'Subtract from selection',
  intersect: 'Intersect selection',
};

/** Combines a new shape with the session's selection as one undo step. */
export function applySelectShape(
  session: DocumentSession,
  shape: Uint8Array,
  mode: SelectMode,
): void {
  const { width, height } = session.sprite;
  session.setSelection(
    combineSelection(session.selection, shape, width, height, mode),
    LABEL[mode],
  );
}

/** Images the magic wand / select by color looks at; the active frame's comes first. */
export function selectSampleImages(session: DocumentSession, ctx: ToolContext): Uint32Array[] {
  const o = optionsOf(ctx);
  const sp = session.sprite;
  const blank = () => new Uint32Array(sp.width * sp.height);
  if (o.selectSample === 'merged') return [flattenFrame(sp, session.activeFrame).pixels];
  const layerImage = (f: number) => getCel(sp, session.activeLayerId, f)?.image.pixels ?? blank();
  if (o.selectSample === 'layer') return [layerImage(session.activeFrame)];
  const out = [layerImage(session.activeFrame)];
  for (let f = 0; f < sp.frames.length; f++) if (f !== session.activeFrame) out.push(layerImage(f));
  return out;
}

/** Max points kept for a lasso (more are thinned out; enough for any hand-drawn outline). */
const MAX_LASSO = 8192;

/**
 * One method of the Select tool (the tools column shows a single Select button; the selection
 * bar switches methods). Every finished gesture combines its shape with the selection by the
 * mode toggle (replace / add / subtract / intersect) as one undo step. A tap without dragging
 * (rectangle, ellipse, lasso) in Replace mode deselects.
 */
export function createSelectTool(method: SelectMethod): Tool {
  let session: DocumentSession | null = null;
  let ctx: ToolContext | null = null;
  const r = emptyRect();
  let x0 = 0;
  let y0 = 0;
  let moved = false;
  let preview: Uint8Array | null = null;
  let serial = 0;
  let dirty = false;
  // Lasso / polygon points (sprite px).
  let xs = new Int32Array(256);
  let ys = new Int32Array(256);
  let n = 0;
  // Polygon: vertices so far (pending until it is closed or committed).
  let polySession: DocumentSession | null = null;
  let polyCtx: ToolContext | null = null;
  let seq = 0;

  const mode = (c: ToolContext | null): SelectMode => (c ? optionsOf(c).selectMode : 'replace');

  const push = (x: number, y: number) => {
    if (n > 0 && xs[n - 1] === x && ys[n - 1] === y) return;
    if (n === xs.length) {
      if (n >= MAX_LASSO) {
        // Keep every other point: the outline stays, memory stays bounded.
        let k = 0;
        for (let i = 0; i < n; i += 2, k++) {
          xs[k] = xs[i]!;
          ys[k] = ys[i]!;
        }
        n = k;
      } else {
        const nx = new Int32Array(n * 2);
        const ny = new Int32Array(n * 2);
        nx.set(xs);
        ny.set(ys);
        xs = nx;
        ys = ny;
      }
    }
    xs[n] = x;
    ys[n] = y;
    n++;
    dirty = true;
  };

  const rectOf = (c: ToolContext, x: number, y: number) => {
    const o = optionsOf(c);
    dragRect(x0, y0, x, y, o.shapeSquare, o.shapeFromCenter, r);
    dirty = true;
  };

  /** Recomputes the live shape (once per flush, into a reused buffer). */
  const shape = (s: DocumentSession): Uint8Array => {
    const { width, height } = s.sprite;
    if (method === 'rect') preview = rectMask(width, height, r, preview ?? undefined);
    else if (method === 'ellipse') preview = ellipseMask(width, height, r, preview ?? undefined);
    else preview = polygonMask(width, height, xs, ys, n, preview ?? undefined);
    serial++;
    dirty = false;
    return preview;
  };

  const finishPolygon = (commit: boolean) => {
    const s = polySession;
    const c = polyCtx;
    polySession = null;
    polyCtx = null;
    s?.setPendingEdit(null);
    if (s && commit && n >= 1) applySelectShape(s, shape(s).slice(), mode(c));
    n = 0;
    preview = null;
  };

  const runMask = (c: ToolContext, x: number, y: number) => {
    const s = c.session;
    const { width, height } = s.sprite;
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const o = optionsOf(c);
    const req: SelectMaskRequest = {
      kind: method === 'wand' ? 'wand' : 'color',
      images: selectSampleImages(s, c),
      width,
      height,
      x,
      y,
      opts: { contiguous: o.selectContiguous, tolerance: o.selectTolerance, connectivity: 4 },
    };
    const m = mode(c);
    const res = (c.runSelectMask ?? computeSelectMask)(req);
    if (!(res instanceof Promise)) {
      if (res) applySelectShape(s, res, m);
      return;
    }
    const mine = ++seq;
    const version = s.contentVersion;
    const sel = s.selection;
    const frame = s.activeFrame;
    const layer = s.activeLayerId;
    void res.then(
      (mask) => {
        // Applied only if nothing changed while the worker ran.
        const same =
          mine === seq &&
          s.contentVersion === version &&
          s.selection === sel &&
          s.activeFrame === frame &&
          s.activeLayerId === layer;
        if (same && mask) applySelectShape(s, mask, m);
      },
      () => {},
    );
  };

  const tool: Tool = {
    id: SELECT_TOOL[method],
    options: { select: method, shape: method === 'rect' || method === 'ellipse' },
    down(c: ToolContext, x: number, y: number) {
      if (method === 'wand' || method === 'color') {
        ctx = c;
        x0 = x;
        y0 = y;
        return;
      }
      if (method === 'polygon') {
        const s = c.session;
        if (polySession !== s) {
          finishPolygon(false);
          polySession = s;
          polyCtx = c;
          n = 0;
          s.setPendingEdit({
            commit: () => finishPolygon(true),
            cancel: () => finishPolygon(false),
          });
        }
        // A tap on the first vertex closes the polygon.
        const rad = Math.max(1, c.handleRadius ?? 1);
        if (n >= 3 && Math.abs(x - xs[0]!) <= rad && Math.abs(y - ys[0]!) <= rad) {
          finishPolygon(true);
          return;
        }
        push(x, y);
        session = s;
        ctx = c;
        return;
      }
      session = c.session;
      ctx = c;
      x0 = x;
      y0 = y;
      moved = false;
      n = 0;
      if (method === 'lasso') push(x, y);
      else rectOf(c, x, y);
    },
    move(x: number, y: number) {
      if (!ctx) return;
      if (method === 'wand' || method === 'color') return;
      if (method === 'polygon') {
        // Dragging moves the vertex just placed.
        if (n > 0 && (xs[n - 1] !== x || ys[n - 1] !== y)) {
          xs[n - 1] = x;
          ys[n - 1] = y;
          dirty = true;
        }
        return;
      }
      if (x !== x0 || y !== y0) moved = true;
      if (method === 'lasso') push(x, y);
      else rectOf(ctx, x, y);
      if (!ctx.batchMoves) tool.flush?.();
    },
    flush() {
      if (dirty && session) shape(session);
    },
    up() {
      const c = ctx;
      const s = session;
      ctx = null;
      session = null;
      if (!c) return;
      if (method === 'wand' || method === 'color') {
        runMask(c, x0, y0);
        return;
      }
      if (method === 'polygon') return; // stays pending
      preview = null;
      if (!s) return;
      if (!moved) {
        if (mode(c) === 'replace') s.setSelection(noSelection(), 'Deselect');
        return;
      }
      const { width, height } = s.sprite;
      const m =
        method === 'rect'
          ? rectMask(width, height, r)
          : method === 'ellipse'
            ? ellipseMask(width, height, r)
            : polygonMask(width, height, xs, ys, n);
      n = 0;
      applySelectShape(s, m, mode(c));
    },
    cancel() {
      ctx = null;
      session = null;
      seq++;
      if (method === 'polygon') finishPolygon(false);
      n = 0;
      preview = null;
    },
    pending: () => method === 'polygon' && polySession !== null,
    commit() {
      if (method === 'polygon') finishPolygon(true);
    },
    overlay(out: ToolOverlay) {
      const s = session ?? polySession;
      if (!s) return;
      if (dirty) shape(s);
      if (method === 'polygon') {
        for (let i = 0; i < Math.min(n, 1); i++) addHandle(out, xs[i]! + 0.5, ys[i]! + 0.5);
        if (n > 0) addHandle(out, xs[n - 1]! + 0.5, ys[n - 1]! + 0.5);
      }
      if (preview) {
        out.selPreview = preview;
        out.selPreviewSerial = serial;
      }
    },
    preview: (x, y) => pixelCursor(x, y),
  };
  return tool;
}
