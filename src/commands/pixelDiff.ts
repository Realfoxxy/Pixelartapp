import { writeRect, type PixelImage } from '../core/image';
import type { Rect } from '../core/rect';
import type { Command } from './command';

/** Stores only the dirty rect's before/after pixels, never a full copy of the image. */
export class PixelDiffCommand implements Command {
  readonly byteSize: number;
  readonly dirty: { image: PixelImage; rect: Rect };

  constructor(
    readonly label: string,
    readonly image: PixelImage,
    readonly rect: Rect,
    private readonly before: Uint32Array,
    private readonly after: Uint32Array,
  ) {
    this.byteSize = before.byteLength + after.byteLength + 64;
    this.dirty = { image, rect };
  }

  do(): void {
    writeRect(this.image.pixels, this.image.width, this.rect, this.after);
  }

  undo(): void {
    writeRect(this.image.pixels, this.image.width, this.rect, this.before);
  }
}
