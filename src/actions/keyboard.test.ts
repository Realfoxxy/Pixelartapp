import { beforeEach, describe, expect, it } from 'vitest';
import { packRgba } from '../core/color';
import { useEditor } from '../state/editorStore';
import { useSettings } from '../state/settingsStore';
import { toolOptionsOf } from '../state/toolState';
import { defaultToolSettings } from '../tools/toolSettings';
import { useAppUi } from '../ui/appUiStore';
import { KeyboardController, TEMP_TOOL_MS, type FocusKind, type KeyEventLike } from './keyboard';
import { ACTIONS, isActionEnabled } from './registry';

let clock = 0;
let dialog = false;
const target = (kind: FocusKind) => ({ kind });

function makeController() {
  return new KeyboardController({
    actions: ACTIONS,
    now: () => clock,
    dialogOpen: () => dialog,
    focusKind: (t) => (t as { kind?: FocusKind } | null)?.kind ?? 'none',
    getTools: () => {
      const s = useEditor.getState();
      return { tool: s.tool, previousTool: s.previousTool };
    },
    setTools: (t) => useEditor.setState(t),
    isEnabled: isActionEnabled,
  });
}

/** Keyboard event for a letter or named key; `code` defaults from the key. */
function key(
  k: string,
  opts: Partial<Omit<KeyEventLike, 'preventDefault'>> & { focus?: FocusKind } = {},
) {
  const code = opts.code ?? (/^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : k);
  let prevented = false;
  const e: KeyEventLike = {
    key: k,
    code,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    target: target(opts.focus ?? 'none'),
    ...opts,
    preventDefault: () => {
      prevented = true;
    },
  };
  return { e, prevented: () => prevented };
}

const tool = () => useEditor.getState().tool;
const size = (id: 'pencil' | 'eraser') => toolOptionsOf(id).brushSize;

