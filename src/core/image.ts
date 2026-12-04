import type { Rect } from './rect';

/**
 * An RGBA image: straight-alpha pixels packed as described in color.ts. In Indexed mode it also
 * has `indices` (one palette index per pixel, the source of truth); `pixels` then always holds
 * the palette colors of those indices, so tools and the renderer can keep working on RGBA.
 */
export interface PixelImage {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint32Array;
  readonly indices?: Uint8Array;
}

export function createImage(width: number, height: number): PixelImage {
  return { width, height, pixels: new Uint32Array(width * height) };
}

/** RGBA8 byte view of an image's pixels (shares memory, no copy). */
export function bytesOf(image: PixelImage): Uint8Array {
  return new Uint8Array(image.pixels.buffer, image.pixels.byteOffset, image.pixels.byteLength);
}

/** Copies the pixels inside `r` out of `src` (row-major, r.w * r.h). */
export function readRect(src: Uint32Array, srcWidth: number, r: Rect): Uint32Array {
  const out = new Uint32Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) {
    const start = (r.y + y) * srcWidth + r.x;
    out.set(src.subarray(start, start + r.w), y * r.w);
  }
  return out;
}

/** Writes `data` (r.w * r.h, row-major) into `dst` at `r`. */
export function writeRect(dst: Uint32Array, dstWidth: number, r: Rect, data: Uint32Array): void {
  for (let y = 0; y < r.h; y++) {
    dst.set(data.subarray(y * r.w, (y + 1) * r.w), (r.y + y) * dstWidth + r.x);
  }
}
