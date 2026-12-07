import { MAX_BRUSH_SIZE } from '../core/brush';
import { INK_MODES, MAX_RAMP, type InkMode } from '../core/ink';
import type { Rgba } from '../core/color';
import { SELECT_MODES, type SelectMode } from '../core/selectionOps';
import { SELECT_METHODS, type SelectMethod } from './tool';

/** Tools that can use pixel-perfect mode. */
export const PIXEL_PERFECT_TOOLS = ['pencil', 'eraser', 'line', 'curve'] as const;
export type PixelPerfectTool = (typeof PIXEL_PERFECT_TOOLS)[number];

export const SPRAY_RADIUS_MAX = MAX_BRUSH_SIZE;

/**
 * What a color operation (adjustments, Replace color, Remap) changes: the active cel, every frame
 * of the active layer, every layer of the active frame, or everything.
 */
export const COLOR_SCOPES = ['cel', 'layerFrames', 'frameLayers', 'all'] as const;
export type ColorScope = (typeof COLOR_SCOPES)[number];

/** Validates a stored scope (settings 9 -> 10 maps the older values before this runs). */
export function sanitizeColorScope(v: unknown, def: ColorScope = 'cel'): ColorScope {
  if (v === 'layer') return 'cel';
  return (COLOR_SCOPES as readonly unknown[]).includes(v) ? (v as ColorScope) : def;
}

/** Select tool: which pixels the magic wand / select by color looks at. */
export const SELECT_SAMPLES = ['layer', 'merged', 'frames'] as const;
export type SelectSample = (typeof SELECT_SAMPLES)[number];
export const ROTATE_ALGOS = ['rotsprite', 'nearest'] as const;
export type RotateAlgo = (typeof ROTATE_ALGOS)[number];

/** Options of every tool (persisted in settings, validated on load). */
export const EYEDROPPER_SAMPLES = ['layer', 'merged', 'reference'] as const;
export type EyedropperSample = (typeof EYEDROPPER_SAMPLES)[number];

export interface ToolOptions {
  ink: InkMode;
  /** Line brush angle, degrees 0–179. */
  brushAngle: number;
  /** Pixel-perfect mode (applies to 1 px brushes only). */
  pixelPerfect: boolean;
  /** 'corners': remove L-shaped doubles; 'staircase': also even out staircase steps. */
  pixelPerfectStrength: 'corners' | 'staircase';
  pixelPerfectTools: Record<PixelPerfectTool, boolean>;
  /** Line tool: snap to 15° steps and the 1:1, 2:1, 1:2 ratios. */
  lineSnap: boolean;
  /** Rectangle, Ellipse, Polygon: filled instead of outline. */
  shapeFilled: boolean;
  /** Rectangle, Ellipse: drag from the centre instead of a corner. */
  shapeFromCenter: boolean;
  /** Rectangle, Ellipse: perfect square / circle. */
  shapeSquare: boolean;
  bucketContiguous: boolean;
  /** 0–255 per channel. */
  bucketTolerance: number;
  bucketConnectivity: 4 | 8;
  /** Match colors on the visible (merged) image, paint on the current layer. */
  bucketSampleAll: boolean;
  /** 1–64 px. */
  sprayRadius: number;
  /** 1–100 %. */
  sprayDensity: number;
  /** Current layer, the visible (merged) image, or merged including reference layers. */
  eyedropperSample: EyedropperSample;
  /** Adjustments and Remap: change the current layer or all layers. */
  colorScope: ColorScope;
  /** Zoom tool: a tap zooms out instead of in. */
  zoomOut: boolean;
  /** Shading ink: ordered color ramp (dark to light by convention). */
  shadeRamp: Rgba[];
  /** Shading ink takes its ramp from the active palette (swatches from..to) instead. */
  shadeUsePalette: boolean;
  shadePaletteFrom: number;
  shadePaletteTo: number;
  /** Select tool: the method the tools-column button opens (last used). */
  selectMethod: SelectMethod;
  /** Select tool: how a new shape combines with the selection (shared by all methods). */
  selectMode: SelectMode;
  /** Magic wand / select by color: 0–255 per channel (0 = that exact color). */
  selectTolerance: number;
  /** Magic wand: connected area only (false = every matching pixel). */
  selectContiguous: boolean;
  /** Magic wand / select by color: current layer, all layers (merged) or all frames. */
  selectSample: SelectSample;
  /** Move / Transform / Clear: what they change (current cel, frames, layers, everything). */
  editScope: ColorScope;
  /** Move tool: drag the whole layer instead of the selected pixels. */
  moveLayer: boolean;
  /** Transform: rotation resampling. */
  rotateAlgo: RotateAlgo;
  /** Transform: remove stray single pixels and doubled lines after a deformation. */
  transformCleanup: boolean;
  /** Transform warp: control grid size (3x3 or 4x4 points). */
  warpGrid: 3 | 4;
}

