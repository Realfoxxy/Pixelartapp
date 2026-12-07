import { ACTIONS } from '../actions/registry';
import { BLEND_MODES, blendModeCode } from '../core/blend';
import { runPlan, type PlanItem, type ReferenceOverlay } from '../core/composite';
import { flattenFrame } from '../core/flatten';
import { createImage, type PixelImage } from '../core/image';
import { getCel } from '../core/sprite';
import { WebGLViewport } from '../render/webglViewport';
import { useEditor } from '../state/editorStore';
import { flushAutosave, useStorageStatus } from '../state/storageStatus';
import type { ToolId } from '../tools/tool';
import { toolOptionsOf } from '../state/toolState';

/**
 * Read-only state probe for Playwright. Installed ONLY in the `e2e` build mode (see main.tsx);
 * the production bundle never contains it.
 */
export interface TestHook {
  size(): { width: number; height: number };
  /** Active cel pixels as packed straight-alpha RGBA (unsigned). */
  pixels(): number[];
  /** Flattened current frame (what export uses). */
  flatPixels(): number[];
  zoom(): number;
  undoCount(): number;
  redoCount(): number;
  docCount(): number;
  docNames(): string[];
  hasSelection(): boolean;
  /** Active document has changes not saved to a project file. */
  unsavedToFile(): boolean;
  primary(): number;
  tool(): string;
  flushAutosave(): Promise<void>;
  autosaveState(): string;
  /** Registry actions that have a keyboard shortcut. */
  shortcutActionIds(): string[];
  /** The registry has this action and it has a handler function. */
  actionHasHandler(id: string): boolean;
  /** Brush size of the active tool. */
  brushSize(): number;
  /** Brush size of one tool (per-tool options). */
  toolBrushSize(tool: ToolId): number;
  /** A Curve / Polygon waits for Commit. */
  pendingShape(): boolean;
  /** Selection bounding box, null = no selection. */
  selectionBounds(): { x: number; y: number; w: number; h: number } | null;
  colorMode(): string;
  /** Every palette of the active document (colors as packed RGBA). */
  palettes(): { name: string; colors: number[] }[];
  activePalette(): number;
  paletteLock(): boolean;
  /** Indexed mode: palette index per pixel of the active cel; else null. */
  indices(): number[] | null;
  /** The viewport's GPU composite of the active document (packed RGBA), null if unavailable. */
  gpuPixels(): number[] | null;
  /** Composite passes the viewport has run (-1 = no viewport). */
  compositePasses(): number;
  /** Timeline (Phase 5): frames, the shown frame, durations, tags, playback, onion skin. */
  frameCount(): number;
  activeFrame(): number;
  durations(): number[];
  tags(): { name: string; from: number; to: number; direction: string; repeat: number }[];
  playing(): boolean;
  onionEnabled(): boolean;
  /** Pixels of the active layer's cel in `frame` ([] = empty cel). */
  celPixels(frame: number): number[];
  /** Frames (of the active layer) whose cel shares its image with frame `frame`'s cel. */
  linkedFrames(frame: number): number[];
  /** Layer names, bottom first, with their types. */
  layerTypes(): string[];
  /**
   * Composites fixture scenes for every blend mode (opacities, semi-transparent backdrops,
   * groups, copy rule) on a separate GPU viewport and with the CPU compositor. Returns, per
   * mode, the number of differing pixels (-1 = GPU unavailable).
   */
  compareCompositors(): Record<string, number>;
  layerNames(): string[];
  activeLayerName(): string;
  /** Layers bottom first: name, type, visible, locked, opacity (0–255), blend mode. */
  layers(): {
    name: string;
    type: string;
    visible: boolean;
    locked: boolean;
    opacity: number;
    blendMode: string;
  }[];
  /** Pixels of layer `index` (bottom = 0) in the active frame; null for groups/references. */
  layerPixels(index: number): number[] | null;
}

/** Deterministic test image: every alpha edge case plus pseudo-random colors. */
function fixtureImage(w: number, h: number, seed: number): PixelImage {
  const img = createImage(w, h);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) >>> 16) & 255;
  const alphas = [0, 1, 127, 128, 254, 255];
  for (let i = 0; i < img.pixels.length; i++) {
    const a = i % 3 === 0 ? alphas[(i / 3) % alphas.length]! : rnd();
    img.pixels[i] = ((a << 24) | (rnd() << 16) | (rnd() << 8) | rnd()) >>> 0;
  }
  return img;
}

