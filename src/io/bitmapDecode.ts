import type { PixelImage } from '../core/image';
import { MAX_SPRITE_SIZE } from '../core/limits';
import { FileError } from './errors';
import { IMAGE_MIME, type ImageFormat } from './imageSniff';

/**
 * Decodes GIF/JPEG/WebP with the browser's decoder (first frame), inside a worker:
 * createImageBitmap without colour-space conversion or premultiplication, then the pixels are read
 * through WebGL2 (UNPACK_PREMULTIPLY_ALPHA false), never from a 2D canvas, so semi-transparent
 * values stay exact.
 */
export async function decodeWithBrowser(
  bytes: Uint8Array,
  format: ImageFormat,
): Promise<PixelImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(
      new Blob([bytes as Uint8Array<ArrayBuffer>], { type: IMAGE_MIME[format] }),
      {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      },
    );
  } catch (e) {
    throw new FileError('corrupt', `createImageBitmap: ${String(e)}`);
  }
  try {
    const { width, height } = bitmap;
    if (width < 1 || height < 1 || width > MAX_SPRITE_SIZE || height > MAX_SPRITE_SIZE) {
      throw new FileError('too-large-dimensions', `${width}x${height}`);
    }
    return { width, height, pixels: readBitmapPixels(bitmap) };
  } finally {
    bitmap.close();
  }
}

function readBitmapPixels(bitmap: ImageBitmap): Uint32Array {
  const { width, height } = bitmap;
  if (typeof OffscreenCanvas === 'undefined')
    throw new FileError('decode-failed', 'no OffscreenCanvas');
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, antialias: false });
  if (!gl) throw new FileError('decode-failed', 'no WebGL2 in worker');
  const tex = gl.createTexture();
  const fb = gl.createFramebuffer();
  try {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new FileError('decode-failed', 'framebuffer incomplete');
    }
    const out = new Uint8Array(width * height * 4);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    // Framebuffer row 0 = first uploaded row = top of the image (no flip).
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    if (gl.getError() !== gl.NO_ERROR) throw new FileError('decode-failed', 'readPixels failed');
    return new Uint32Array(out.buffer);
  } finally {
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(tex);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
