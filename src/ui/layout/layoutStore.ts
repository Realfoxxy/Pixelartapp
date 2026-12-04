import { create } from 'zustand';
import { useSettings } from '../../state/settingsStore';
import { minCanvasSize, type LayoutAction, type LayoutContext, type Size } from './layoutModel';
import { PANEL_IDS, type Orientation, type PanelId } from './registry';

/** Transient layout UI state (never saved). The layouts themselves live in the settings store. */
interface LayoutUiState {
  /** "Edit layout" mode: only here can panels be moved or resized. Default off. */
  editing: boolean;
  /** Collapsed panel currently shown as an overlay. */
  overlay: PanelId | null;
  workspace: Size;
  orientation: Orientation;
  minCanvas: number;
  /** Collapsed panels before "collapse all" (Tab), restored by the next toggle. Not saved. */
  collapsedBefore: PanelId[] | null;
  setEditing: (on: boolean) => void;
  setOverlay: (id: PanelId | null) => void;
  setMetrics: (workspace: Size, screen: Size) => void;
}

/**
 * The visible viewport (CSS px): visualViewport where available, because on mobile browsers
 * window.innerHeight can include the area behind the toolbars. Page zoom is disabled, so the
 * visual viewport is the whole visible screen.
 */
export const viewportSize = (): Size => {
  if (typeof window === 'undefined') return { w: 1280, h: 800 };
  const vv = window.visualViewport;
  return vv
    ? { w: Math.round(vv.width), h: Math.round(vv.height) }
    : { w: window.innerWidth, h: window.innerHeight };
};
const screenNow = viewportSize;

/** Before the first measurement: the window minus an estimate of the top bars. */
const initial = screenNow();

export const orientationOf = (screen: Size): Orientation =>
  screen.w >= screen.h ? 'landscape' : 'portrait';

export const useLayoutUi = create<LayoutUiState>((set) => ({
  editing: false,
  overlay: null,
  collapsedBefore: null,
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
  return { orientation, workspace, minCanvas, screenH: viewportSize().h };
}

/** Applies a layout action to the current orientation's layout (saved, debounced). */
export function dispatchLayout(action: LayoutAction): void {
  useSettings.getState().dispatchLayout(action, layoutContext());
}

/**
 * Full canvas (Tab): collapses every panel to its icon; the next toggle restores the panels that
 * were open. Collapsed panels stay reachable through their icons (touch users need no key).
 */
export function togglePanels(): void {
  const ui = useLayoutUi.getState();
  const ctx = layoutContext();
  const collapsed = useSettings.getState().layouts[ctx.orientation].collapsed;
  const allCollapsed = PANEL_IDS.every((id) => collapsed.includes(id));
  if (allCollapsed) {
    dispatchLayout({ type: 'setCollapsed', ids: ui.collapsedBefore ?? [] });
    useLayoutUi.setState({ collapsedBefore: null });
  } else {
    useLayoutUi.setState({ collapsedBefore: [...collapsed], overlay: null });
    dispatchLayout({ type: 'setCollapsed', ids: PANEL_IDS });
  }
}
