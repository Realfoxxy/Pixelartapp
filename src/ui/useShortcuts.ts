import { useEffect } from 'react';
import { useEditor } from '../state/editorStore';

/** Desktop keyboard shortcuts (a bonus: everything is also reachable by touch). */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const st = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.session.redo();
        else st.session.undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        st.session.redo();
      } else if (!mod && !e.altKey) {
        if (key === 'b') st.setTool('pencil');
        else if (key === 'e') st.setTool('eraser');
        else if (key === 'x') st.swapColors();
        else if (key === ']') st.setBrushSize(st.brushSize + 1);
        else if (key === '[') st.setBrushSize(st.brushSize - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
