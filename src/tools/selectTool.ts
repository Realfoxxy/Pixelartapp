import { emptyRect } from '../core/rect';
import { noSelection, rectSelection } from '../core/selection';
import { dragRect } from '../core/shapes';
import type { DocumentSession } from '../state/documentSession';
import { pixelCursor, type Tool, type ToolContext, type ToolOverlay } from './tool';

/**
 * Rectangle Select (basic; the full selection toolset comes in Phase 6): drag a rectangle to
 * replace the selection (one undo step). A tap without dragging clears the selection.
 */
export function createRectSelectTool(): Tool {
  let session: DocumentSession | null = null;
  const r = emptyRect();
  let x0 = 0;
  let y0 = 0;
  let moved = false;
  return {
    id: 'rectSelect',
    options: {},
    down(ctx: ToolContext, x: number, y: number) {
      session = ctx.session;
      x0 = x;
      y0 = y;
      moved = false;
      dragRect(x0, y0, x, y, false, false, r);
    },
    move(x: number, y: number) {
      if (!session) return;
      if (x !== x0 || y !== y0) moved = true;
      dragRect(x0, y0, x, y, false, false, r);
    },
    up() {
      const s = session;
      session = null;
      if (!s) return;
      const { width, height } = s.sprite;
      if (!moved) s.setSelection(noSelection(), 'Deselect');
      else s.setSelection(rectSelection(width, height, r), 'Select');
    },
    cancel() {
      session = null;
    },
    overlay(out: ToolOverlay) {
      if (!session) return;
      out.rect.x = r.x;
      out.rect.y = r.y;
      out.rect.w = r.w;
      out.rect.h = r.h;
    },
    preview: (x, y) => pixelCursor(x, y),
  };
}
