import { useEffect } from 'react';
import { domFocusKind, KeyboardController } from '../actions/keyboard';
import { ACTIONS, handlePasteEvent, isActionEnabled } from '../actions/registry';
import { useEditor } from '../state/editorStore';
import { dialogStack } from './dialogStack';

/**
 * Desktop keyboard shortcuts (a bonus: everything is also reachable by touch). The one keydown
 * handler of the app; every shortcut comes from the action registry.
 */
export function useShortcuts(): void {
  useEffect(() => {
    const kb = new KeyboardController({
      actions: ACTIONS,
      now: () => performance.now(),
      dialogOpen: () => dialogStack.open,
      focusKind: domFocusKind,
      getTools: () => {
        const s = useEditor.getState();
        return { tool: s.tool, previousTool: s.previousTool };
      },
      setTools: (t) => useEditor.setState(t),
      isEnabled: isActionEnabled,
    });
    const onDown = (e: KeyboardEvent) => void kb.keydown(e);
    const onUp = (e: KeyboardEvent) => kb.keyup(e);
    const onBlur = () => kb.blur();
    // A paste the keyboard handler did not take (browser menu): PNG images only, never in a
    // text field or dialog.
    const onPaste = (e: ClipboardEvent) => {
      if (dialogStack.open || domFocusKind(document.activeElement) === 'text') return;
      void handlePasteEvent(e);
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur); // e.g. Alt+Tab: the keyup goes to another window
    return () => {
      kb.blur();
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('paste', onPaste);
    };
  }, []);
}
