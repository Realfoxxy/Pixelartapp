import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { BrushShape } from '../core/brush';
import { packRgba, type Rgba } from '../core/color';
import type { ToolId } from '../tools/tool';
import { DocumentManager } from './documentManager';
import { DocumentSession } from './documentSession';

/** Actions the mounted canvas view offers (it knows the canvas size). */
export interface ViewportApi {
  fit(): void;
  zoomStep(dir: 1 | -1): void;
}

interface EditorState {
  /** Open documents (tabs). */
  docs: DocumentManager;
  /** The active document (mirrors docs.active). */
  session: DocumentSession;
  tool: ToolId;
  brushSize: number;
  brushShape: BrushShape;
  /** Straight (non-premultiplied) RGBA. */
  primary: Rgba;
  secondary: Rgba;
  viewport: ViewportApi | null;
  setTool: (tool: ToolId) => void;
  setBrushSize: (size: number) => void;
  setBrushShape: (shape: BrushShape) => void;
  setPrimary: (c: Rgba) => void;
  setSecondary: (c: Rgba) => void;
  swapColors: () => void;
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
    brushSize: 1,
    brushShape: 'square',
    primary: packRgba(0, 0, 0, 255),
    secondary: packRgba(255, 255, 255, 255),
    viewport: null,
    setTool: (tool) => set({ tool }),
    setBrushSize: (brushSize) =>
      set({ brushSize: Math.min(64, Math.max(1, Math.round(brushSize))) }),
    setBrushShape: (brushShape) => set({ brushShape }),
    setPrimary: (primary) => set({ primary }),
    setSecondary: (secondary) => set({ secondary }),
    swapColors: () => set((s) => ({ primary: s.secondary, secondary: s.primary })),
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
