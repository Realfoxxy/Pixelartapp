import { emptyRect, isEmptyRect, unionInto, type Rect } from '../core/rect';
import { readMaskRect, writeMaskRect, type Selection } from '../core/selection';
import type { Command } from './command';

/** Where a selection lives (a document session); keeps this module free of state imports. */
export interface SelectionHost {
  readonly sprite: { readonly width: number; readonly height: number };
  selection: Selection;
}

/** Compact snapshot: only the mask bytes inside the union of the old and new bounding boxes. */
interface MaskPatch {
  none: boolean;
  bounds: Rect;
  bytes: Uint8Array;
}

/**
 * Create / change / clear the selection as one undo step. Stores only the bytes inside the union
 * of both bounding boxes (outside them both masks are 0 by the Selection invariant).
 */
export class SetSelectionCommand implements Command {
  readonly byteSize: number;
  private readonly before: MaskPatch;
  private readonly after: MaskPatch;
  private readonly rect: Rect;

  constructor(
    readonly label: string,
    private readonly host: SelectionHost,
    prev: Selection,
    next: Selection,
  ) {
    const rect = emptyRect();
    unionInto(rect, prev.bounds.x, prev.bounds.y, prev.bounds.w, prev.bounds.h);
    unionInto(rect, next.bounds.x, next.bounds.y, next.bounds.w, next.bounds.h);
    this.rect = rect;
    const w = host.sprite.width;
    const snap = (s: Selection): MaskPatch => ({
      none: s.mask === null,
      bounds: { ...s.bounds },
      bytes: s.mask && !isEmptyRect(rect) ? readMaskRect(s.mask, w, rect) : new Uint8Array(0),
    });
    this.before = snap(prev);
    this.after = snap(next);
    this.byteSize = this.before.bytes.byteLength + this.after.bytes.byteLength + 96;
  }

  private restore(p: MaskPatch): void {
    if (p.none) {
      this.host.selection = { mask: null, bounds: emptyRect() };
      return;
    }
    const { width, height } = this.host.sprite;
    const mask = new Uint8Array(width * height);
    writeMaskRect(mask, width, this.rect, p.bytes);
    this.host.selection = { mask, bounds: { ...p.bounds } };
  }

  do(): void {
    this.restore(this.after);
  }

  undo(): void {
    this.restore(this.before);
  }
}
