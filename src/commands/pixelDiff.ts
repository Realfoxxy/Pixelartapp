import { writeRect, type PixelImage } from '../core/image';
import type { Rect } from '../core/rect';
import { writeMaskRect } from '../core/selection';
import type { Command } from './command';

/**
 * Stores only the dirty rect's before/after pixels, never a full copy of the image. Indexed
 * images also store the rect's before/after palette indices.
 */
export class PixelDiffCommand implements Command {
  readonly byteSize: number;
  readonly dirty: { image: PixelImage; rect: Rect };

  constructor(
    readonly label: string,
    readonly image: PixelImage,
    readonly rect: Rect,
    private readonly before: Uint32Array,
    private readonly after: Uint32Array,
    private readonly indexBefore?: Uint8Array,
    private readonly indexAfter?: Uint8Array,
  ) {
    this.byteSize =
      before.byteLength +
      after.byteLength +
      (indexBefore?.byteLength ?? 0) +
      (indexAfter?.byteLength ?? 0) +
      64;
    this.dirty = { image, rect };
  }

  do(): void {
    writeRect(this.image.pixels, this.image.width, this.rect, this.after);
    if (this.image.indices && this.indexAfter)
      writeMaskRect(this.image.indices, this.image.width, this.rect, this.indexAfter);
  }

  undo(): void {
    writeRect(this.image.pixels, this.image.width, this.rect, this.before);
    if (this.image.indices && this.indexBefore)
      writeMaskRect(this.image.indices, this.image.width, this.rect, this.indexBefore);
  }
}
