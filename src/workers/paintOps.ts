import { remapPixels, type DitherMethod, type RemapResult } from '../core/remap';
import { thumbnail } from '../core/thumbnail';
import { computeFill } from '../tools/bucketTool';
import { computeSelectMask, type SelectMaskRequest } from '../core/selectionOps';
import { renderFloat, type FloatRender, type FloatRenderJob } from '../state/floatRender';
import type { FillRequest, FillResult } from '../tools/tool';

/** Heavy paint work served by the paint worker (also callable directly in tests). */
export const paintOps = {
  fillRegion: (req: FillRequest): FillResult => computeFill(req),
  selectMask: (req: SelectMaskRequest): Uint8Array | null => computeSelectMask(req),
  /** Large transforms (and RotSprite of big selections) on Apply. */
  renderFloat: (job: FloatRenderJob): FloatRender => renderFloat(job),
  remap: (r: RemapRequest): RemapResult =>
    remapPixels(r.pixels, r.width, r.height, r.colors, r.method, r.mask),
  /** Layer thumbnail (nearest downscale). */
  thumbnail: (r: { width: number; height: number; pixels: Uint32Array; max: number }) =>
    thumbnail(r, r.max),
};

export type PaintOps = typeof paintOps;

export interface RemapRequest {
  pixels: Uint32Array;
  width: number;
  height: number;
  colors: number[];
  method: DitherMethod;
  mask: Uint8Array | null;
}
