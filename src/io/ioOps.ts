import type { Rgba } from '../core/color';
import type { PixelImage } from '../core/image';
import { downsample, extractPalette, type ExtractOptions } from '../core/quantize';
import { FileError } from './errors';
import { encodePalette, parsePaletteFile, type PaletteFormat } from './paletteFormats';
import { decodeWithBrowser } from './bitmapDecode';
import { exportScaledPng } from './exportPng';
import { sniffImage, type ImageFormat } from './imageSniff';
import { decodePng } from './png';

/** Operations served by the IO worker. Pure async functions, also callable directly in tests. */
/** Largest reference layer image kept from "Extract palette" (4 MB of RGBA). */
export const REFERENCE_MAX_PIXELS = 1024 * 1024;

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

  /** Palette file (.gpl, .pal, .hex, .png, .ase), detected from its bytes; <= 1 MB. */
  parsePalette: (a: { bytes: Uint8Array }) => parsePaletteFile(a.bytes),

  encodePalette: (a: { format: PaletteFormat; name: string; colors: Rgba[] }) =>
    encodePalette(a.format, a.name, a.colors),

  /**
   * Reference image for palette extraction: decoded with the same checks as any image
   * (<= 20 MB, <= 4096x4096), then downsized for display and extraction.
   */
  decodeReference: async (a: {
    bytes: Uint8Array;
  }): Promise<{
    width: number;
    height: number;
    pixels: Uint32Array;
    uniqueCount: number;
    /** The image for a reference layer: at most REFERENCE_MAX_PIXELS (nearest downscale). */
    full: { width: number; height: number; pixels: Uint32Array };
  }> => {
    const { image } = await ioOps.decodeImage(a);
    const small = downsample(image.pixels, image.width, image.height);
    const pixels = small.pixels === image.pixels ? image.pixels.slice() : small.pixels;
    const full = downsample(image.pixels, image.width, image.height, REFERENCE_MAX_PIXELS);
    const { uniqueCount } = extractPalette(pixels, {
      method: 'exact',
      count: 16,
      ignoreTransparent: true,
      mergeDeltaE: 0,
      sort: 'none',
    });
    return { width: small.width, height: small.height, pixels, uniqueCount, full };
  },

  /** Palette extraction on already downsized pixels (the UI keeps a copy and sends it). */
  extractPalette: (a: { pixels: Uint32Array; opts: ExtractOptions }) => {
    if (a.pixels.length > 512 * 512) throw new FileError('too-large-dimensions', 'extract');
    return extractPalette(a.pixels, a.opts);
  },
};

export type IoOps = typeof ioOps;
