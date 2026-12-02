import type { ToolId } from '../tools/tool';
import type { ActionDef } from './registry';
import { matchesShortcut, type KeyLike } from './shortcut';

/** Holding a tool key at least this long makes the switch temporary (back on release). */
export const TEMP_TOOL_MS = 250;

/** What has focus when a key is pressed. */
export type FocusKind =
  /** input, textarea, select or contenteditable: no shortcut fires (only Esc closes dialogs). */
  | 'text'
  /** A button/link focused by mouse or touch. */
  | 'control'
  /** A button/link reached with the keyboard (focus ring visible). */
  | 'keyboardControl'
  | 'none';

export interface ToolState {
  tool: ToolId;
  previousTool: ToolId;
}

export interface KeyboardEnv {
  actions: readonly ActionDef[];
  now(): number;
  dialogOpen(): boolean;
  focusKind(target: unknown): FocusKind;
  getTools(): ToolState;
  setTools(s: ToolState): void;
  isEnabled(a: ActionDef): boolean;
}

export interface KeyEventLike extends KeyLike {
  repeat: boolean;
  target: unknown;
  preventDefault(): void;
}

interface Held {
  action: ActionDef;
  /** Tool state before a tool key was pressed (restored if the press was a hold). */
  before: ToolState | null;
  at: number;
}

/**
 * The one keyboard handler: matches key events against the action registry. DOM-free (the
 * environment is injected), so it is unit-tested directly.
 */
export class KeyboardController {
  /** Keys currently held that act on release, by KeyboardEvent.code. */
  private held = new Map<string, Held>();

  constructor(private env: KeyboardEnv) {}

  /** Returns the action that handled the event, if any. */
  keydown(e: KeyEventLike): ActionDef | null {
    const env = this.env;
    const focus = env.focusKind(e.target);
    const dialog = env.dialogOpen();
    const action = env.actions.find((a) => a.shortcuts.some((sc) => matchesShortcut(e, sc)));
    if (!action) return null;
    if (focus === 'text' && !(dialog && action.id === 'dialog.close')) return null;
    if (dialog && !action.inDialog) return null;
    if (action.yieldToControl === 'any' && (focus === 'control' || focus === 'keyboardControl')) {
      return null;
    }
    if (action.yieldToControl === 'keyboard' && focus === 'keyboardControl') return null;
    e.preventDefault(); // never the browser's own meaning (Save page, Find, zoom page, menu bar)
    if (e.repeat) {
      if (action.repeat && env.isEnabled(action)) action.run();
      return action;
    }
    if (!env.isEnabled(action)) return action;
    if (action.tool || action.release) {
      if (this.held.has(e.code)) return action;
      this.held.set(e.code, {
        action,
        before: action.tool ? env.getTools() : null,
        at: env.now(),
      });
    }
    action.run();
    return action;
  }

  keyup(e: { code: string; key: string; preventDefault(): void }): void {
    const h = this.held.get(e.code);
    if (!h) return;
    if (e.key === 'Alt') e.preventDefault(); // keep the menu bar from taking focus
    this.held.delete(e.code);
    this.finish(h);
  }

  /** Window lost focus: a keyup may never come, so end every held key now. */
  blur(): void {
    const all = [...this.held.values()];
    this.held.clear();
    for (const h of all) this.finish(h);
  }

  private finish(h: Held): void {
    const { action, before } = h;
    action.release?.();
    if (!action.tool || !before) return;
    const temporary = action.holdOnly || this.env.now() - h.at >= TEMP_TOOL_MS;
    // Only undo our own switch: if the user picked another tool meanwhile, keep it.
    if (temporary && this.env.getTools().tool === action.tool) this.env.setTools(before);
  }
}

const TEXT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const CONTROL_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);

/** DOM focus classification for the browser environment. */
export function domFocusKind(target: unknown): FocusKind {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return 'none';
  if (TEXT_TAGS.has(target.tagName) || (target as HTMLElement).isContentEditable) return 'text';
  const role = target.getAttribute('role');
  if (CONTROL_TAGS.has(target.tagName) || role === 'menuitem' || role === 'tab') {
    return focusVisible(target) ? 'keyboardControl' : 'control';
  }
  return 'none';
}

function focusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false; // very old browsers: treat as mouse focus
  }
}
