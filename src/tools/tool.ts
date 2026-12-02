import type { BrushShape } from '../core/brush';
import type { Rgba } from '../core/color';
import type { DocumentSession } from '../state/documentSession';

export type ToolId = 'pencil' | 'eraser' | 'eyedropper';

/** Which color a pointer stroke uses (mouse right button / pen barrel button = secondary). */
export type StrokeColor = 'primary' | 'secondary';

/** Everything a tool needs for one stroke; filled in at pointerdown. */
export interface ToolContext {
  session: DocumentSession;
  color: Rgba;
  brushSize: number;
  brushShape: BrushShape;
  /** Selection mask (sprite-sized) or null for the whole canvas. */
  mask: Uint8Array | null;
  /** Eyedropper result: sets the color the stroke variant targets (primary or secondary). */
  onPickColor?: (color: Rgba) => void;
}

/** Options a tool exposes in the UI. */
export interface ToolOptionsSchema {
  brushSize?: { min: number; max: number };
  brushShape?: boolean;
}

/**
 * A tool = pointer handlers + options schema + preview overlay.
 * Handlers get sprite pixel coordinates (may be outside the canvas).
 */
export interface Tool {
  readonly id: ToolId;
  readonly options: ToolOptionsSchema;
  down(ctx: ToolContext, x: number, y: number): void;
  move(x: number, y: number): void;
  /** Finishes the stroke and records one undo step (if anything changed). */
  up(): void;
  /** Aborts the stroke: pixels restored, no undo step. */
  cancel(): void;
  /** Preview overlay: brush footprint in sprite pixels around (x, y). */
  preview(x: number, y: number, size: number): { x: number; y: number; w: number; h: number };
}
