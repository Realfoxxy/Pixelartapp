import { describe, expect, it } from 'vitest';
import { createTools } from './index';
import { TOOL_IDS } from './tool';
import { defaultToolOptions } from './toolOptions';
import {
  BRUSH_TOOLS,
  defaultPerTool,
  defaultToolSettings,
  effectiveOptions,
  migrateSharedToolOptions,
  patchShared,
  patchTool,
  resetTool,
  sanitizeToolSettings,
  setToolSize,
  sizeKind,
  stepToolSize,
  toolSize,
} from './toolSettings';

describe('per-tool options', () => {
  it('BRUSH_TOOLS matches the tools whose schema has a brush size', () => {
    const tools = createTools();
    const withSize = TOOL_IDS.filter((id) => tools[id].options.brushSize);
    expect([...BRUSH_TOOLS].sort()).toEqual([...withSize].sort());
    expect(sizeKind('spray')).toBe('spray');
    expect(sizeKind('bucket')).toBeNull();
  });

  it('factory defaults: Pencil 1 px square pixel-perfect, Eraser 4 px circle', () => {
    const d = defaultToolSettings();
    expect(d.tools.pencil).toMatchObject({
      brushSize: 1,
      brushShape: 'square',
      pixelPerfect: true,
    });
    expect(d.tools.eraser).toMatchObject({ brushSize: 4, brushShape: 'circle' });
  });

  it('each tool keeps its own values: Pencil -> Eraser -> Pencil', () => {
    let ts = defaultToolSettings();
    ts = setToolSize(ts, 'pencil', 3);
    ts = patchTool(ts, 'pencil', { ink: 'alpha' });
    ts = setToolSize(ts, 'eraser', 9);
    expect(toolSize(ts, 'pencil')).toBe(3);
    expect(toolSize(ts, 'eraser')).toBe(9);
    expect(ts.tools.eraser.ink).toBe('simple');
    expect(effectiveOptions(ts, 'pencil').ink).toBe('alpha');
  });

  it('size steps clamp; spray steps its radius; tools without a size are unchanged', () => {
    let ts = defaultToolSettings();
    ts = stepToolSize(ts, 'pencil', -5);
    expect(toolSize(ts, 'pencil')).toBe(1);
    ts = stepToolSize(ts, 'pencil', 500);
    expect(toolSize(ts, 'pencil')).toBe(64);
    const r = ts.tools.spray.sprayRadius;
    ts = stepToolSize(ts, 'spray', 1);
    expect(toolSize(ts, 'spray')).toBe(r + 1);
    expect(stepToolSize(ts, 'bucket', 1)).toBe(ts);
    expect(toolSize(ts, 'eyedropper')).toBeNull();
  });

  it('shared shading ramp and scope apply to every tool', () => {
    const ts = patchShared(defaultToolSettings(), { shadeRamp: [1, 2], colorScope: 'all' });
    expect(effectiveOptions(ts, 'pencil').shadeRamp).toEqual([1, 2]);
    expect(effectiveOptions(ts, 'line').shadeRamp).toEqual([1, 2]);
    expect(effectiveOptions(ts, 'bucket').colorScope).toBe('all');
  });

  it('effective options are cached per settings object (no allocation per event)', () => {
    const ts = defaultToolSettings();
    expect(effectiveOptions(ts, 'pencil')).toBe(effectiveOptions(ts, 'pencil'));
    const next = setToolSize(ts, 'pencil', 2);
    expect(effectiveOptions(next, 'pencil')).not.toBe(effectiveOptions(ts, 'pencil'));
    expect(patchTool(ts, 'pencil', { brushSize: 1 })).toBe(ts); // no change: same object
  });

  it('Reset options restores one tool only', () => {
    let ts = setToolSize(defaultToolSettings(), 'eraser', 20);
    ts = setToolSize(ts, 'pencil', 7);
    ts = resetTool(ts, 'eraser');
    expect(ts.tools.eraser).toEqual(defaultPerTool('eraser'));
    expect(toolSize(ts, 'pencil')).toBe(7);
  });

  it('migration: shared values become every tool’s start values, pixel-perfect per tool', () => {
    const old = {
      ...defaultToolOptions(),
      ink: 'lockAlpha' as const,
      shapeFilled: true,
      pixelPerfectTools: { pencil: true, eraser: false, line: true, curve: false },
      shadeRamp: [5],
    };
    const ts = migrateSharedToolOptions(old);
    for (const id of TOOL_IDS) {
      expect(ts.tools[id].ink).toBe('lockAlpha');
      expect(ts.tools[id].shapeFilled).toBe(true);
    }
    expect(ts.tools.pencil.pixelPerfect).toBe(true);
    expect(ts.tools.eraser.pixelPerfect).toBe(false);
    expect(ts.tools.curve.pixelPerfect).toBe(false);
    expect(ts.shared.shadeRamp).toEqual([5]);
    expect(ts.tools.eraser.brushSize).toBe(4);
    // Round trip through the validator is lossless.
    expect(sanitizeToolSettings(JSON.parse(JSON.stringify(ts)))).toEqual(ts);
  });

  it('untrusted input: garbage gives defaults', () => {
    for (const raw of [null, 5, 'x', [], { tools: [] }, { shared: 3, tools: { pencil: null } }]) {
      expect(sanitizeToolSettings(raw)).toEqual(defaultToolSettings());
    }
  });
});
