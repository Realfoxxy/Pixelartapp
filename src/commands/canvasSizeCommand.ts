import type { CanvasState } from '../core/canvasSize';
import type { Selection } from '../core/selection';
import type { Sprite } from '../core/sprite';
import type { Command } from './command';

export interface CanvasHost {
  readonly sprite: Sprite;
  selection: Selection;
}

const stateBytes = (s: CanvasState) => {
  let n = s.selection.mask?.byteLength ?? 0;
  for (const c of s.cels.values())
    n += c.image.pixels.byteLength + (c.image.indices?.byteLength ?? 0);
  return n;
};

/**
 * Canvas Size as ONE undo step. Keeps the full cels of both states, so pixels cropped away come
 * back exactly on undo.
 */
export class CanvasSizeCommand implements Command {
  readonly structural = true;
  readonly byteSize: number;

  constructor(
    readonly label: string,
    private readonly host: CanvasHost,
    private readonly before: CanvasState,
    private readonly after: CanvasState,
  ) {
    this.byteSize = stateBytes(before) + stateBytes(after) + 128;
  }

  private apply(s: CanvasState): void {
    const sp = this.host.sprite;
    sp.width = s.width;
    sp.height = s.height;
    sp.cels = new Map(s.cels);
    sp.selections = s.selections.slice();
    this.host.selection = s.selection;
  }

  do(): void {
    this.apply(this.after);
  }

  undo(): void {
    this.apply(this.before);
  }
}

/**
 * Captures the current state. The cels map is copied; images are shared, which is safe because
 * undo order guarantees an image is only edited while its state is the current one.
 */
export const captureCanvas = (host: CanvasHost): CanvasState => ({
  width: host.sprite.width,
  height: host.sprite.height,
  cels: new Map(host.sprite.cels),
  selection: host.selection,
  selections: host.sprite.selections.slice(),
});
