import { createImage, type PixelImage } from './image';
import { isValidSpriteSize, MAX_SPRITE_SIZE } from './limits';
import { newId } from './id';
import { defaultPalette, type Palette } from './palette';

/**
 * - rgba: free 32-bit color.
 * - indexed: every cel also holds palette indices (PixelImage.indices, the source of truth); its
 *   RGBA pixels are always the active palette's colors for those indices.
 * - grayscale: RGBA pixels with r = g = b (alpha kept).
 */
export const COLOR_MODES = ['rgba', 'indexed', 'grayscale'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

export interface Layer {
  readonly id: string;
  name: string;
  visible: boolean;
  /** 0–255 */
  opacity: number;
}

export interface Frame {
  /** Display time in milliseconds. */
  duration: number;
}

/** The image of one layer in one frame. Positioned at (x, y) in sprite space. */
export interface Cel {
  readonly layerId: string;
  readonly frame: number;
  x: number;
  y: number;
  image: PixelImage;
}

export interface Sprite {
  /** Changed only by canvas-size commands. */
  width: number;
  height: number;
  colorMode: ColorMode;
  /** At least one. Indexed sprites use the active one. */
  palettes: Palette[];
  activePalette: number;
  /** Tools may only draw with colors of the active palette (always true in effect for Indexed). */
  paletteLock: boolean;
  layers: Layer[];
  frames: Frame[];
  /** Keyed by celKey(layerId, frame). Missing = empty cel. */
  cels: Map<string, Cel>;
}

export const celKey = (layerId: string, frame: number): string => `${layerId}:${frame}`;

export { newId };

/** New sprite with one layer, one frame and one transparent, sprite-sized cel. */
export function createSprite(width: number, height: number): Sprite {
  if (!isValidSpriteSize(width, height)) {
    throw new RangeError(`Sprite size must be 1–${MAX_SPRITE_SIZE} px, got ${width}x${height}`);
  }
  const layer: Layer = { id: newId('layer'), name: 'Layer 1', visible: true, opacity: 255 };
  const cel: Cel = { layerId: layer.id, frame: 0, x: 0, y: 0, image: createImage(width, height) };
  return {
    width,
    height,
    colorMode: 'rgba',
    palettes: [defaultPalette()],
    activePalette: 0,
    paletteLock: false,
    layers: [layer],
    frames: [{ duration: 100 }],
    cels: new Map([[celKey(layer.id, 0), cel]]),
  };
}

export function getCel(sprite: Sprite, layerId: string, frame: number): Cel | undefined {
  return sprite.cels.get(celKey(layerId, frame));
}

/** The palette tools and Indexed pixels use. */
export const activePaletteOf = (sprite: Sprite): Palette =>
  sprite.palettes[sprite.activePalette] ?? sprite.palettes[0]!;

/** Rough RAM estimate: width x height x 4 bytes x non-empty cels (CLAUDE.md). */
export function estimateMemoryBytes(sprite: Sprite): number {
  let bytes = 0;
  for (const cel of sprite.cels.values()) bytes += cel.image.width * cel.image.height * 4;
  return bytes;
}

/** True if every cel is fully transparent (nothing would be lost by discarding the sprite). */
export function isSpriteBlank(sprite: Sprite): boolean {
  for (const cel of sprite.cels.values()) {
    const px = cel.image.pixels;
    for (let i = 0; i < px.length; i++) if (px[i] !== 0) return false;
  }
  return true;
}

/** New one-layer, one-frame sprite whose cel takes ownership of `image`. */
export function createSpriteFromImage(image: PixelImage): Sprite {
  const sprite = createSprite(image.width, image.height);
  const cel = sprite.cels.values().next().value!;
  cel.image = image;
  return sprite;
}
