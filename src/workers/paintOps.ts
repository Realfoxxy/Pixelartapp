import { remapPixels, type DitherMethod, type RemapResult } from '../core/remap';
import { computeFill } from '../tools/bucketTool';
import type { FillRequest, FillResult } from '../tools/tool';

/** Heavy paint work served by the paint worker (also callable directly in tests). */
export const paintOps = {
  fillRegion: (req: FillRequest): FillResult => computeFill(req),
  remap: (r: RemapRequest): RemapResult =>
    remapPixels(r.pixels, r.width, r.height, r.colors, r.method, r.mask),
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
