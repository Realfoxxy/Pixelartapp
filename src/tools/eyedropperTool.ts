import { alpha, TRANSPARENT } from '../core/color';
import { pickColor } from '../core/pick';
import type { DocumentSession } from '../state/documentSession';
import { optionsOf } from './stroke';
import { pixelCursor, type Tool, type ToolContext } from './tool';

/** Color at (x, y): the current layer's exact pixel, or the visible (merged) color. */
export function sampleColor(
  session: DocumentSession,
  x: number,
  y: number,
  mode: 'layer' | 'merged',
): number | null {
  if (mode === 'merged') return pickColor(session.sprite, session.activeFrame, x, y);
  const { width, height } = session.sprite;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const c = session.activeCel.image.pixels[y * width + x]!;
  return alpha(c) === 0 ? TRANSPARENT : c;
}

/**
 * Eyedropper: picks the color under the pointer (live while dragging) from the current layer or
 * the merged image. No undo step.
 */
export function createEyedropperTool(): Tool {
  let session: DocumentSession | null = null;
  let mode: 'layer' | 'merged' = 'merged';
  let onPick: ((c: number) => void) | null = null;
  const pick = (x: number, y: number) => {
    if (!session || !onPick) return;
    const c = sampleColor(session, x, y, mode);
    if (c !== null) onPick(c);
  };
  return {
    id: 'eyedropper',
    options: { sample: true },
    down(ctx: ToolContext, x: number, y: number) {
      session = ctx.session;
      mode = optionsOf(ctx).eyedropperSample;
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
    preview: (x, y) => pixelCursor(x, y),
  };
}
