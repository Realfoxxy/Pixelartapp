import {
  applyMap,
  cleanupTransformed,
  needsRotsprite,
  ROTSPRITE_MAX_AREA,
  rotspriteUpscale,
  transformMap,
  type TransformMap,
  type TransformParams,
} from '../core/transform';

/**
 * Rendering of one floating piece through a transform. Pure (no DOM, no document state), so
 * the paint worker runs the same code for large transforms.
 */
export interface FloatRenderJob {
  params: TransformParams;
  w: number;
  h: number;
  mask: Uint8Array;
  src: Uint32Array;
  srcIdx?: Uint8Array;
  /** Use RotSprite for rotations / skews (else nearest). */
  rotsprite: boolean;
  /** Largest source area that gets RotSprite (above it: nearest + `fallback`). */
  rotspriteMax?: number;
  cleanup: boolean;
}

export interface FloatRender {
  map: TransformMap;
  px: Uint32Array;
  idx?: Uint8Array;
  /** RotSprite was wanted but the source was too large: nearest was used. */
  fallback: boolean;
}

/** True when the result is not a plain move / flip / quarter turn (cleanup applies then). */
export function deforms(p: TransformParams): boolean {
  if (p.kind !== 'affine') return true;
  const quarter = ((p.angle % 90) + 90) % 90 === 0;
  const whole = (v: number) => Number.isInteger(Math.abs(v));
  return !quarter || p.skewX !== 0 || p.skewY !== 0 || !whole(p.sx) || !whole(p.sy);
}

/** `cache.up8` keeps the RotSprite upscale between calls (live previews). */
export function renderFloat(job: FloatRenderJob, cache?: { up8?: Int32Array }): FloatRender {
  const { params, w, h, mask, src } = job;
  const max = job.rotspriteMax ?? ROTSPRITE_MAX_AREA;
  const rot = job.rotsprite && needsRotsprite(params);
  let up8: Int32Array | undefined;
  let fallback = false;
  if (rot && w * h <= max) {
    up8 = cache?.up8 ?? rotspriteUpscale(src, mask, w, h);
    if (cache) cache.up8 = up8;
  } else if (rot) fallback = w * h > ROTSPRITE_MAX_AREA;
  const map = transformMap(params, { w, h, mask, up8 });
  const px = applyMap(map, src, new Uint32Array(map.pos.length));
  if (job.cleanup && deforms(params)) {
    cleanupTransformed(px, map.pos, map.rect.w, map.rect.h, src, w, h);
  }
  const idx = job.srcIdx ? applyMap(map, job.srcIdx, new Uint8Array(map.pos.length)) : undefined;
  return { map, px, idx, fallback };
}
