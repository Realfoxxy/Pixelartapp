import { computeFill } from '../tools/bucketTool';
import type { FillRequest, FillResult } from '../tools/tool';

/** Heavy paint work served by the paint worker (also callable directly in tests). */
export const paintOps = {
  fillRegion: (req: FillRequest): FillResult => computeFill(req),
};

export type PaintOps = typeof paintOps;
