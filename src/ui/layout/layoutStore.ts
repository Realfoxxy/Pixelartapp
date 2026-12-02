import { create } from 'zustand';
import { useSettings } from '../../state/settingsStore';
import { minCanvasSize, type LayoutAction, type LayoutContext, type Size } from './layoutModel';
import type { Orientation, PanelId } from './registry';

/** Transient layout UI state (never saved). The layouts themselves live in the settings store. */
interface LayoutUiState {
  /** "Edit layout" mode: only here can panels be moved or resized. Default off. */
  editing: boolean;
  /** Collapsed panel currently shown as an overlay. */
  overlay: PanelId | null;
  workspace: Size;
  orientation: Orientation;
  minCanvas: number;
  setEditing: (on: boolean) => void;
  setOverlay: (id: PanelId | null) => void;
  setMetrics: (workspace: Size, screen: Size) => void;
}

const screenNow = (): Size =>
  typeof window === 'undefined'
    ? { w: 1280, h: 800 }
    : { w: window.innerWidth, h: window.innerHeight };

/** Before the first measurement: the window minus an estimate of the top bars. */
const initial = screenNow();

export const orientationOf = (screen: Size): Orientation =>
  screen.w >= screen.h ? 'landscape' : 'portrait';

export const useLayoutUi = create<LayoutUiState>((set) => ({
  editing: false,
  overlay: null,
  workspace: { w: initial.w, h: Math.max(0, initial.h - 96) },
  orientation: orientationOf(initial),
  minCanvas: minCanvasSize(initial.w, initial.h),
  setEditing: (editing) => set({ editing }),
  setOverlay: (overlay) => set({ overlay }),
  setMetrics: (workspace, screen) =>
    set((s) => {
      const orientation = orientationOf(screen);
      const minCanvas = minCanvasSize(screen.w, screen.h);
      if (
        s.workspace.w === workspace.w &&
        s.workspace.h === workspace.h &&
        s.orientation === orientation &&
        s.minCanvas === minCanvas
      ) {
        return s;
      }
      return { workspace, orientation, minCanvas };
    }),
}));

export function layoutContext(): LayoutContext {
  const { orientation, workspace, minCanvas } = useLayoutUi.getState();
  return { orientation, workspace, minCanvas };
}

/** Applies a layout action to the current orientation's layout (saved, debounced). */
export function dispatchLayout(action: LayoutAction): void {
  useSettings.getState().dispatchLayout(action, layoutContext());
}
