import type { PixelImage } from '../core/image';
import { decodeWithBrowser } from './bitmapDecode';
import { exportScaledPng } from './exportPng';
import { sniffImage, type ImageFormat } from './imageSniff';
import { decodePng } from './png';

/** Operations served by the IO worker. Pure async functions, also callable directly in tests. */
export const ioOps = {
  exportPng: (a: { image: PixelImage; scale: number }): Promise<Uint8Array> =>
    exportScaledPng(a.image, a.scale),

  /** Validates the header first (format, <= 20 MB, <= 4096x4096), then decodes. */
  decodeImage: async (a: {
    bytes: Uint8Array;
  }): Promise<{ format: ImageFormat; image: PixelImage }> => {
    const info = sniffImage(a.bytes);
    const image =
      info.format === 'png'
        ? await decodePng(a.bytes)
        : await decodeWithBrowser(a.bytes, info.format);
    return { format: info.format, image };
  },
};

export type IoOps = typeof ioOps;
