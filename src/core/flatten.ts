import { compositeFrame, compositeRegion } from './composite';
import type { PixelImage } from './image';
import type { Rect } from './rect';
import type { Sprite } from './sprite';

/**
 * The visible image of one frame (what PNG export writes): visible layers with their opacity
 * and blend modes, groups composited; hidden and reference layers excluded. See composite.ts.
 */
export function flattenFrame(sprite: Sprite, frame: number): PixelImage {
  return compositeFrame(sprite, frame);
}

/** Same as flattenFrame for the sprite-space rect `r` only (r must lie inside the canvas). */
export function flattenRegion(sprite: Sprite, frame: number, r: Rect): PixelImage {
  return compositeRegion(sprite, frame, r);
}
