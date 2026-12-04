import { ACTIONS } from '../actions/registry';
import { flattenFrame } from '../core/flatten';
import { useEditor } from '../state/editorStore';
import { flushAutosave, useStorageStatus } from '../state/storageStatus';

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
  brushSize(): number;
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
}

export function installTestHook(): void {
  const s = () => useEditor.getState().session;
  const hook: TestHook = {
    size: () => ({ width: s().sprite.width, height: s().sprite.height }),
    pixels: () => Array.from(s().activeCel.image.pixels),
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
    brushSize: () => useEditor.getState().brushSize,
    pendingShape: () => s().pendingEdit !== null,
    selectionBounds: () => (s().selection.mask ? { ...s().selection.bounds } : null),
    colorMode: () => s().sprite.colorMode,
    palettes: () => s().sprite.palettes.map((p) => ({ name: p.name, colors: [...p.colors] })),
    activePalette: () => s().sprite.activePalette,
    paletteLock: () => s().sprite.paletteLock,
    indices: () => {
      const idx = s().activeCel.image.indices;
      return idx ? Array.from(idx) : null;
    },
  };
  (window as unknown as { __pixelpad: TestHook }).__pixelpad = hook;
}
