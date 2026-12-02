import { useEffect } from 'react';
import { useEditor } from '../state/editorStore';
import { useSettings } from '../state/settingsStore';
import type { ToolId } from '../tools/tool';

/** Desktop keyboard shortcuts (a bonus: everything is also reachable by touch). */
export function useShortcuts({ onSaveProject }: { onSaveProject: () => void }): void {
  useEffect(() => {
    // Hold Alt = temporary eyedropper; releasing Alt returns to the previous tool.
    let toolBeforeAlt: ToolId | null = null;
    const endAlt = () => {
      const st = useEditor.getState();
      if (toolBeforeAlt && st.tool === 'eyedropper') st.setTool(toolBeforeAlt);
      toolBeforeAlt = null;
    };
    const onAltDown = (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return;
      e.preventDefault(); // keep the browser menu bar from taking focus
      const st = useEditor.getState();
      if (e.repeat || toolBeforeAlt || st.tool === 'eyedropper') return;
      toolBeforeAlt = st.tool;
      st.setTool('eyedropper');
    };
    const onAltUp = (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return;
      e.preventDefault();
      endAlt();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const st = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's' && !e.altKey) {
        e.preventDefault(); // never the browser's "Save page"
        if (!e.repeat) onSaveProject();
      } else if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.session.redo();
        else st.session.undo();
      } else if (mod && e.key === "'") {
        e.preventDefault();
        useSettings.getState().toggleGrid();
      } else if (mod && key === 'y') {
        e.preventDefault();
        st.session.redo();
      } else if (!mod && !e.altKey) {
        if (key === 'b') st.setTool('pencil');
        else if (key === 'e') st.setTool('eraser');
        else if (key === 'i') st.setTool('eyedropper');
        else if (key === 'x') st.swapColors();
        else if (key === ']') st.setBrushSize(st.brushSize + 1);
        else if (key === '[') st.setBrushSize(st.brushSize - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onAltDown);
    window.addEventListener('keyup', onAltUp);
    window.addEventListener('blur', endAlt); // Alt released outside the window (e.g. Alt+Tab)
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onAltDown);
      window.removeEventListener('keyup', onAltUp);
      window.removeEventListener('blur', endAlt);
    };
  }, [onSaveProject]);
}
