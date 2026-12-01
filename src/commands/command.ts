import type { Rect } from '../core/rect';

/** Every edit is a Command. History calls `do`/`undo`; `byteSize` counts toward the undo memory limit. */
export interface Command {
  readonly label: string;
  readonly byteSize: number;
  do(): void;
  undo(): void;
  /** Pixel region changed by do/undo, so views can redraw only that rect. */
  readonly dirty?: { readonly image: object; readonly rect: Rect };
}
