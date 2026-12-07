import {
  BRUSH_SHAPES,
  clampBrushSize,
  MAX_BRUSH_SIZE,
  stepBrushSize,
  type BrushShape,
} from '../core/brush';
import { INK_MODES, MAX_RAMP } from '../core/ink';
import { SELECT_MODES } from '../core/selectionOps';
import { SELECT_METHODS, TOOL_IDS, type ToolId } from './tool';
import {
  bool,
  defaultToolOptions,
  EYEDROPPER_SAMPLES,
  int,
  oneOf,
  PIXEL_PERFECT_TOOLS,
  ROTATE_ALGOS,
  sanitizeColorScope,
  SELECT_SAMPLES,
  SPRAY_RADIUS_MAX,
  type PixelPerfectTool,
  type ToolOptions,
} from './toolOptions';

/**
 * Per-tool options (settings schema 9, 0.5.1): every tool keeps its own values, so switching
 * Pencil -> Eraser -> Pencil restores each tool's size, shape, ink, ... Pure, no DOM.
 *
 * A few values are not tool options and stay shared: the shading ramp belongs to the palette
 * (one ramp for every tool), the color-operation scope belongs to the Adjust/Remap dialogs.
 */
export interface PerToolOptions {
  brushSize: number;
  brushShape: BrushShape;
  /** Line brush angle, degrees 0–179. */
  brushAngle: number;
  ink: ToolOptions['ink'];
  pixelPerfect: boolean;
  pixelPerfectStrength: ToolOptions['pixelPerfectStrength'];
  lineSnap: boolean;
  shapeFilled: boolean;
  shapeFromCenter: boolean;
  shapeSquare: boolean;
  bucketContiguous: boolean;
  bucketTolerance: number;
  bucketConnectivity: 4 | 8;
  bucketSampleAll: boolean;
  sprayRadius: number;
  sprayDensity: number;
  eyedropperSample: ToolOptions['eyedropperSample'];
  zoomOut: boolean;
  selectTolerance: number;
  selectContiguous: boolean;
  selectSample: ToolOptions['selectSample'];
  moveLayer: boolean;
  rotateAlgo: ToolOptions['rotateAlgo'];
  transformCleanup: boolean;
  warpGrid: 3 | 4;
}

export interface SharedToolOptions {
  colorScope: ToolOptions['colorScope'];
  editScope: ToolOptions['editScope'];
  selectMethod: ToolOptions['selectMethod'];
  selectMode: ToolOptions['selectMode'];
  shadeRamp: ToolOptions['shadeRamp'];
  shadeUsePalette: boolean;
  shadePaletteFrom: number;
  shadePaletteTo: number;
}

export interface ToolSettings {
  shared: SharedToolOptions;
  tools: Record<ToolId, PerToolOptions>;
}

export const PER_TOOL_KEYS = [
  'brushSize',
  'brushShape',
  'brushAngle',
  'ink',
  'pixelPerfect',
  'pixelPerfectStrength',
  'lineSnap',
  'shapeFilled',
  'shapeFromCenter',
  'shapeSquare',
  'bucketContiguous',
  'bucketTolerance',
  'bucketConnectivity',
  'bucketSampleAll',
  'sprayRadius',
  'sprayDensity',
  'eyedropperSample',
  'zoomOut',
  'selectTolerance',
  'selectContiguous',
  'selectSample',
  'moveLayer',
  'rotateAlgo',
  'transformCleanup',
  'warpGrid',
] as const satisfies readonly (keyof PerToolOptions)[];

/** Tools with a brush size (their schema has `brushSize`; a unit test keeps this in sync). */
export const BRUSH_TOOLS: readonly ToolId[] = [
  'pencil',
  'eraser',
  'line',
  'curve',
  'rectangle',
  'ellipse',
  'contour',
  'polygon',
];

/** What [ ], Alt+wheel and the size buttons change for a tool (null = nothing). */
export function sizeKind(tool: ToolId): 'brush' | 'spray' | null {
  if (BRUSH_TOOLS.includes(tool)) return 'brush';
  return tool === 'spray' ? 'spray' : null;
}

/** Values every tool starts from (the old shared defaults, brush 1 px square). */
function basePerTool(): PerToolOptions {
  const d = defaultToolOptions();
  return {
    brushSize: 1,
    brushShape: 'square',
    brushAngle: d.brushAngle,
    ink: d.ink,
    pixelPerfect: d.pixelPerfect,
    pixelPerfectStrength: d.pixelPerfectStrength,
    lineSnap: d.lineSnap,
    shapeFilled: d.shapeFilled,
    shapeFromCenter: d.shapeFromCenter,
    shapeSquare: d.shapeSquare,
    bucketContiguous: d.bucketContiguous,
    bucketTolerance: d.bucketTolerance,
    bucketConnectivity: d.bucketConnectivity,
    bucketSampleAll: d.bucketSampleAll,
    sprayRadius: d.sprayRadius,
    sprayDensity: d.sprayDensity,
    eyedropperSample: d.eyedropperSample,
    zoomOut: d.zoomOut,
    selectTolerance: d.selectTolerance,
    selectContiguous: d.selectContiguous,
    selectSample: d.selectSample,
    moveLayer: d.moveLayer,
    rotateAlgo: d.rotateAlgo,
    transformCleanup: d.transformCleanup,
    warpGrid: d.warpGrid,
  };
}

