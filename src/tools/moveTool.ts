import { outlineOf } from '../core/transform';
import type { DocumentSession } from '../state/documentSession';
import {
  applyFloating,
  cancelFloating,
  liftSelection,
  refreshPreview,
  type Floating,
} from '../state/floating';
import {
  beginTransformDrag,
  handlesOf,
  transformState,
  translateFloating,
  type TransformDrag,
} from '../state/transformOps';
import { optionsOf } from './stroke';
import {
  addGuide,
  addHandle,
  NO_CURSOR,
  pixelCursor,
  type Tool,
  type ToolContext,
  type ToolOverlay,
} from './tool';

/** Background layers get this color in the hole (the secondary color, opaque). */
export const holeColorOf = (ctx: ToolContext): number =>
  ctx.session.constrainColor(((ctx.backgroundColor ?? 0) | 0xff000000) >>> 0);

/**
 * Move tool: drag to move the selected pixels (or, with "Whole layer", the layer content) of
 * every cel in the edit scope. Moves by whole pixels; one undo step per drag (pixels and
 * selection together). A tap without moving changes nothing.
 */
export function createMoveTool(): Tool {
  let session: DocumentSession | null = null;
  let fl: Floating | null = null;
  let lx = 0;
  let ly = 0;
  let moved = false;
  let dirty = false;
  const tool: Tool = {
    id: 'move',
    options: { move: true },
    down(ctx: ToolContext, x: number, y: number) {
      const s = ctx.session;
      const o = optionsOf(ctx);
      const lifted = liftSelection(s, {
        scope: o.editScope,
        wholeLayer: o.moveLayer,
        label: 'Move',
        holeColor: holeColorOf(ctx),
      });
      if (!lifted) return;
      session = s;
      fl = lifted;
      s.setFloating(fl);
      refreshPreview(s);
      lx = x;
      ly = y;
      moved = false;
    },
    move(x: number, y: number) {
      if (!fl || (x === lx && y === ly)) return;
      translateFloating(fl, x - lx, y - ly);
      lx = x;
      ly = y;
      moved = true;
      dirty = true;
    },
    flush() {
      if (dirty && session) refreshPreview(session);
      dirty = false;
    },
    up() {
      const s = session;
      session = null;
      fl = null;
      dirty = false;
      if (!s) return;
      if (moved) applyFloating(s);
      else cancelFloating(s);
    },
    cancel() {
      if (session) cancelFloating(session);
      session = null;
      fl = null;
    },
    preview: (x, y) => pixelCursor(x, y),
  };
  return tool;
}

/**
 * Transform tool: active while a transform is open (Edit > Transform). Drag handles to scale,
 * rotate, skew, distort or warp; drag inside to move; drag outside the box (Scale mode) to
 * rotate. Apply / Cancel (buttons, Enter / Esc) finish it as one undo step or nothing.
 */
export function createTransformTool(getSession?: () => DocumentSession): Tool {
  let session: DocumentSession | null = null;
  let drag: TransformDrag | null = null;
  let dirty = false;
  let hide: Uint8Array | null = null;
  const current = () => session ?? getSession?.() ?? null;
  const tool: Tool = {
    id: 'transform',
    options: { transform: true },
    down(ctx: ToolContext, x: number, y: number) {
      const fl = ctx.session.floating;
      if (!fl) return;
      session = ctx.session;
      const grab = Math.max(0.75, ctx.handleRadius ?? 1);
      drag = beginTransformDrag(fl, x, y, grab, grab * 1.6);
    },
    move(x: number, y: number) {
      if (!drag) return;
      drag.move(x, y);
      dirty = true;
    },
    flush() {
      if (dirty && session) refreshPreview(session);
      dirty = false;
    },
    up() {
      tool.flush?.();
      drag = null;
      session = null;
    },
    cancel() {
      drag = null;
      session = null;
    },
    pending: () => current()?.floating != null,
    commit() {
      current()?.pendingEdit?.commit();
    },
    overlay(out: ToolOverlay) {
      const s = current();
      const fl = s?.floating;
      if (!s || !fl) return;
      out.handleSize = 11;
      // The old selection outline is hidden while transforming (the box shows the shape).
      const n = s.sprite.width * s.sprite.height;
      if (!hide || hide.length !== n) hide = new Uint8Array(n);
      out.selPreview = hide;
      out.selPreviewSerial = 0;
      const st = transformState(fl);
      const p = fl.params;
      if (p.kind === 'mesh' && st.mode === 'warp') {
        const at = (i: number, j: number) => p.pts[j * p.cols + i]!;
        for (let j = 0; j < p.rows; j++) {
          for (let i = 0; i < p.cols; i++) {
            const a = at(i, j);
            if (i + 1 < p.cols)
              addGuide(out, a.x - 0.5, a.y - 0.5, at(i + 1, j).x - 0.5, at(i + 1, j).y - 0.5);
            if (j + 1 < p.rows)
              addGuide(out, a.x - 0.5, a.y - 0.5, at(i, j + 1).x - 0.5, at(i, j + 1).y - 0.5);
          }
        }
      } else {
        const o = outlineOf(p, fl.w, fl.h);
        for (let i = 0; i < o.length; i++) {
          const a = o[i]!;
          const b = o[(i + 1) % o.length]!;
          addGuide(out, a.x - 0.5, a.y - 0.5, b.x - 0.5, b.y - 0.5);
        }
      }
      const rad = 2;
      for (const h of handlesOf(fl, rad * 4)) addHandle(out, h.x - 0.5, h.y - 0.5);
    },
    preview: () => NO_CURSOR,
  };
  return tool;
}

/** Nudge: moves the floating content (or lifts, moves and applies) by one pixel. */
export function nudge(s: DocumentSession, dx: number, dy: number, lift: () => Floating | null) {
  if (s.floating) {
    translateFloating(s.floating, dx, dy);
    refreshPreview(s);
    return;
  }
  const fl = lift();
  if (!fl) return;
  s.setFloating(fl);
  translateFloating(fl, dx, dy);
  applyFloating(s);
}