function compareCompositors(): Record<string, number> {
  const W = 48;
  const H = 40;
  const out: Record<string, number> = {};
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 4;
  let vp: WebGLViewport;
  try {
    vp = new WebGLViewport(canvas);
  } catch {
    return { all: -1 };
  }
  const base = fixtureImage(W, H, 1);
  const opaque = createImage(W, H);
  opaque.pixels.set(fixtureImage(W, H, 2).pixels.map((p) => (p | 0xff000000) >>> 0));
  const top = fixtureImage(W, H, 3);
  const small = fixtureImage(20, 12, 4);
  const item = (image: PixelImage, mode: number, opacity: number, copy = false, x = 0, y = 0) =>
    ({ kind: 'image', image, x, y, opacity, mode, copy }) as PlanItem;
  for (const name of BLEND_MODES) {
    const m = blendModeCode(name);
    const plan: PlanItem[] = [
      item(opaque, 0, 255, true),
      item(top, m, 255),
      item(base, m, 200),
      {
        kind: 'group',
        items: [item(base, 0, 255, true), item(top, m, 77), item(small, m, 255, false, 9, 17)],
        opacity: 180,
        mode: m,
        copy: false,
      },
      item(top, m, 128, false),
    ];
    // Semi-transparent backdrop variant: starts from `base` instead of an opaque layer.
    const plans = [plan, [item(base, 0, 255, true), ...plan.slice(1)]];
    // A reference layer in the middle of the stack (drawn over the image, view only) must never
    // change the composite: the GPU result still equals the CPU export.
    const mid: ReferenceOverlay = {
      ref: { image: small, x: 3, y: 5, scale: 2, smooth: false },
      opacity: 200,
      layerId: 'ref',
      below: false,
    };
    let diff = 0;
    for (const p of [
      ...plans.map((q) => [q, []] as const),
      ...plans.map((q) => [q, [mid]] as const),
    ]) {
      vp.setScene(W, H, p[0], p[1]);
      const gpu = vp.readComposite();
      if (!gpu) return { all: -1 };
      const cpu = new Uint8Array(W * H * 4);
      runPlan(p[0], { x: 0, y: 0, w: W, h: H }, cpu);
      for (let i = 0; i < cpu.length; i += 4) {
        if (
          cpu[i] !== gpu[i] ||
          cpu[i + 1] !== gpu[i + 1] ||
          cpu[i + 2] !== gpu[i + 2] ||
          cpu[i + 3] !== gpu[i + 3]
        )
          diff++;
      }
    }
    out[name] = diff;
  }
  vp.dispose();
  return out;
}

export function installTestHook(): void {
  const s = () => useEditor.getState().session;
  const hook: TestHook = {
    size: () => ({ width: s().sprite.width, height: s().sprite.height }),
    pixels: () => {
      const cel = getCel(s().sprite, s().activeLayerId, s().activeFrame);
      return cel ? Array.from(cel.image.pixels) : [];
    },
    flatPixels: () => Array.from(flattenFrame(s().sprite, s().activeFrame).pixels),
    zoom: () => s().view.zoom,
    undoCount: () => s().history.undoCount,
    redoCount: () => s().history.redoCount,
    docCount: () => useEditor.getState().docs.documents.length,
    docNames: () => useEditor.getState().docs.documents.map((d) => d.name),
    hasSelection: () => s().selection.mask !== null,
    unsavedToFile: () => s().unsavedToFile,
    primary: () => useEditor.getState().primary,
    tool: () => useEditor.getState().tool,
    flushAutosave,
    autosaveState: () => useStorageStatus.getState().autosave,
    shortcutActionIds: () => ACTIONS.filter((a) => a.shortcuts.length > 0).map((a) => a.id),
    actionHasHandler: (id) => typeof ACTIONS.find((a) => a.id === id)?.run === 'function',
    brushSize: () => toolOptionsOf().brushSize,
    toolBrushSize: (tool) => toolOptionsOf(tool).brushSize,
    pendingShape: () => s().pendingEdit !== null,
    selectionBounds: () => (s().selection.mask ? { ...s().selection.bounds } : null),
    colorMode: () => s().sprite.colorMode,
    palettes: () => s().sprite.palettes.map((p) => ({ name: p.name, colors: [...p.colors] })),
    activePalette: () => s().sprite.activePalette,
    paletteLock: () => s().sprite.paletteLock,
    indices: () => {
      const idx = s().activeCelOrNull?.image.indices;
      return idx ? Array.from(idx) : null;
    },
    gpuPixels: () => {
      const b = useEditor.getState().viewport?.readComposite();
      return b ? Array.from(new Uint32Array(b.buffer, b.byteOffset, b.length >> 2)) : null;
    },
    compositePasses: () => useEditor.getState().viewport?.compositePasses() ?? -1,
    frameCount: () => s().sprite.frames.length,
    activeFrame: () => s().activeFrame,
    durations: () => s().sprite.frames.map((f) => f.duration),
    tags: () =>
      s().sprite.tags.map((t) => ({
        name: t.name,
        from: t.from,
        to: t.to,
        direction: t.direction,
        repeat: t.repeat,
      })),
    playing: () => s().playing,
    onionEnabled: () => s().onion.enabled,
    celPixels: (frame) => {
      const cel = getCel(s().sprite, s().activeLayerId, frame);
      return cel ? Array.from(cel.image.pixels) : [];
    },
    linkedFrames: (frame) => {
      const sp = s().sprite;
      const c = getCel(sp, s().activeLayerId, frame);
      if (!c) return [];
      return sp.frames
        .map((_, f) => f)
        .filter((f) => getCel(sp, s().activeLayerId, f)?.image === c.image);
    },
    layerTypes: () => s().sprite.layers.map((l) => l.type),
    compareCompositors,
    layerNames: () => s().sprite.layers.map((l) => l.name),
    layers: () =>
      s().sprite.layers.map((l) => ({
        name: l.name,
        type: l.type,
        visible: l.visible,
        locked: l.locked,
        opacity: l.opacity,
        blendMode: l.blendMode,
      })),
    layerPixels: (i) => {
      const l = s().sprite.layers[i];
      const cel = l ? getCel(s().sprite, l.id, s().activeFrame) : undefined;
      return cel ? Array.from(cel.image.pixels) : null;
    },
    activeLayerName: () => s().activeLayer.name,
  };
  (window as unknown as { __pixelpad: TestHook }).__pixelpad = hook;
}