/** Factory defaults of one tool ("Reset options" restores these). */
export function defaultPerTool(tool: ToolId): PerToolOptions {
  const o = basePerTool();
  // The eraser starts bigger and round: it clears areas, the pencil draws single pixels.
  if (tool === 'eraser') return { ...o, brushSize: 4, brushShape: 'circle' };
  // Select by color selects every pixel of the color (never only the connected area).
  if (tool === 'selectColor') return { ...o, selectContiguous: false };
  return o;
}

export function defaultSharedOptions(): SharedToolOptions {
  const d = defaultToolOptions();
  return {
    colorScope: d.colorScope,
    editScope: d.editScope,
    selectMethod: d.selectMethod,
    selectMode: d.selectMode,
    shadeRamp: [],
    shadeUsePalette: d.shadeUsePalette,
    shadePaletteFrom: d.shadePaletteFrom,
    shadePaletteTo: d.shadePaletteTo,
  };
}

export function defaultToolSettings(): ToolSettings {
  const tools = {} as Record<ToolId, PerToolOptions>;
  for (const id of TOOL_IDS) tools[id] = defaultPerTool(id);
  return { shared: defaultSharedOptions(), tools };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Validates one tool's untrusted options; anything missing or invalid takes `def`. */
export function sanitizePerTool(raw: unknown, def: PerToolOptions): PerToolOptions {
  if (!isObject(raw)) return { ...def };
  return {
    brushSize: int(raw.brushSize, 1, MAX_BRUSH_SIZE, def.brushSize),
    brushShape: oneOf(raw.brushShape, BRUSH_SHAPES, def.brushShape),
    brushAngle: int(raw.brushAngle, 0, 179, def.brushAngle),
    ink: oneOf(raw.ink, INK_MODES, def.ink),
    pixelPerfect: bool(raw.pixelPerfect, def.pixelPerfect),
    pixelPerfectStrength: oneOf(
      raw.pixelPerfectStrength,
      ['corners', 'staircase'] as const,
      def.pixelPerfectStrength,
    ),
    lineSnap: bool(raw.lineSnap, def.lineSnap),
    shapeFilled: bool(raw.shapeFilled, def.shapeFilled),
    shapeFromCenter: bool(raw.shapeFromCenter, def.shapeFromCenter),
    shapeSquare: bool(raw.shapeSquare, def.shapeSquare),
    bucketContiguous: bool(raw.bucketContiguous, def.bucketContiguous),
    bucketTolerance: int(raw.bucketTolerance, 0, 255, def.bucketTolerance),
    bucketConnectivity: oneOf(raw.bucketConnectivity, [4, 8] as const, def.bucketConnectivity),
    bucketSampleAll: bool(raw.bucketSampleAll, def.bucketSampleAll),
    sprayRadius: int(raw.sprayRadius, 1, SPRAY_RADIUS_MAX, def.sprayRadius),
    sprayDensity: int(raw.sprayDensity, 1, 100, def.sprayDensity),
    eyedropperSample: oneOf(raw.eyedropperSample, EYEDROPPER_SAMPLES, def.eyedropperSample),
    zoomOut: bool(raw.zoomOut, def.zoomOut),
    selectTolerance: int(raw.selectTolerance, 0, 255, def.selectTolerance),
    selectContiguous: bool(raw.selectContiguous, def.selectContiguous),
    selectSample: oneOf(raw.selectSample, SELECT_SAMPLES, def.selectSample),
    moveLayer: bool(raw.moveLayer, def.moveLayer),
    rotateAlgo: oneOf(raw.rotateAlgo, ROTATE_ALGOS, def.rotateAlgo),
    transformCleanup: bool(raw.transformCleanup, def.transformCleanup),
    warpGrid: oneOf(raw.warpGrid, [3, 4] as const, def.warpGrid),
  };
}

export function sanitizeShared(raw: unknown): SharedToolOptions {
  const d = defaultSharedOptions();
  if (!isObject(raw)) return d;
  const ramp = Array.isArray(raw.shadeRamp) ? raw.shadeRamp : [];
  return {
    colorScope: sanitizeColorScope(raw.colorScope, d.colorScope),
    editScope: sanitizeColorScope(raw.editScope, d.editScope),
    selectMethod: oneOf(raw.selectMethod, SELECT_METHODS, d.selectMethod),
    selectMode: oneOf(raw.selectMode, SELECT_MODES, d.selectMode),
    shadeRamp: ramp
      .filter((c): c is number => typeof c === 'number' && Number.isInteger(c))
      .map((c) => c >>> 0)
      .slice(0, MAX_RAMP),
    shadeUsePalette: bool(raw.shadeUsePalette, d.shadeUsePalette),
    shadePaletteFrom: int(raw.shadePaletteFrom, 0, 255, d.shadePaletteFrom),
    shadePaletteTo: int(raw.shadePaletteTo, 0, 255, d.shadePaletteTo),
  };
}

/** Validates untrusted stored tool settings (schema 9); unknown tools are dropped. */
export function sanitizeToolSettings(raw: unknown): ToolSettings {
  const o = isObject(raw) ? raw : {};
  const tools = isObject(o.tools) ? o.tools : {};
  const out = {} as Record<ToolId, PerToolOptions>;
  for (const id of TOOL_IDS) {
    out[id] = sanitizePerTool(Object.hasOwn(tools, id) ? tools[id] : undefined, defaultPerTool(id));
  }
  return { shared: sanitizeShared(o.shared), tools: out };
}

/**
 * Settings 8 -> 9: the old shared options (already validated) become every tool's starting
 * values. Pixel-perfect becomes per tool: on where it was on and enabled for that tool. Brush
 * size and shape were never saved before, so each tool starts at its factory brush.
 */
export function migrateSharedToolOptions(old: ToolOptions): ToolSettings {
  const tools = {} as Record<ToolId, PerToolOptions>;
  for (const id of TOOL_IDS) {
    const def = defaultPerTool(id);
    const ppTool = (PIXEL_PERFECT_TOOLS as readonly string[]).includes(id);
    tools[id] = sanitizePerTool(
      {
        ...old,
        brushSize: def.brushSize,
        brushShape: def.brushShape,
        // Options added after schema 9 start at the tool's factory values.
        selectTolerance: def.selectTolerance,
        selectContiguous: def.selectContiguous,
        selectSample: def.selectSample,
        pixelPerfect:
          old.pixelPerfect && (!ppTool || old.pixelPerfectTools[id as PixelPerfectTool]),
      },
      def,
    );
  }
  return {
    shared: sanitizeShared(old),
    tools,
  };
}

export type EffectiveOptions = ToolOptions & { brushSize: number; brushShape: BrushShape };

const ALL_PIXEL_PERFECT: Record<PixelPerfectTool, boolean> = {
  pencil: true,
  eraser: true,
  line: true,
  curve: true,
};

const cache = new WeakMap<ToolSettings, Map<ToolId, EffectiveOptions>>();

/**
 * The options a tool runs with: its own values plus the shared ones. Cached per settings
 * object, so reading it on every pointer event allocates nothing after the first read.
 */
export function effectiveOptions(ts: ToolSettings, tool: ToolId): EffectiveOptions {
  let m = cache.get(ts);
  if (!m) {
    m = new Map();
    cache.set(ts, m);
  }
  let o = m.get(tool);
  if (!o) {
    o = { ...ts.shared, ...ts.tools[tool], pixelPerfectTools: ALL_PIXEL_PERFECT };
    m.set(tool, o);
  }
  return o;
}

/** New settings with `patch` applied to one tool (validated); same object if nothing changed. */
export function patchTool(
  ts: ToolSettings,
  tool: ToolId,
  patch: Partial<PerToolOptions>,
): ToolSettings {
  const cur = ts.tools[tool];
  const next = sanitizePerTool({ ...cur, ...patch }, cur);
  if (PER_TOOL_KEYS.every((k) => next[k] === cur[k])) return ts;
  return { ...ts, tools: { ...ts.tools, [tool]: next } };
}

export function patchShared(ts: ToolSettings, patch: Partial<SharedToolOptions>): ToolSettings {
  return { ...ts, shared: sanitizeShared({ ...ts.shared, ...patch }) };
}

/** Size step of a tool (brush size, or the spray radius); tools without a size are unchanged. */
export function stepToolSize(ts: ToolSettings, tool: ToolId, delta: number): ToolSettings {
  const kind = sizeKind(tool);
  if (kind === 'brush') {
    return patchTool(ts, tool, { brushSize: stepBrushSize(ts.tools[tool].brushSize, delta) });
  }
  if (kind === 'spray') {
    const r = ts.tools[tool].sprayRadius + delta;
    return patchTool(ts, tool, { sprayRadius: Math.min(SPRAY_RADIUS_MAX, Math.max(1, r)) });
  }
  return ts;
}

/** Sets a tool's size (brush size or spray radius), clamped. */
export function setToolSize(ts: ToolSettings, tool: ToolId, size: number): ToolSettings {
  const kind = sizeKind(tool);
  if (kind === 'brush') return patchTool(ts, tool, { brushSize: clampBrushSize(size) });
  if (kind === 'spray') return patchTool(ts, tool, { sprayRadius: size });
  return ts;
}

/** The size a tool shows in the options bar (null = the tool has no size). */
export function toolSize(ts: ToolSettings, tool: ToolId): number | null {
  const kind = sizeKind(tool);
  if (kind === 'brush') return ts.tools[tool].brushSize;
  if (kind === 'spray') return ts.tools[tool].sprayRadius;
  return null;
}

export function resetTool(ts: ToolSettings, tool: ToolId): ToolSettings {
  return { ...ts, tools: { ...ts.tools, [tool]: defaultPerTool(tool) } };
}