describe('keyboard controller', () => {
  let kb: KeyboardController;
  beforeEach(() => {
    clock = 0;
    dialog = false;
    useEditor.setState({ tool: 'pencil', previousTool: 'pencil' });
    useSettings.setState({ tools: defaultToolSettings() });
    useSettings.getState().setToolSize('pencil', 4);
    useAppUi.setState({ dialog: null });
    kb = makeController();
  });

  const tap = (k: string, opts: Parameters<typeof key>[1] = {}) => {
    const d = key(k, opts);
    kb.keydown(d.e);
    kb.keyup(d.e);
    return d;
  };

  it('a short press switches tool permanently', () => {
    tap('e');
    expect(tool()).toBe('eraser');
    tap('b');
    expect(tool()).toBe('pencil');
  });

  it('typing in the hex field (or any text field) does not trigger tools', () => {
    for (const k of ['e', 'i', 'x', 'b', 'q', 'd']) {
      const d = tap(k, { focus: 'text' });
      expect(d.prevented()).toBe(false);
    }
    expect(tool()).toBe('pencil');
    const primary = useEditor.getState().primary;
    tap('x', { focus: 'text' });
    expect(useEditor.getState().primary).toBe(primary);
  });

  it('shortcuts pause while a dialog is open; Esc still works', () => {
    dialog = true;
    tap('e');
    expect(tool()).toBe('pencil');
    expect(kb.keydown(key('Escape').e)?.id).toBe('dialog.close');
    // Esc also closes a dialog when its text field has focus.
    expect(kb.keydown(key('Escape', { focus: 'text' }).e)?.id).toBe('dialog.close');
  });

  it('Q toggles between the current and the previous tool', () => {
    tap('e');
    tap('q');
    expect(tool()).toBe('pencil');
    tap('q');
    expect(tool()).toBe('eraser');
    tap('i');
    tap('q');
    expect(tool()).toBe('eraser');
  });

  it('holding a tool key > 250 ms makes it temporary: keyup returns to the previous tool', () => {
    tap('e'); // eraser, previous = pencil
    tap('b'); // pencil, previous = eraser
    const d = key('e');
    kb.keydown(d.e);
    expect(tool()).toBe('eraser');
    clock += 50;
    kb.keydown(key('e', { repeat: true }).e);
    clock += TEMP_TOOL_MS;
    kb.keyup(d.e);
    expect(tool()).toBe('pencil');
    // The temporary switch did not change what Q goes back to.
    expect(useEditor.getState().previousTool).toBe('eraser');
  });

  it('a lost keyup (window blur) never leaves the temporary tool', () => {
    kb.keydown(key('e').e);
    clock += TEMP_TOOL_MS + 1;
    kb.blur();
    expect(tool()).toBe('pencil');
    // A later stray keyup does nothing.
    kb.keyup(key('e').e);
    expect(tool()).toBe('pencil');
  });

  it('hold Alt = eyedropper only while held, even for a short hold', () => {
    const alt = key('Alt', { code: 'AltLeft', altKey: true });
    kb.keydown(alt.e);
    expect(tool()).toBe('eyedropper');
    expect(alt.prevented()).toBe(true);
    kb.keyup(alt.e);
    expect(tool()).toBe('pencil');
  });

  it('keeps a tool the user picked while holding a tool key', () => {
    const d = key('e');
    kb.keydown(d.e);
    useEditor.getState().setTool('eyedropper'); // e.g. tapped the toolbar
    clock += 1000;
    kb.keyup(d.e);
    expect(tool()).toBe('eyedropper');
  });

  it('brush size: [ ] by 1, Shift+[ ] by 5, by physical key', () => {
    tap('ü', { code: 'BracketRight' }); // Turkish Q
    expect(size('pencil')).toBe(5);
    tap('{', { code: 'BracketLeft', shiftKey: true });
    expect(size('pencil')).toBe(1);
    tap('}', { code: 'BracketRight', shiftKey: true });
    expect(size('pencil')).toBe(6);
  });

  it('Turkish Q: ğ/ü and Shift+ğ/ü (Ğ/Ü) change the active tool size only', () => {
    tap('ğ', { code: 'BracketLeft' });
    expect(size('pencil')).toBe(3);
    tap('Ü', { code: 'BracketRight', shiftKey: true });
    expect(size('pencil')).toBe(8);
    tap('Ğ', { code: 'BracketLeft', shiftKey: true });
    expect(size('pencil')).toBe(3);
    useEditor.getState().setTool('eraser');
    tap('ü', { code: 'BracketRight' });
    expect(size('eraser')).toBe(5); // factory 4 px + 1
    expect(size('pencil')).toBe(3); // untouched
    // AltGr+8 types "[" on Turkish Q: that is Ctrl+Alt, never a size step (no surprise edits).
    tap('[', { code: 'Digit8', ctrlKey: true, altKey: true });
    expect(size('eraser')).toBe(5);
  });

  it('D sets the default colors, X swaps them', () => {
    useEditor.setState({ primary: packRgba(1, 2, 3, 255), secondary: packRgba(4, 5, 6, 255) });
    tap('d');
    expect(useEditor.getState().primary).toBe(packRgba(0, 0, 0, 255));
    expect(useEditor.getState().secondary).toBe(packRgba(255, 255, 255, 255));
    tap('x');
    expect(useEditor.getState().primary).toBe(packRgba(255, 255, 255, 255));
  });

  it('opens dialogs from the keyboard, Ctrl or Cmd', () => {
    const s = tap('s', { metaKey: true });
    expect(s.prevented()).toBe(true);
    expect(useAppUi.getState().dialog).toBe('saveProject');
    tap('E', { code: 'KeyE', ctrlKey: true, shiftKey: true });
    expect(useAppUi.getState().dialog).toBe('export');
    tap('?', { code: 'Slash', shiftKey: true });
    expect(useAppUi.getState().dialog).toBe('shortcuts');
    tap('F1');
    tap('n', { altKey: true });
    expect(useAppUi.getState().dialog).toBe('new');
    expect(tool()).toBe('pencil'); // Ctrl+Shift+E is not the eraser
  });

  it('zoom keys call the viewport (centre-keeping zoom)', () => {
    const calls: string[] = [];
    useEditor.setState({
      viewport: {
        fit: () => calls.push('fit'),
        zoomStep: (d) => calls.push(`step${d}`),
        zoomTo: (z) => calls.push(`to${z}`),
        setPanKey: (down) => calls.push(`pan${down}`),
        readComposite: () => null,
        compositePasses: () => 0,
      },
    });
    tap('+', { code: 'Equal', shiftKey: true });
    tap('=', { code: 'Equal' });
    tap('-', { code: 'Minus' });
    tap('0', { code: 'Digit0', ctrlKey: true });
    tap('1', { code: 'Digit1', ctrlKey: true });
    const space = key(' ', { code: 'Space' });
    kb.keydown(space.e);
    kb.keyup(space.e);
    expect(calls).toEqual(['step1', 'step1', 'step-1', 'fit', 'to1', 'pantrue', 'panfalse']);
    useEditor.setState({ viewport: null });
  });

  it('Tab leaves keyboard focus navigation alone; Enter leaves focused buttons alone', () => {
    expect(kb.keydown(key('Tab', { focus: 'keyboardControl' }).e)).toBeNull();
    dialog = true;
    expect(kb.keydown(key('Enter', { focus: 'control' }).e)).toBeNull();
    expect(kb.keydown(key('Enter').e)?.id).toBe('dialog.confirm');
  });
});
