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
  };
  (window as unknown as { __pixelpad: TestHook }).__pixelpad = hook;
}
