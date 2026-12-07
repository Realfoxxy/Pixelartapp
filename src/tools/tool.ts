import type { BrushShape } from '../core/brush';
import type { Rgba } from '../core/color';
import type { FillOptions } from '../core/floodFill';
import type { Rect } from '../core/rect';
import type { SelectMaskRequest } from '../core/selectionOps';
import type { DocumentSession } from '../state/documentSession';
import type { ToolOptions } from './toolOptions';

export const TOOL_IDS = [
  'pencil',
  'eraser',
  'line',
  'curve',
  'rectangle',
  'ellipse',
  'contour',
  'polygon',
  'bucket',
  'spray',
  'eyedropper',
  'hand',
  'zoom',
  'selectRect',
  'selectEllipse',
  'selectLasso',
  'selectPolygon',
  'selectWand',
  'selectColor',
  'move',
  'transform',
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

/** The Select tool's methods: one tools-column button, one tool (with its own options) each. */
export const SELECT_METHODS = ['rect', 'ellipse', 'lasso', 'polygon', 'wand', 'color'] as const;
export type SelectMethod = (typeof SELECT_METHODS)[number];
export const SELECT_TOOL: Record<SelectMethod, ToolId> = {
  rect: 'selectRect',
  ellipse: 'selectEllipse',
  lasso: 'selectLasso',
  polygon: 'selectPolygon',
  wand: 'selectWand',
  color: 'selectColor',
};
export const isSelectTool = (id: ToolId): boolean => id.startsWith('select');

/** Which color a pointer stroke uses (mouse right button / pen barrel button = secondary). */
export type StrokeColor = 'primary' | 'secondary';

/** View access for the Hand and Zoom tools (device pixels). */
export interface ViewControl {
  readonly dpr: number;
  getView(): { zoom: number; panX: number; panY: number };
  setView(zoom: number, panX: number, panY: number): void;
  /** Sets the zoom keeping the sprite point under device position (ax, ay) in place. */
  zoomAt(zoom: number, ax: number, ay: number): void;
}

export interface FillRequest {
  pixels: Uint32Array;
  width: number;
  height: number;
  x: number;
  y: number;
  opts: FillOptions;
  sel: Uint8Array | null;
}
export interface FillResult {
  mask: Uint8Array;
  bounds: Rect | null;
}
/** Computes a bucket fill region; may run in a worker (then it returns a promise). */
export type FillRunner = (req: FillRequest) => FillResult | Promise<FillResult>;

/** Magic wand / select by color mask; may run in a worker (then it returns a promise). */
export type SelectMaskRunner = (
  req: SelectMaskRequest,
) => Uint8Array | null | Promise<Uint8Array | null>;

/** Everything a tool needs for one stroke; filled in at pointerdown. */
export interface ToolContext {
  session: DocumentSession;
  color: Rgba;
  /** Mouse button / pen button used: shading steps +1 / -1, the Zoom tool zooms in / out. */
  variant?: StrokeColor;
  brushSize: number;
  brushShape: BrushShape;
  /** Tool options (default: DEFAULT_TOOL_OPTIONS). */
  options?: ToolOptions;
  /** Selection mask (sprite-sized) or null for the whole canvas. */
  mask: Uint8Array | null;
  /** Shift+click: draw a straight line from this point (sprite px) instead of a freehand stroke. */
  lineFrom?: { x: number; y: number } | null;
  /** Background layers: the Eraser paints this color (the secondary color) instead. */
  backgroundColor?: Rgba;
  /** Eyedropper result: sets the color the stroke variant targets (primary or secondary). */
  onPickColor?: (color: Rgba) => void;
  /** Grab radius of on-canvas handles (curve, polygon), in sprite px. */
  handleRadius?: number;
  /** Hand / Zoom tools. */
  view?: ViewControl;
  /** Bucket fill region computation (default: synchronous, on this thread). */
  runFill?: FillRunner;
  /** Magic wand / select by color computation (default: synchronous, on this thread). */
  runSelectMask?: SelectMaskRunner;
  /** Random source in [0, 1) (Spray; tests pass a seeded one). */
  random?: () => number;
  /** Shape tools redraw on flush() instead of on every move() (one redraw per pointer event). */
  batchMoves?: boolean;
}

export interface LineInfo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Options a tool exposes in the UI (the context toolbar shows these groups). */
export interface ToolOptionsSchema {
  brushSize?: { min: number; max: number };
  brushShape?: boolean;
  ink?: boolean;
  pixelPerfect?: boolean;
  lineSnap?: boolean;
  shape?: boolean;
  fill?: boolean;
  bucket?: boolean;
  spray?: boolean;
  sample?: boolean;
  zoom?: boolean;
  /** Select tool: mode toggles plus the method's own options. */
  select?: SelectMethod;
  /** Move tool: selection / whole layer, scope, 1 px nudge buttons. */
  move?: boolean;
  /** Transform tool: modes, angle / skew inputs, flips, Apply / Cancel. */
  transform?: boolean;
}

/** On-canvas helpers drawn by the renderer (sprite px; handles at pixel centres). */
export interface ToolOverlay {
  /** Up to MAX_HANDLES points, x/y interleaved. */
  readonly handles: Float32Array;
  handleCount: number;
  /** Up to MAX_GUIDES segments (x0, y0, x1, y1). */
  readonly guides: Float32Array;
  guideCount: number;
  /** Half size of handle squares in CSS px (7 = curve points; bigger for touch transforms). */
  handleSize: number;
  /** Dashed rectangle (selection preview); w = 0 = none. */
  readonly rect: Rect;
  /** Live selection shape (sprite-sized mask) shown instead of the selection; null = none. */
  selPreview: Uint8Array | null;
  /** Bumped whenever selPreview's contents change (the view re-uploads it). */
  selPreviewSerial: number;
}

export const MAX_HANDLES = 24;
export const MAX_GUIDES = 48;

export const createOverlay = (): ToolOverlay => ({
  handles: new Float32Array(MAX_HANDLES * 2),
  handleCount: 0,
  guides: new Float32Array(MAX_GUIDES * 4),
  guideCount: 0,
  handleSize: 7,
  rect: { x: 0, y: 0, w: 0, h: 0 },
  selPreview: null,
  selPreviewSerial: 0,
});

export function clearOverlay(o: ToolOverlay): void {
  o.handleCount = 0;
  o.guideCount = 0;
  o.rect.w = o.rect.h = 0;
  o.selPreview = null;
  o.handleSize = 7;
}

export function addHandle(o: ToolOverlay, x: number, y: number): void {
  if (o.handleCount >= MAX_HANDLES) return;
  o.handles[o.handleCount * 2] = x;
  o.handles[o.handleCount * 2 + 1] = y;
  o.handleCount++;
}

export function addGuide(o: ToolOverlay, x0: number, y0: number, x1: number, y1: number): void {
  if (o.guideCount >= MAX_GUIDES) return;
  const i = o.guideCount * 4;
  o.guides[i] = x0;
  o.guides[i + 1] = y0;
  o.guides[i + 2] = x1;
  o.guides[i + 3] = y1;
  o.guideCount++;
}

/** Cursor-relevant options. */
export interface PreviewOptions {
  brushSize: number;
  brushShape: BrushShape;
  brushAngle: number;
  sprayRadius: number;
}

/**
 * A tool = pointer handlers + options schema + preview overlay.
 * Handlers get sprite pixel coordinates (may be outside the canvas) and device coordinates.
 */
export interface Tool {
  readonly id: ToolId;
  readonly options: ToolOptionsSchema;
  /** Uses ctx.view and device coordinates (Hand, Zoom): never edits pixels. */
  readonly navigates?: boolean;
  down(ctx: ToolContext, x: number, y: number, devX?: number, devY?: number): void;
  move(x: number, y: number, devX?: number, devY?: number): void;
  /** Finishes the gesture. Records one undo step, unless the tool is now pending. */
  up(): void;
  /** Aborts the stroke (and a pending shape): pixels restored, no undo step. */
  cancel(): void;
  /** Applies moves batched since the last flush (ctx.batchMoves); up() flushes too. */
  flush?(): void;
  /** Called every animation frame while a stroke is active (Spray). */
  tick?(dtMs: number): void;
  /** True while a shape waits for more input or Commit (Curve, Polygon). */
  pending?(): boolean;
  /** Commits a pending shape as one undo step. */
  commit?(): void;
  /**
   * Hold-to-straighten: replaces the freehand stroke so far with a straight line from the stroke
   * start to the current point; later move() calls move the end point. Returns false if the
   * tool has no line mode (or is already in it).
   */
  straighten?(): boolean;
  /** Current straight line (sprite px) into `out`; false when not in line mode. */
  lineInfo?(out: LineInfo): boolean;
  /** Handles, guides and rectangles to draw over the canvas. */
  overlay?(out: ToolOverlay): void;
  /** Cursor: brush footprint in sprite pixels around (x, y). */
  preview(x: number, y: number, o: PreviewOptions): CursorShape;
}

/** Brush cursor: a w x h box in sprite pixels; `mask` (w*h, 1 = painted) outlines its shape. */
export interface CursorShape {
  x: number;
  y: number;
  w: number;
  h: number;
  /** null = the whole box. */
  mask: Uint8Array | null;
}

/** 1 x 1 cursor (single-pixel tools). */
export const pixelCursor = (x: number, y: number): CursorShape => ({
  x,
  y,
  w: 1,
  h: 1,
  mask: null,
});
/** No cursor. */
export const NO_CURSOR: CursorShape = { x: 0, y: 0, w: 0, h: 0, mask: null };