export const defaultToolOptions = (): ToolOptions => ({
  ink: 'simple',
  brushAngle: 45,
  pixelPerfect: true,
  pixelPerfectStrength: 'corners',
  pixelPerfectTools: { pencil: true, eraser: true, line: true, curve: true },
  lineSnap: false,
  shapeFilled: false,
  shapeFromCenter: false,
  shapeSquare: false,
  bucketContiguous: true,
  bucketTolerance: 0,
  bucketConnectivity: 4,
  bucketSampleAll: false,
  sprayRadius: 8,
  sprayDensity: 30,
  eyedropperSample: 'merged',
  colorScope: 'cel',
  zoomOut: false,
  shadeRamp: [],
  shadeUsePalette: false,
  shadePaletteFrom: 0,
  shadePaletteTo: 7,
  selectMethod: 'rect',
  selectMode: 'replace',
  selectTolerance: 0,
  selectContiguous: true,
  selectSample: 'layer',
  editScope: 'cel',
  moveLayer: false,
  rotateAlgo: 'rotsprite',
  transformCleanup: false,
  warpGrid: 3,
});

export const DEFAULT_TOOL_OPTIONS: Readonly<ToolOptions> = defaultToolOptions();

export const int = (v: unknown, lo: number, hi: number, def: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : def;
export const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
export const oneOf = <T extends string | number>(v: unknown, list: readonly T[], def: T): T =>
  list.includes(v as T) ? (v as T) : def;

/** Validates untrusted stored options; anything missing or invalid takes its default. */
export function sanitizeToolOptions(raw: unknown): ToolOptions {
  const d = defaultToolOptions();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return d;
  const o = raw as Record<string, unknown>;
  const ppt = typeof o.pixelPerfectTools === 'object' && o.pixelPerfectTools !== null;
  const tools = (ppt ? o.pixelPerfectTools : {}) as Record<string, unknown>;
  const ramp = Array.isArray(o.shadeRamp) ? o.shadeRamp : [];
  return {
    ink: oneOf(o.ink, INK_MODES, d.ink),
    brushAngle: int(o.brushAngle, 0, 179, d.brushAngle),
    pixelPerfect: bool(o.pixelPerfect, d.pixelPerfect),
    pixelPerfectStrength: oneOf(
      o.pixelPerfectStrength,
      ['corners', 'staircase'] as const,
      d.pixelPerfectStrength,
    ),
    pixelPerfectTools: {
      pencil: bool(tools.pencil, true),
      eraser: bool(tools.eraser, true),
      line: bool(tools.line, true),
      curve: bool(tools.curve, true),
    },
    lineSnap: bool(o.lineSnap, d.lineSnap),
    shapeFilled: bool(o.shapeFilled, d.shapeFilled),
    shapeFromCenter: bool(o.shapeFromCenter, d.shapeFromCenter),
    shapeSquare: bool(o.shapeSquare, d.shapeSquare),
    bucketContiguous: bool(o.bucketContiguous, d.bucketContiguous),
    bucketTolerance: int(o.bucketTolerance, 0, 255, d.bucketTolerance),
    bucketConnectivity: oneOf(o.bucketConnectivity, [4, 8] as const, d.bucketConnectivity),
    bucketSampleAll: bool(o.bucketSampleAll, d.bucketSampleAll),
    sprayRadius: int(o.sprayRadius, 1, SPRAY_RADIUS_MAX, d.sprayRadius),
    sprayDensity: int(o.sprayDensity, 1, 100, d.sprayDensity),
    eyedropperSample: oneOf(o.eyedropperSample, EYEDROPPER_SAMPLES, d.eyedropperSample),
    colorScope: sanitizeColorScope(o.colorScope, d.colorScope),
    zoomOut: bool(o.zoomOut, d.zoomOut),
    shadeRamp: ramp
      .filter((c): c is number => typeof c === 'number' && Number.isInteger(c))
      .map((c) => c >>> 0)
      .slice(0, MAX_RAMP),
    shadeUsePalette: bool(o.shadeUsePalette, d.shadeUsePalette),
    shadePaletteFrom: int(o.shadePaletteFrom, 0, 255, d.shadePaletteFrom),
    shadePaletteTo: int(o.shadePaletteTo, 0, 255, d.shadePaletteTo),
    selectMethod: oneOf(o.selectMethod, SELECT_METHODS, d.selectMethod),
    selectMode: oneOf(o.selectMode, SELECT_MODES, d.selectMode),
    selectTolerance: int(o.selectTolerance, 0, 255, d.selectTolerance),
    selectContiguous: bool(o.selectContiguous, d.selectContiguous),
    selectSample: oneOf(o.selectSample, SELECT_SAMPLES, d.selectSample),
    editScope: sanitizeColorScope(o.editScope, d.editScope),
    moveLayer: bool(o.moveLayer, d.moveLayer),
    rotateAlgo: oneOf(o.rotateAlgo, ROTATE_ALGOS, d.rotateAlgo),
    transformCleanup: bool(o.transformCleanup, d.transformCleanup),
    warpGrid: oneOf(o.warpGrid, [3, 4] as const, d.warpGrid),
  };
}
