import { pickColor } from '../core/pick';
import type { DocumentSession } from '../state/documentSession';
import type { Tool, ToolContext } from './tool';

/** Eyedropper: picks the visible color under the pointer (live while dragging). No undo step. */
export function createEyedropperTool(): Tool {
  let session: DocumentSession | null = null;
  let onPick: ((c: number) => void) | null = null;
  const pick = (x: number, y: number) => {
    if (!session || !onPick) return;
    const c = pickColor(session.sprite, session.activeFrame, x, y);
    if (c !== null) onPick(c);
  };
  return {
    id: 'eyedropper',
    options: {},
    down(ctx: ToolContext, x: number, y: number) {
      session = ctx.session;
      onPick = ctx.onPickColor ?? null;
      pick(x, y);
    },
    move: pick,
    up() {
      session = null;
      onPick = null;
    },
    cancel() {
      session = null;
      onPick = null;
    },
    preview: (x, y) => ({ x, y, w: 1, h: 1, mask: null }),
  };
}
