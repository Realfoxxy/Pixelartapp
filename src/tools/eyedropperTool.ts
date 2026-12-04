import { alpha, TRANSPARENT } from '../core/color';
import { referencePixelAt } from '../core/composite';
import { pickColor } from '../core/pick';
import { getCel } from '../core/sprite';
import type { DocumentSession } from '../state/documentSession';
import { optionsOf } from './stroke';
import type { EyedropperSample } from './toolOptions';
import { pixelCursor, type Tool, type ToolContext } from './tool';

/**
 * Color at (x, y): the current layer's exact pixel (a reference layer's image pixel under it),
 * the visible (merged) color, or the merged color including reference layers.
 */
export function sampleColor(
  session: DocumentSession,
  x: number,
  y: number,
  mode: EyedropperSample,
): number | null {
  const sp = session.sprite;
  if (mode !== 'layer') return pickColor(sp, session.activeFrame, x, y, mode === 'reference');
  const { width, height } = sp;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const layer = session.activeLayer;
  let c: number;
  if (layer.reference) {
    const i = referencePixelAt(layer.reference, x, y);
    c = i < 0 ? TRANSPARENT : layer.reference.image.pixels[i]!;
  } else {
    const cel = getCel(sp, layer.id, session.activeFrame);
    if (!cel) return pickColor(sp, session.activeFrame, x, y); // a group: what it shows
    c = cel.image.pixels[y * width + x]!;
  }
  return alpha(c) === 0 ? TRANSPARENT : c;
}

/**
 * Eyedropper: picks the color under the pointer (live while dragging) from the current layer or
 * the merged image. No undo step.
 */
export function createEyedropperTool(): Tool {
  let session: DocumentSession | null = null;
  let mode: EyedropperSample = 'merged';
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
