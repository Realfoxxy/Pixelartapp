import type { JSX } from 'react';
import { packRgba } from '../core/color';
import type { StringKey } from '../i18n';
import { useEditor } from '../state/editorStore';
import { useSettings } from '../state/settingsStore';
import type { ToolId } from '../tools/tool';
import { useAppUi } from '../ui/appUiStore';
import { dialogStack } from '../ui/dialogStack';
import {
  CanvasSizeIcon,
  CircleIcon,
  ExportIcon,
  EraserIcon,
  EyedropperIcon,
  FitIcon,
  GridIcon,
  KeyboardIcon,
  LayoutIcon,
  MinusIcon,
  NewIcon,
  OpenIcon,
  OpenProjectIcon,
  PencilIcon,
  PlusIcon,
  RedoIcon,
  ResetLayoutIcon,
  SaveIcon,
  SettingsIcon,
  SquareIcon,
  SwapIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../ui/icons';
import { togglePanels, useLayoutUi } from '../ui/layout/layoutStore';
import type { Shortcut } from './shortcut';

/**
 * ACTION REGISTRY: every user action is defined once here. Toolbar buttons, keyboard shortcuts,
 * the shortcut help dialog, the command palette (phase 10) and custom mappings (phase 13) all
 * read from it. A new tool or command adds its action here.
 */

export const ACTION_GROUPS = ['tools', 'view', 'color', 'file', 'edit'] as const;
export type ActionGroup = (typeof ACTION_GROUPS)[number];

export interface ActionDef {
  id: ActionId;
  group: ActionGroup;
  label: StringKey;
  icon?: () => JSX.Element;
  /** Default desktop shortcuts; the first is the one shown in tooltips. */
  shortcuts: readonly Shortcut[];
  run(): void;
  /** Default: always enabled. */
  enabled?(): boolean;
  /** Tool actions: a short press switches tool; holding > 250 ms switches only while held. */
  tool?: ToolId;
  /** Tool actions that are always temporary (hold Alt = eyedropper). */
  holdOnly?: boolean;
  /** Held actions (Space = pan): runs on key release or when the window loses focus. */
  release?(): void;
  /** Also works while a dialog is open (Esc, Enter). */
  inDialog?: boolean;
  /**
   * Leaves the key to the focused control: 'keyboard' = only when it was reached by keyboard
   * (Tab keeps moving focus), 'any' = whenever a button or link has focus (Enter clicks it).
   */
  yieldToControl?: 'keyboard' | 'any';
  /** Auto-repeat of a held key runs it again. */
  repeat?: boolean;
}

export type ActionId =
  | 'tool.pencil'
  | 'tool.eraser'
  | 'tool.eyedropper'
  | 'tool.eyedropperHold'
  | 'tool.previous'
  | 'brush.bigger'
  | 'brush.smaller'
  | 'brush.bigger5'
  | 'brush.smaller5'
  | 'brush.square'
  | 'brush.circle'
  | 'color.swap'
  | 'color.default'
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.fit'
  | 'view.zoom100'
  | 'view.pan'
  | 'view.grid'
  | 'view.panels'
  | 'view.editLayout'
  | 'view.resetLayout'
  | 'view.shortcuts'
  | 'file.new'
  | 'file.openAny'
  | 'file.open'
  | 'file.openProject'
  | 'file.saveProject'
  | 'file.export'
  | 'file.closeTab'
  | 'file.prevTab'
  | 'file.nextTab'
  | 'file.settings'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.canvasSize'
  | 'dialog.close'
  | 'dialog.confirm';

const ed = () => useEditor.getState();
const ui = () => useAppUi.getState();
const viewport = () => ed().viewport;
const hasViewport = () => viewport() !== null;
const k = (key: string, extra: Omit<Shortcut, 'key'> = {}): Shortcut => ({ key, ...extra });
const c = (code: string, extra: Omit<Shortcut, 'code'> = {}): Shortcut => ({ code, ...extra });
const tool = (id: ToolId) => () => ed().setTool(id);

type Defs = { [K in ActionId]: Omit<ActionDef, 'id'> };

const DEFS: Defs = {
  // Tools
  'tool.pencil': {
    group: 'tools',
    label: 'tool.pencil',
    icon: PencilIcon,
    shortcuts: [k('b')],
    tool: 'pencil',
    run: tool('pencil'),
  },
  'tool.eraser': {
    group: 'tools',
    label: 'tool.eraser',
    icon: EraserIcon,
    shortcuts: [k('e')],
    tool: 'eraser',
    run: tool('eraser'),
  },
  'tool.eyedropper': {
    group: 'tools',
    label: 'tool.eyedropper',
    icon: EyedropperIcon,
    shortcuts: [k('i')],
    tool: 'eyedropper',
    run: tool('eyedropper'),
  },
  'tool.eyedropperHold': {
    group: 'tools',
    label: 'action.eyedropperHold',
    icon: EyedropperIcon,
    shortcuts: [k('Alt')],
    tool: 'eyedropper',
    holdOnly: true,
    run: tool('eyedropper'),
  },
  'tool.previous': {
    group: 'tools',
    label: 'action.previousTool',
    shortcuts: [k('q')],
    run: () => ed().setTool(ed().previousTool),
  },
  'brush.bigger': {
    group: 'tools',
    label: 'brush.bigger',
    icon: PlusIcon,
    shortcuts: [c('BracketRight')],
    repeat: true,
    run: () => ed().setBrushSize(ed().brushSize + 1),
  },
  'brush.smaller': {
    group: 'tools',
    label: 'brush.smaller',
    icon: MinusIcon,
    shortcuts: [c('BracketLeft')],
    repeat: true,
    run: () => ed().setBrushSize(ed().brushSize - 1),
  },
  'brush.bigger5': {
    group: 'tools',
    label: 'action.brushBigger5',
    shortcuts: [c('BracketRight', { shift: true })],
    repeat: true,
    run: () => ed().setBrushSize(ed().brushSize + 5),
  },
  'brush.smaller5': {
    group: 'tools',
    label: 'action.brushSmaller5',
    shortcuts: [c('BracketLeft', { shift: true })],
    repeat: true,
    run: () => ed().setBrushSize(ed().brushSize - 5),
  },
  'brush.square': {
    group: 'tools',
    label: 'brush.square',
    icon: SquareIcon,
    shortcuts: [],
    run: () => ed().setBrushShape('square'),
  },
  'brush.circle': {
    group: 'tools',
    label: 'brush.circle',
    icon: CircleIcon,
    shortcuts: [],
    run: () => ed().setBrushShape('circle'),
  },
  // Color
  'color.swap': {
    group: 'color',
    label: 'color.swap',
    icon: SwapIcon,
    shortcuts: [k('x')],
    run: () => ed().swapColors(),
  },
  'color.default': {
    group: 'color',
    label: 'action.defaultColors',
    shortcuts: [k('d')],
    run: () => {
      ed().setPrimary(packRgba(0, 0, 0, 255));
      ed().setSecondary(packRgba(255, 255, 255, 255));
    },
  },
  // View. "+" and "-" match the typed character, so the keys labelled + and - work on every
  // layout (on a Turkish Q keyboard the physical US "=" key types "-").
  'view.zoomIn': {
    group: 'view',
    label: 'view.zoomIn',
    icon: ZoomInIcon,
    shortcuts: [k('+', { shift: 'any' }), k('=', { shift: 'any' }), c('NumpadAdd')],
    repeat: true,
    enabled: hasViewport,
    run: () => viewport()?.zoomStep(1),
  },
  'view.zoomOut': {
    group: 'view',
    label: 'view.zoomOut',
    icon: ZoomOutIcon,
    shortcuts: [k('-'), c('NumpadSubtract')],
    repeat: true,
    enabled: hasViewport,
    run: () => viewport()?.zoomStep(-1),
  },
  'view.fit': {
    group: 'view',
    label: 'view.fit',
    icon: FitIcon,
    shortcuts: [c('Digit0', { mod: true }), c('Numpad0', { mod: true })],
    enabled: hasViewport,
    run: () => viewport()?.fit(),
  },
  'view.zoom100': {
    group: 'view',
    label: 'action.zoom100',
    shortcuts: [c('Digit1', { mod: true }), c('Numpad1', { mod: true })],
    enabled: hasViewport,
    run: () => viewport()?.zoomTo(1),
  },
  'view.pan': {
    group: 'view',
    label: 'action.panHold',
    shortcuts: [c('Space')],
    run: () => viewport()?.setPanKey(true),
    release: () => viewport()?.setPanKey(false),
  },
  'view.grid': {
    group: 'view',
    label: 'view.grid',
    icon: GridIcon,
    // "'" needs Shift on some layouts (Turkish Q: Shift+2).
    shortcuts: [k("'", { mod: true, shift: 'any' })],
    run: () => useSettings.getState().toggleGrid(),
  },
  'view.panels': {
    group: 'view',
    label: 'action.togglePanels',
    shortcuts: [c('Tab')],
    yieldToControl: 'keyboard',
    run: togglePanels,
  },
  'view.editLayout': {
    group: 'view',
    label: 'layout.edit',
    icon: LayoutIcon,
    shortcuts: [],
    run: () => {
      const l = useLayoutUi.getState();
      l.setEditing(!l.editing);
    },
  },
  'view.resetLayout': {
    group: 'view',
    label: 'layout.reset',
    icon: ResetLayoutIcon,
    shortcuts: [],
    run: () => ui().openDialog('resetLayout'),
  },
  'view.shortcuts': {
    group: 'view',
    label: 'action.shortcuts',
    icon: KeyboardIcon,
    shortcuts: [k('?', { shift: 'any' }), c('F1')],
    run: () => ui().openDialog('shortcuts'),
  },
  // File
  'file.new': {
    group: 'file',
    label: 'file.new',
    icon: NewIcon,
    shortcuts: [k('n', { alt: true })],
    run: () => ui().openDialog('new'),
  },
  'file.openAny': {
    group: 'file',
    label: 'action.openAny',
    icon: OpenIcon,
    shortcuts: [k('o', { mod: true })],
    enabled: () => ui().files !== null,
    run: () => ui().files?.pickAny(),
  },
  'file.open': {
    group: 'file',
    label: 'file.open',
    icon: OpenIcon,
    shortcuts: [],
    enabled: () => ui().files !== null,
    run: () => ui().files?.pickImages(),
  },
  'file.openProject': {
    group: 'file',
    label: 'file.openProject',
    icon: OpenProjectIcon,
    shortcuts: [],
    enabled: () => ui().files !== null,
    run: () => ui().files?.pickProject(),
  },
  'file.saveProject': {
    group: 'file',
    label: 'file.saveProject',
    icon: SaveIcon,
    shortcuts: [k('s', { mod: true })],
    run: () => ui().openDialog('saveProject'),
  },
  'file.export': {
    group: 'file',
    label: 'file.export',
    icon: ExportIcon,
    shortcuts: [k('e', { mod: true, shift: true })],
    run: () => ui().openDialog('export'),
  },
  'file.closeTab': {
    group: 'file',
    label: 'action.closeTab',
    shortcuts: [k('w', { alt: true })],
    run: () => ui().requestClose(ed().session),
  },
  'file.prevTab': {
    group: 'file',
    label: 'action.prevTab',
    shortcuts: [c('PageUp', { mod: true })],
    enabled: () => ed().docs.documents.length > 1,
    run: () => ed().docs.activateRelative(-1),
  },
  'file.nextTab': {
    group: 'file',
    label: 'action.nextTab',
    shortcuts: [c('PageDown', { mod: true })],
    enabled: () => ed().docs.documents.length > 1,
    run: () => ed().docs.activateRelative(1),
  },
  'file.settings': {
    group: 'file',
    label: 'settings.title',
    icon: SettingsIcon,
    shortcuts: [],
    run: () => ui().openDialog('settings'),
  },
  // Edit
  'edit.undo': {
    group: 'edit',
    label: 'action.undo',
    icon: UndoIcon,
    shortcuts: [k('z', { mod: true })],
    repeat: true,
    enabled: () => ed().session.history.canUndo,
    run: () => ed().session.undo(),
  },
  'edit.redo': {
    group: 'edit',
    label: 'action.redo',
    icon: RedoIcon,
    shortcuts: [k('y', { mod: true }), k('z', { mod: true, shift: true })],
    repeat: true,
    enabled: () => ed().session.history.canRedo,
    run: () => ed().session.redo(),
  },
  'edit.canvasSize': {
    group: 'edit',
    label: 'image.canvasSize',
    icon: CanvasSizeIcon,
    shortcuts: [],
    run: () => ui().openDialog('canvasSize'),
  },
  'dialog.close': {
    group: 'edit',
    label: 'action.closeDialog',
    shortcuts: [k('Escape', { shift: 'any' })],
    inDialog: true,
    enabled: () => dialogStack.open || useLayoutUi.getState().overlay !== null,
    run: () => {
      const top = dialogStack.top();
      if (top) top.close();
      else useLayoutUi.getState().setOverlay(null);
    },
  },
  'dialog.confirm': {
    group: 'edit',
    label: 'action.confirmDialog',
    shortcuts: [k('Enter')],
    inDialog: true,
    yieldToControl: 'any',
    enabled: () => dialogStack.open,
    run: () => void dialogStack.top()?.confirm(),
  },
};

/** All actions, in display order. */
export const ACTIONS: readonly ActionDef[] = (Object.keys(DEFS) as ActionId[]).map((id) => ({
  id,
  ...DEFS[id],
}));

const BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));

export function getAction(id: ActionId): ActionDef {
  return BY_ID.get(id)!;
}

export const isActionEnabled = (a: ActionDef): boolean => a.enabled?.() ?? true;

/** Runs an action if it is enabled (toolbar buttons, help dialog). */
export function runAction(id: ActionId): void {
  const a = getAction(id);
  if (isActionEnabled(a)) a.run();
}
