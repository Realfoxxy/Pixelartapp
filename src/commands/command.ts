import type { Rect } from '../core/rect';

/** Every edit is a Command. History calls `do`/`undo`; `byteSize` counts toward the undo memory limit. */
export interface Command {
  readonly label: string;
  readonly byteSize: number;
  do(): void;
  undo(): void;
  /** Pixel region changed by do/undo, so views can redraw only that rect. */
  readonly dirty?: { readonly image: object; readonly rect: Rect };
  /** True if do/undo change the sprite's size or replace cels (views must rebuild). */
  readonly structural?: boolean;
  /** Several changed regions (CompoundCommand); views redraw each. */
  readonly dirtyList?: readonly { readonly image: object; readonly rect: Rect }[];
  /** True if do/undo change layers (order, properties, cels): views rebuild their layer list. */
  readonly layers?: boolean;
}

/** Several commands as ONE undo step (e.g. an adjustment applied to every layer). */
export class CompoundCommand implements Command {
  readonly byteSize: number;
  readonly dirtyList: { image: object; rect: Rect }[];
  readonly structural: boolean;
  readonly layers: boolean;

  constructor(
    readonly label: string,
    private readonly parts: readonly Command[],
  ) {
    this.byteSize = parts.reduce((n, c) => n + c.byteSize, 0);
    this.dirtyList = parts.flatMap((c) => (c.dirty ? [c.dirty] : (c.dirtyList ?? [])));
    this.structural = parts.some((c) => c.structural);
    this.layers = parts.some((c) => c.layers);
  }

  do(): void {
    for (const c of this.parts) c.do();
  }

  undo(): void {
    for (let i = this.parts.length - 1; i >= 0; i--) this.parts[i]!.undo();
  }
}
