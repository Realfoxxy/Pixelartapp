import type { BlendMode } from './blend';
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

/**
 * - normal: pixels in cels (sprite-sized, at 0,0).
 * - group: no pixels; its children are composited together, then blended with the group's
 *   opacity and blend mode.
 * - reference: an imported image shown for tracing and color picking; never exported, never
 *   drawn on. Its image lives in `reference` (RGBA even in Indexed mode), not in cels.
 * - background: opaque, always the bottom layer (at most one), cannot be moved.
 */
export const LAYER_TYPES = ['normal', 'group', 'reference', 'background'] as const;
export type LayerType = (typeof LAYER_TYPES)[number];

/** Image of a reference layer: placed at (x, y) in sprite px, shown `scale` times its size. */
export interface ReferenceImage {
  image: PixelImage;
  x: number;
  y: number;
  /** Display scale (> 0). View only: the image's own pixels never change. */
  scale: number;
  /** true = smooth (bilinear) display, false = nearest. */
  smooth: boolean;
}

/** Max length of a layer name (user text). */
export const MAX_LAYER_NAME = 64;

/** User text without control and bidi-override characters, trimmed, at most `max` characters. */
export function cleanUserText(s: string, max: number, fallback: string): string {
  // eslint-disable-next-line no-control-regex
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, '').trim();
  const out = Array.from(t).slice(0, max).join('');
  return out || fallback;
}

/**
 * Layers live in `Sprite.layers`, bottom first. Groups: the descendants of a group are the
 * contiguous run directly below it in that array (see layers.ts).
 */
export interface Layer {
  readonly id: string;
  name: string;
  type: LayerType;
  visible: boolean;
  /** Locked layers refuse drawing and pixel edits. */
  locked: boolean;
  /** 0–255 */
  opacity: number;
  blendMode: BlendMode;
  /** Group this layer belongs to; null = top level. */
  parentId: string | null;
  /** Groups: children hidden in the Layers panel. */
  collapsed: boolean;
  /** Reference layers only. */
  reference?: ReferenceImage;
}

/** A new top-level layer with default properties. */
export function createLayer(name: string, type: LayerType = 'normal'): Layer {
  return {
    id: newId('layer'),
    name,
    type,
    visible: true,
    locked: false,
    opacity: 255,
    blendMode: 'normal',
    parentId: null,
    collapsed: false,
  };
}

/**
 * Cleans user text for a layer name: control and bidi-override characters removed, whitespace collapsed at the
 * ends, at most MAX_LAYER_NAME characters. Empty results give `fallback`.
 */
export function cleanLayerName(s: string, fallback = 'Layer'): string {
  return cleanUserText(s, MAX_LAYER_NAME, fallback);
}

/** Cleans user text for a tag name (same rules as layer names). */
export function cleanTagName(s: string, fallback = 'Tag'): string {
  return cleanUserText(s, MAX_TAG_NAME, fallback);
}

export interface Frame {
  /** Display time in milliseconds (MIN_FRAME_MS–MAX_FRAME_MS). */
  duration: number;
}

export const MIN_FRAME_MS = 1;
export const MAX_FRAME_MS = 65535;
export const DEFAULT_FRAME_MS = 100;

/** Playback direction of a tag. */
export const TAG_DIRECTIONS = ['forward', 'reverse', 'pingpong', 'pingpongReverse'] as const;
export type TagDirection = (typeof TAG_DIRECTIONS)[number];

export const MAX_TAG_NAME = 64;
export const MAX_TAGS = 256;
/** Repeat count of a tag: 0 = forever. */
export const MAX_TAG_REPEAT = 1000;

/** A named frame range (inclusive) with a color, a direction and a repeat count. */
export interface Tag {
  readonly id: string;
  name: string;
  from: number;
  to: number;
  /** Packed RGBA (opaque); drawn on canvas, never themed. */
  color: number;
  direction: TagDirection;
  /** 0 = forever. */
  repeat: number;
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
  /**
   * Keyed by celKey(layerId, frame). Missing = empty cel (costs nothing). Linked cels share the
   * same PixelImage object: editing one changes every frame that links to it.
   */
  cels: Map<string, Cel>;
  /** Named frame ranges, in order of creation. */
  tags: Tag[];
  /** Named selections saved in the project ("character face"), to reselect the same area. */
  selections: NamedSelection[];
}

/** A saved selection: a sprite-sized 0/1 mask (never changed in place; replaced on edits). */
export interface NamedSelection {
  readonly id: string;
  name: string;
  readonly mask: Uint8Array;
}

export const MAX_NAMED_SELECTIONS = 64;
export const MAX_SELECTION_NAME = 64;

export function cleanSelectionName(s: string, fallback = 'Selection'): string {
  return cleanUserText(s, MAX_SELECTION_NAME, fallback);
}

export const celKey = (layerId: string, frame: number): string => `${layerId}:${frame}`;

export { newId };

/** New sprite with one layer, one frame and one transparent, sprite-sized cel. */
export function createSprite(width: number, height: number): Sprite {
  if (!isValidSpriteSize(width, height)) {
    throw new RangeError(`Sprite size must be 1–${MAX_SPRITE_SIZE} px, got ${width}x${height}`);
  }
  const layer = createLayer('Layer 1');
  const cel: Cel = { layerId: layer.id, frame: 0, x: 0, y: 0, image: createImage(width, height) };
  return {
    width,
    height,
    colorMode: 'rgba',
    palettes: [defaultPalette()],
    activePalette: 0,
    paletteLock: false,
    layers: [layer],
    frames: [{ duration: DEFAULT_FRAME_MS }],
    cels: new Map([[celKey(layer.id, 0), cel]]),
    tags: [],
    selections: [],
  };
}

export function getCel(sprite: Sprite, layerId: string, frame: number): Cel | undefined {
  return sprite.cels.get(celKey(layerId, frame));
}

/** The palette tools and Indexed pixels use. */
export const activePaletteOf = (sprite: Sprite): Palette =>
  sprite.palettes[sprite.activePalette] ?? sprite.palettes[0]!;

/**
 * Rough RAM estimate: width x height x 4 bytes x cels (CLAUDE.md), plus reference images. Empty
 * cels (missing, or fully transparent) and linked cels (a shared image counts once) cost nothing
 * extra.
 */
export function estimateMemoryBytes(sprite: Sprite): number {
  let bytes = 0;
  const seen = new Set<PixelImage>();
  for (const cel of sprite.cels.values()) {
    const img = cel.image;
    if (seen.has(img)) continue;
    seen.add(img);
    if (!isImageBlank(img)) bytes += img.width * img.height * 4;
  }
  for (const l of sprite.layers) {
    const r = l.reference?.image;
    if (r) bytes += r.width * r.height * 4;
  }
  return bytes;
}

export function isImageBlank(image: PixelImage): boolean {
  const px = image.pixels;
  for (let i = 0; i < px.length; i++) if (px[i] !== 0) return false;
  return true;
}

/** True if every cel is fully transparent (nothing would be lost by discarding the sprite). */
export function isSpriteBlank(sprite: Sprite): boolean {
  for (const cel of sprite.cels.values()) if (!isImageBlank(cel.image)) return false;
  return !sprite.layers.some((l) => l.reference);
}

/** New one-layer, one-frame sprite whose cel takes ownership of `image`. */
export function createSpriteFromImage(image: PixelImage): Sprite {
  const sprite = createSprite(image.width, image.height);
  const cel = sprite.cels.values().next().value!;
  cel.image = image;
  return sprite;
}
