import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type { BrushShape } from '../core/brush';
import { packRgba, type Rgba } from '../core/color';
import type { ToolId } from '../tools/tool';
import { DocumentSession } from './documentSession';

/** Actions the mounted canvas view offers (it knows the canvas size). */
export interface ViewportApi {
  fit(): void;
  zoomStep(dir: 1 | -1): void;
}

interface EditorState {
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
  newDocument: (width: number, height: number) => void;
  setViewport: (api: ViewportApi | null) => void;
}

let untitled = 1;

export const useEditor = create<EditorState>((set) => ({
  session: DocumentSession.create(`Untitled ${untitled++}`, 32, 32),
  tool: 'pencil',
  brushSize: 1,
  brushShape: 'square',
  primary: packRgba(0, 0, 0, 255),
  secondary: packRgba(255, 255, 255, 255),
  viewport: null,
  setTool: (tool) => set({ tool }),
  setBrushSize: (brushSize) => set({ brushSize: Math.min(64, Math.max(1, Math.round(brushSize))) }),
  setBrushShape: (brushShape) => set({ brushShape }),
  setPrimary: (primary) => set({ primary }),
  setSecondary: (secondary) => set({ secondary }),
  swapColors: () => set((s) => ({ primary: s.secondary, secondary: s.primary })),
  newDocument: (width, height) =>
    set({ session: DocumentSession.create(`Untitled ${untitled++}`, width, height) }),
  setViewport: (viewport) => set({ viewport }),
}));

/** Re-renders the caller whenever the session reports a change (undo state, zoom, ...). */
export function useSessionRevision(session: DocumentSession): number {
  return useSyncExternalStore(
    (cb) => session.onChange(cb),
    () => session.revision,
  );
}
