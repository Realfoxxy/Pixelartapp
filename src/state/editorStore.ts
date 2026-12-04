import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { clampBrushSize, stepBrushSize, type BrushShape } from '../core/brush';
import { packRgba, type Rgba } from '../core/color';
import type { ToolId } from '../tools/tool';
import { DocumentManager } from './documentManager';
import { DocumentSession } from './documentSession';

/** Actions the mounted canvas view offers (it knows the canvas size). */
export interface ViewportApi {
  fit(): void;
  /** One zoom step in or out, keeping the sprite point at the view centre in place. */
  zoomStep(dir: 1 | -1): void;
  /** Sets an exact zoom, keeping the view centre in place. */
  zoomTo(zoom: number): void;
  /** Space held: primary-button drag pans instead of drawing. */
  setPanKey(down: boolean): void;
  /** The GPU composite of the shown frame (RGBA8, top row first); null if unavailable. */
  readComposite(): Uint8Array | null;
}

interface EditorState {
  /** Open documents (tabs). */
  docs: DocumentManager;
  /** The active document (mirrors docs.active). */
  session: DocumentSession;
  tool: ToolId;
  /** Tool used before the current one (Q switches back). */
  previousTool: ToolId;
  brushSize: number;
  brushShape: BrushShape;
  /** Straight (non-premultiplied) RGBA. */
  primary: Rgba;
  secondary: Rgba;
  /** Which color the picker, sliders and palette taps change. */
  colorSlot: 'primary' | 'secondary';
  viewport: ViewportApi | null;
  setTool: (tool: ToolId) => void;
  setBrushSize: (size: number) => void;
  /** Brush size +/- delta, clamped (buttons, [ ] keys and Alt+wheel all use this). */
  stepBrushSize: (delta: number) => void;
  setBrushShape: (shape: BrushShape) => void;
  setPrimary: (c: Rgba) => void;
  setSecondary: (c: Rgba) => void;
  swapColors: () => void;
  setColorSlot: (slot: 'primary' | 'secondary') => void;
  /** Sets the color of the active slot. */
  setSlotColor: (c: Rgba) => void;
  /** Opens a new blank sprite in a new tab. */
  newDocument: (width: number, height: number) => void;
  /** Adds an already-built document (opened file, restored autosave) as a new tab. */
  openDocument: (doc: DocumentSession) => void;
  activateDocument: (id: string) => void;
  closeDocument: (id: string) => void;
  setViewport: (api: ViewportApi | null) => void;
}

let untitled = 1;
const blankDocument = (width = 32, height = 32) =>
  DocumentSession.create(`Untitled ${untitled++}`, width, height);

export const useEditor = create<EditorState>((set, get) => {
  const docs = new DocumentManager(blankDocument());
  docs.onChange(() => {
    if (get().session !== docs.active) set({ session: docs.active });
  });
  return {
    docs,
    session: docs.active,
    tool: 'pencil',
    previousTool: 'pencil',
    brushSize: 1,
    brushShape: 'square',
    primary: packRgba(0, 0, 0, 255),
    secondary: packRgba(255, 255, 255, 255),
    colorSlot: 'primary',
    viewport: null,
    setTool: (tool) => set((s) => (s.tool === tool ? s : { tool, previousTool: s.tool })),
    setBrushSize: (brushSize) => set({ brushSize: clampBrushSize(brushSize) }),
    stepBrushSize: (delta) => set((s) => ({ brushSize: stepBrushSize(s.brushSize, delta) })),
    setBrushShape: (brushShape) => set({ brushShape }),
    setPrimary: (primary) => set({ primary }),
    setSecondary: (secondary) => set({ secondary }),
    swapColors: () => set((s) => ({ primary: s.secondary, secondary: s.primary })),
    setColorSlot: (colorSlot) => set({ colorSlot }),
    setSlotColor: (c) =>
      set((s) => (s.colorSlot === 'primary' ? { primary: c } : { secondary: c })),
    newDocument: (width, height) => docs.open(blankDocument(width, height)),
    openDocument: (doc) => docs.open(doc),
    activateDocument: (id) => docs.activate(id),
    closeDocument: (id) => {
      docs.close(id, () => blankDocument());
    },
    setViewport: (viewport) => set({ viewport }),
  };
});

/** Re-renders the caller whenever tabs open, close, switch or are renamed. */
export function useDocuments(): DocumentManager {
  const docs = useEditor((s) => s.docs);
  useSyncExternalStore(
    (cb) => docs.onChange(cb),
    () => docs.revision,
  );
  return docs;
}

/** Re-renders the caller whenever the session reports a change (undo state, zoom, ...). */
export function useSessionRevision(session: DocumentSession): number {
  return useSyncExternalStore(
    (cb) => session.onChange(cb),
    () => session.revision,
  );
}
