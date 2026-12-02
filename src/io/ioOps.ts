import type { PixelImage } from '../core/image';
import { exportScaledPng } from './exportPng';

/** Operations served by the IO worker. Pure async functions, also callable directly in tests. */
export const ioOps = {
  exportPng: (a: { image: PixelImage; scale: number }): Promise<Uint8Array> =>
    exportScaledPng(a.image, a.scale),
};

export type IoOps = typeof ioOps;
