import { renderIndexed } from '../core/colorMode';
import type { PixelImage } from '../core/image';
import { clonePalette, type Palette } from '../core/palette';
import { activePaletteOf, type Cel, type ColorMode, type Sprite } from '../core/sprite';
import type { Command } from './command';

/** The palettes of a sprite (palette lock is a preference, not part of undo). */
export interface PaletteState {
  palettes: Palette[];
  activePalette: number;
}

export const capturePalettes = (sprite: Sprite): PaletteState => ({
  palettes: sprite.palettes.map(clonePalette),
  activePalette: sprite.activePalette,
});

const paletteBytes = (s: PaletteState) =>
  s.palettes.reduce((n, p) => n + p.colors.length * 8 + 256, 0);

export function applyPalettes(sprite: Sprite, s: PaletteState): void {
  sprite.palettes = s.palettes.map(clonePalette);
  sprite.activePalette = s.activePalette;
}

/** Re-renders every Indexed cel from its indices with the active palette. */
export function renderAllIndexed(sprite: Sprite): void {
  if (sprite.colorMode !== 'indexed') return;
  const colors = activePaletteOf(sprite).colors;
  for (const cel of sprite.cels.values()) renderIndexed(cel.image, colors);
}

export interface IndexChange {
  image: PixelImage;
  before: Uint8Array;
  after: Uint8Array;
}

/**
 * Any palette change (colors, order, add/remove, rename, switch, new/delete palette) as ONE undo
 * step. In Indexed mode every pixel follows its index: the cels are re-rendered, and edits that
 * move entries carry `indexChanges` so pixels keep their colors.
 */
export class PaletteCommand implements Command {
  readonly byteSize: number;
  readonly structural: boolean;

  constructor(
    readonly label: string,
    private readonly sprite: Sprite,
    private readonly before: PaletteState,
    private readonly after: PaletteState,
    private readonly indexChanges: readonly IndexChange[] = [],
  ) {
    this.byteSize =
      paletteBytes(before) +
      paletteBytes(after) +
      indexChanges.reduce((n, c) => n + c.before.byteLength + c.after.byteLength, 0) +
      64;
    // Indexed pixels change everywhere: views rebuild their textures.
    this.structural = sprite.colorMode === 'indexed';
  }

  private apply(s: PaletteState, which: 'before' | 'after'): void {
    applyPalettes(this.sprite, s);
    for (const c of this.indexChanges) c.image.indices?.set(c[which]);
    renderAllIndexed(this.sprite);
  }

  do(): void {
    this.apply(this.after, 'after');
  }

  undo(): void {
    this.apply(this.before, 'before');
  }
}

/** Color mode, cel images and palettes together (mode conversion, remapping every cel). */
export interface SpriteColorState {
  colorMode: ColorMode;
  cels: Map<string, Cel>;
  palettes: PaletteState;
}

export const captureColorState = (sprite: Sprite): SpriteColorState => ({
  colorMode: sprite.colorMode,
  cels: new Map([...sprite.cels].map(([k, c]) => [k, { ...c }])),
  palettes: capturePalettes(sprite),
});

const stateBytes = (s: SpriteColorState) => {
  let n = paletteBytes(s.palettes);
  for (const c of s.cels.values())
    n += c.image.pixels.byteLength + (c.image.indices?.byteLength ?? 0);
  return n;
};

/**
 * Replaces the color mode, cel images and palettes as ONE undo step. Keeps both states' images
 * (images are never edited in place by this command, so sharing them with history is safe).
 */
export class SpriteColorCommand implements Command {
  readonly structural = true;
  readonly byteSize: number;

  constructor(
    readonly label: string,
    private readonly sprite: Sprite,
    private readonly before: SpriteColorState,
    private readonly after: SpriteColorState,
  ) {
    this.byteSize = stateBytes(before) + stateBytes(after) + 128;
  }

  private apply(s: SpriteColorState): void {
    this.sprite.colorMode = s.colorMode;
    this.sprite.cels = new Map([...s.cels].map(([k, c]) => [k, { ...c }]));
    applyPalettes(this.sprite, s.palettes);
    renderAllIndexed(this.sprite);
  }

  do(): void {
    this.apply(this.after);
  }

  undo(): void {
    this.apply(this.before);
  }
}
