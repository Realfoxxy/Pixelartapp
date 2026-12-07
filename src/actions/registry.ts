import type { JSX } from 'react';
import { packRgba } from '../core/color';
import type { StringKey } from '../i18n';
import { useEditor } from '../state/editorStore';
import { useSettings } from '../state/settingsStore';
import { setActiveToolOptions, stepActiveToolSize, toolOptionsOf } from '../state/toolState';
import type { SelectMode } from '../core/selectionOps';
import { SELECT_TOOL, type SelectMethod, type ToolId } from '../tools/tool';
import * as sel from '../state/selectionActions';
import { applyFloating, liftSelection, refreshPreview, startTransform } from '../state/floating';
import { flipFloating, setTransformMode, type TransformMode } from '../state/transformOps';
import { nudge } from '../tools/moveTool';
import { renderFloatsInWorker } from '../workers/paintClient';
import {
  clipboardData,
  copyMerged,
  copySelection,
  pasteAsNewLayer,
  pasteClip,
  setClipboard,
  type ClipData,
} from '../state/clipboard';
import { clearSelection, cropToSelection, trimCanvas, turnCanvasOp } from '../state/editOps';
import type { CanvasTurn } from '../core/canvasSize';
import { clipFromPasteEvent, readSystemClipboard } from '../ui/systemClipboard';
import { MAX_IMPORT_FILE_BYTES, MAX_SPRITE_SIZE } from '../core/limits';
import { useAppUi } from '../ui/appUiStore';
import { dialogStack } from '../ui/dialogStack';
import {
  BucketIcon,
  CanvasSizeIcon,
  CheckIcon,
  CircleIcon,
  CloseIcon,
  ContourIcon,
  CurveIcon,
  DeselectIcon,
  EllipseIcon,
  HandIcon,
  LineBrushIcon,
  LineIcon,
  PixelPerfectIcon,
  PolygonIcon,
  RectangleIcon,
  RectSelectIcon,
  SelectAllIcon,
  SprayIcon,
  ZoomToolIcon,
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
  AdjustIcon,
  EditIcon,
  ImageIcon,
  LibraryIcon,
  LockIcon,
  PaletteIcon,
  RampIcon,
  TrashIcon,
  LayersIcon,
  FolderIcon,
  DuplicateIcon,
  MergeDownIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  EyeIcon,
  DuplicateFrameIcon,
  FirstFrameIcon,
  LastFrameIcon,
  LinkIcon,
  LoopIcon,
  MoveLeftIcon,
  MoveRightIcon,
  NewFrameIcon,
  NextFrameIcon,
  OnionIcon,
  PlayIcon,
  PrevFrameIcon,
  TagIcon,
  TimerIcon,
  UnlinkIcon,
  ColorSelectIcon,
  CropIcon,
  RotateCcwIcon,
  RotateCwIcon,
  Rotate180Icon,
  TrimIcon,
  ClearIcon,
  CopyIcon,
  CopyMergedIcon,
  PasteLayerIcon,
  PasteSystemIcon,
  CutIcon,
  PasteIcon,
  BookmarkIcon,
  ModifySelectionIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BendIcon,
  FlipHIcon,
  FlipVIcon,
  MoveIcon,
  PerspectiveIcon,
  QuickMaskIcon,
  SkewIcon,
  TransformIcon,
  WarpIcon,
  InvertSelectionIcon,
  LassoIcon,
  LayerContentIcon,
  ModeAddIcon,
  ModeIntersectIcon,
  ModeReplaceIcon,
  ModeSubtractIcon,
  PolygonSelectIcon,
  ReselectIcon,
  SelectEllipseIcon,
  WandIcon,
} from '../ui/icons';
import { togglePanels, useLayoutUi } from '../ui/layout/layoutStore';
import * as pal from '../ui/palette/paletteActions';
import { clearSwatchSelection } from '../ui/palette/paletteUiStore';
import { adjustActiveCel } from '../state/colorOps';
import * as lo from '../state/layerOps';
import * as tl from '../state/timelineOps';
import { usePlayback } from '../state/playbackController';
import { SPEEDS } from '../core/playback';
import { canDeleteLayer, layerOpError, mergeTarget } from '../state/layerOps';
import { hasCels, isLockedDeep, panelRows } from '../core/layers';
import { MAX_LAYERS } from '../core/limits';
import { translate } from '../i18n';
import { showToast } from '../ui/toastStore';
import { warnIfLargeMemory } from '../ui/memoryWarning';
import type { Shortcut, WheelGesture } from './shortcut';

/**
 * ACTION REGISTRY: every user action is defined once here. Toolbar buttons, keyboard shortcuts,
 * the shortcut help dialog, the command palette (phase 10) and custom mappings (phase 13) all
 * read from it. A new tool or command adds its action here.
 */

export const ACTION_GROUPS = [
  'tools',
  'view',
  'color',
  'palette',
  'adjust',
  'layer',
  'timeline',
  'file',
  'edit',
  'select',
] as const;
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
  /** Wheel gestures over the canvas that do the same (handled in CanvasView, documented here). */
  wheel?: readonly WheelGesture[];
}

export type ActionId =
  | 'tool.pencil'
  | 'tool.eraser'
  | 'tool.eyedropper'
  | 'tool.eyedropperHold'
  | 'tool.line'
  | 'tool.curve'
  | 'tool.rectangle'
  | 'tool.ellipse'
  | 'tool.contour'
  | 'tool.polygon'
  | 'tool.bucket'
  | 'tool.spray'
  | 'tool.hand'
  | 'tool.zoom'
  | 'tool.select'
  | 'tool.move'
  | 'edit.transform'
  | 'transform.apply'
  | 'transform.cancel'
  | 'transform.scale'
  | 'transform.skew'
  | 'transform.perspective'
  | 'transform.warp'
  | 'transform.bend'
  | 'canvas.flipH'
  | 'canvas.flipV'
  | 'canvas.rotateCw'
  | 'canvas.rotateCcw'
  | 'canvas.rotate180'
  | 'canvas.crop'
  | 'canvas.trim'
  | 'edit.copy'
  | 'edit.cut'
  | 'edit.copyMerged'
  | 'edit.paste'
  | 'edit.pasteNewLayer'
  | 'edit.pasteSystem'
  | 'edit.clear'
  | 'edit.flipH'
  | 'edit.flipV'
  | 'edit.nudgeLeft'
  | 'edit.nudgeRight'
  | 'edit.nudgeUp'
  | 'edit.nudgeDown'
  | 'select.quickMask'
  | 'select.modify'
  | 'select.named'
  | 'tool.previous'
  | 'tool.pixelPerfect'
  | 'tool.shapeFill'
  | 'tool.resetOptions'
  | 'shape.commit'
  | 'shape.cancel'
  | 'brush.bigger'
  | 'brush.smaller'
  | 'brush.bigger5'
  | 'brush.smaller5'
  | 'brush.square'
  | 'brush.circle'
  | 'brush.line'
  | 'select.all'
  | 'select.none'
  | 'select.rect'
  | 'select.ellipse'
  | 'select.lasso'
  | 'select.polygon'
  | 'select.wand'
  | 'select.color'
  | 'select.replace'
  | 'select.add'
  | 'select.subtract'
  | 'select.intersect'
  | 'select.reselect'
  | 'select.invert'
  | 'select.layerContent'
  | 'color.swap'
  | 'color.default'
  | 'color.mode'
  | 'color.remap'
  | 'palette.addColor'
  | 'palette.removeColors'
  | 'palette.duplicateColors'
  | 'palette.editColor'
  | 'palette.selectNone'
  | 'palette.sortHue'
  | 'palette.sortSaturation'
  | 'palette.sortLightness'
  | 'palette.ramp'
  | 'palette.new'
  | 'palette.duplicate'
  | 'palette.rename'
  | 'palette.delete'
  | 'palette.prev'
  | 'palette.next'
  | 'palette.lock'
  | 'palette.library'
  | 'palette.import'
  | 'palette.paste'
  | 'palette.export'
  | 'palette.extract'
  | 'palette.compact'
  | 'adjust.replace'
  | 'adjust.invert'
  | 'adjust.hsl'
  | 'adjust.brightnessContrast'
  | 'adjust.curve'
  | 'layer.new'
  | 'layer.newGroup'
  | 'layer.duplicate'
  | 'layer.delete'
  | 'layer.properties'
  | 'layer.moveUp'
  | 'layer.moveDown'
  | 'layer.selectAbove'
  | 'layer.selectBelow'
  | 'layer.toggleVisible'
  | 'layer.toggleLock'
  | 'layer.mergeDown'
  | 'layer.flatten'
  | 'layer.viaCopy'
  | 'layer.fromSelection'
  | 'layer.toBackground'
  | 'layer.toLayer'
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.fit'
  | 'view.zoom100'
  | 'view.pan'
  | 'view.grid'
  | 'view.panels'
  | 'view.editLayout'
  | 'view.resetLayout'
  | 'view.useNewLayout'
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
  | 'frame.first'
  | 'frame.prev'
  | 'frame.next'
  | 'frame.last'
  | 'frame.play'
  | 'frame.loop'
  | 'frame.speed'
  | 'frame.new'
  | 'frame.duplicate'
  | 'frame.duplicateLinked'
  | 'frame.delete'
  | 'frame.moveEarlier'
  | 'frame.moveLater'
  | 'frame.duration'
  | 'cel.link'
  | 'cel.unlink'
  | 'cel.clear'
  | 'tag.new'
  | 'tag.properties'
  | 'tag.delete'
  | 'onion.toggle'
  | 'onion.settings'
  | 'dialog.close'
  | 'dialog.confirm';

const ed = () => useEditor.getState();
const ui = () => useAppUi.getState();
const viewport = () => ed().viewport;
const hasViewport = () => viewport() !== null;
const k = (key: string, extra: Omit<Shortcut, 'key'> = {}): Shortcut => ({ key, ...extra });
const c = (code: string, extra: Omit<Shortcut, 'code'> = {}): Shortcut => ({ code, ...extra });
const tool = (id: ToolId) => () => ed().setTool(id);
const pending = () => ed().session.pendingEdit;
/** No stroke in progress and no shape waiting (palette and color edits are safe). */
const idle = () => !ed().session.recorder.active && pending() === null;
/** A registry entry for a tool with its default shortcut. */
const toolDef = (
  id: ToolId,
  label: Omit<ActionDef, 'id'>['label'],
  icon: () => JSX.Element,
  shortcuts: readonly Shortcut[],
): Omit<ActionDef, 'id'> => ({ group: 'tools', label, icon, shortcuts, tool: id, run: tool(id) });

type Defs = { [K in ActionId]: Omit<ActionDef, 'id'> };

/** A Select-tool method button: switches to that method (remembered for the Select button). */
const selectMethodDef = (
  m: SelectMethod,
  label: StringKey,
  icon: () => JSX.Element,
  shortcuts: readonly Shortcut[],
): Omit<ActionDef, 'id'> => ({
  group: 'select',
  label,
  icon,
  shortcuts,
  tool: SELECT_TOOL[m],
  run: () => {
    useSettings.getState().setSharedToolOptions({ selectMethod: m });
    ed().setTool(SELECT_TOOL[m]);
  },
});

/** A selection mode toggle (no modifier keys needed on touch). */
const selectModeDef = (m: SelectMode, icon: () => JSX.Element): Omit<ActionDef, 'id'> => ({
  group: 'select',
  label: `select.mode.${m}`,
  icon,
  shortcuts: [],
  run: () => useSettings.getState().setSharedToolOptions({ selectMode: m }),
});

const doc = () => ed().session;
/** Runs a frame/cel operation (stops playback first); warns when memory grows large. */
const frameOp = (fn: () => boolean) => () => {
  if (!idle()) return;
  usePlayback.getState().stop();
  if (fn()) warnIfLargeMemory(doc());
};
const activeLayer = () => doc().activeLayer;
/** Runs a layer operation; a refusal with a reason shows it as a toast. */
const layerOp = (fn: () => boolean) => () => {
  if (!idle()) return;
  if (fn()) {
    warnIfLargeMemory(doc());
    return;
  }
  const why = layerOpError();
  if (why) {
    const lang = useSettings.getState().uiLanguage;
    showToast(translate(lang, `layer.error.${why}`, { max: MAX_LAYERS }));
  }
};
/** Selects the next layer row above (dir 1) or below (-1) in the Layers panel order. */
function selectNeighbour(dir: 1 | -1): void {
  const d = doc();
  const rows = panelRows(d.sprite.layers);
  const i = rows.findIndex((r) => r.layer.id === d.activeLayerId);
  const next = rows[i - dir];
  if (!next) return;
  d.pendingEdit?.commit();
  d.activeLayerId = next.layer.id;
  d.emitChange();
}
const pixelLayerEditable = () => {
  const l = activeLayer();
  return idle() && hasCels(l) && !isLockedDeep(doc().sprite.layers, l);
};

/** A transform (or floating paste) is open in the active document. */
const transformOpen = () => doc().floating !== null && doc().pendingEdit !== null;

/** Options for lifting pixels: edit scope, whole layer (Move tool option), hole color. */
const liftOptions = (label: string, wholeLayer = false) => ({
  scope: toolOptionsOf().editScope,
  wholeLayer,
  label,
  holeColor: doc().constrainColor((ed().secondary | 0xff000000) >>> 0),
});

function toastKey(key: StringKey): void {
  showToast(translate(useSettings.getState().uiLanguage, key));
}

/** Edit > Transform: lifts the selection into an open transform (Transform tool active). */
function openTransform(): void {
  const d = doc();
  const before = ed().tool;
  const o = toolOptionsOf('transform');
  // Switch first: switching tools commits a pending edit, which must not be this transform.
  ed().setTool('transform');
  const back = () => {
    if (ed().tool === 'transform') ed().setTool(before === 'transform' ? 'selectRect' : before);
  };
  const fl = startTransform(
    d,
    {
      ...liftOptions('Transform'),
      algo: o.rotateAlgo,
      cleanup: o.transformCleanup,
      renderOffThread: renderFloatsInWorker,
      busy: (on) => ui().setBusy(on),
    },
    back,
  );
  if (fl) return;
  back();
  const block = d.celBlock;
  toastKey(block && block !== 'reference' ? `layer.block.${block}` : 'transform.nothing');
}

const canvasTurnDef = (
  op: CanvasTurn,
  label: StringKey,
  icon: () => JSX.Element,
): Omit<ActionDef, 'id'> => ({
  group: 'edit',
  label,
  icon,
  shortcuts: [],
  enabled: idle,
  run: () => turnCanvasOp(doc(), op),
});

/** Pastes clipboard data as a floating transform (move / scale it, then Apply). */
function pasteAndTransform(c: ClipData): void {
  const d = doc();
  if (d.recorder.active) return;
  d.pendingEdit?.commit();
  if (!pasteClip(d, c)) return;
  openTransform();
}

/** Paste from the system clipboard (a PNG), on a user gesture only. */
async function pasteFromSystem(): Promise<void> {
  const res = await readSystemClipboard();
  if (typeof res === 'string') {
    const lang = useSettings.getState().uiLanguage;
    showToast(
      translate(lang, `clipboard.${res}`, {
        max: MAX_SPRITE_SIZE,
        mb: MAX_IMPORT_FILE_BYTES / (1024 * 1024),
      }),
    );
    return;
  }
  setClipboard(res);
  pasteAndTransform(res);
}

/** Paste event (browser Edit > Paste, or a key the browser did not give us): PNG images only. */
export async function handlePasteEvent(e: ClipboardEvent): Promise<void> {
  const res = await clipFromPasteEvent(e);
  if (res === null) return;
  if (typeof res === 'string') {
    toastKey(`clipboard.${res}`);
    return;
  }
  setClipboard(res);
  pasteAndTransform(res);
}

/** Flip of the selected pixels: inside an open transform, or lifted and applied at once. */
function flipSelection(axis: 'h' | 'v'): void {
  const d = doc();
  if (d.floating) {
    flipFloating(d.floating, axis);
    refreshPreview(d);
    return;
  }
  const fl = liftSelection(d, liftOptions(axis === 'h' ? 'Flip horizontal' : 'Flip vertical'));
  if (!fl) return;
  d.setFloating(fl);
  flipFloating(fl, axis);
  applyFloating(d);
}

const transformModeDef = (m: TransformMode, icon: () => JSX.Element): Omit<ActionDef, 'id'> => ({
  group: 'edit',
  label: `transform.${m}`,
  icon,
  shortcuts: [],
  enabled: () => doc().floating !== null,
  run: () => {
    const fl = doc().floating;
    if (!fl) return;
    setTransformMode(fl, m);
    refreshPreview(doc());
  },
});

/** 1 px nudge (on-screen buttons, arrow keys): one undo step each (or inside a transform). */
const nudgeDef = (
  label: StringKey,
  icon: () => JSX.Element,
  code: string,
  dx: number,
  dy: number,
): Omit<ActionDef, 'id'> => ({
  group: 'edit',
  label,
  icon,
  shortcuts: [c(code)],
  repeat: true,
  enabled: () =>
    !doc().recorder.active &&
    (doc().floating !== null || doc().selection.mask !== null || ed().tool === 'move'),
  run: () =>
    nudge(doc(), dx, dy, () =>
      liftSelection(doc(), liftOptions('Move', toolOptionsOf('move').moveLayer)),
    ),
});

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
  'tool.line': toolDef('line', 'tool.line', LineIcon, [k('l')]),
  'tool.curve': toolDef('curve', 'tool.curve', CurveIcon, [k('l', { shift: true })]),
  'tool.rectangle': toolDef('rectangle', 'tool.rectangle', RectangleIcon, [k('u')]),
  'tool.ellipse': toolDef('ellipse', 'tool.ellipse', EllipseIcon, [k('u', { shift: true })]),
  'tool.contour': toolDef('contour', 'tool.contour', ContourIcon, [k('o')]),
  'tool.polygon': toolDef('polygon', 'tool.polygon', PolygonIcon, [k('o', { shift: true })]),
  'tool.bucket': toolDef('bucket', 'tool.bucket', BucketIcon, [k('g')]),
  'tool.spray': toolDef('spray', 'tool.spray', SprayIcon, [k('s', { shift: true })]),
  'tool.hand': toolDef('hand', 'tool.hand', HandIcon, [k('h')]),
  'tool.zoom': toolDef('zoom', 'tool.zoom', ZoomToolIcon, [k('z')]),
  'tool.select': {
    group: 'tools',
    label: 'tool.select',
    icon: RectSelectIcon,
    shortcuts: [k('m')],
    // The tools-column Select button opens the method used last.
    tool: 'selectRect',
    run: () => ed().setTool(SELECT_TOOL[toolOptionsOf().selectMethod]),
  },
  'tool.move': toolDef('move', 'tool.move', MoveIcon, [k('v')]),
  'edit.transform': {
    group: 'edit',
    label: 'tool.transform',
    icon: TransformIcon,
    // Not Ctrl+T: browsers keep it for a new tab.
    shortcuts: [k('t')],
    enabled: () => !doc().recorder.active && !transformOpen(),
    run: () => openTransform(),
  },
  'transform.apply': {
    group: 'edit',
    label: 'transform.apply',
    icon: CheckIcon,
    shortcuts: [],
    enabled: transformOpen,
    run: () => doc().pendingEdit?.commit(),
  },
  'transform.cancel': {
    group: 'edit',
    label: 'transform.cancel',
    icon: CloseIcon,
    shortcuts: [],
    enabled: transformOpen,
    run: () => doc().pendingEdit?.cancel(),
  },
  'transform.scale': transformModeDef('scale', TransformIcon),
  'transform.skew': transformModeDef('skew', SkewIcon),
  'transform.perspective': transformModeDef('perspective', PerspectiveIcon),
  'transform.warp': transformModeDef('warp', WarpIcon),
  'transform.bend': transformModeDef('bend', BendIcon),
  'canvas.flipH': canvasTurnDef('flipH', 'canvas.flipH', FlipHIcon),
  'canvas.flipV': canvasTurnDef('flipV', 'canvas.flipV', FlipVIcon),
  'canvas.rotateCw': canvasTurnDef('cw', 'canvas.rotateCw', RotateCwIcon),
  'canvas.rotateCcw': canvasTurnDef('ccw', 'canvas.rotateCcw', RotateCcwIcon),
  'canvas.rotate180': canvasTurnDef('180', 'canvas.rotate180', Rotate180Icon),
  'canvas.crop': {
    group: 'edit',
    label: 'canvas.crop',
    icon: CropIcon,
    shortcuts: [],
    enabled: () => idle() && doc().selection.mask !== null,
    run: () => cropToSelection(doc()),
  },
  'canvas.trim': {
    group: 'edit',
    label: 'canvas.trim',
    icon: TrimIcon,
    shortcuts: [],
    enabled: idle,
    run: () => {
      if (trimCanvas(doc()) !== 'done') toastKey('canvas.nothingToTrim');
    },
  },
  'edit.copy': {
    group: 'edit',
    label: 'edit.copy',
    icon: CopyIcon,
    shortcuts: [k('c', { mod: true })],
    enabled: () => !doc().recorder.active,
    run: () => copySelection(doc()),
  },
  'edit.cut': {
    group: 'edit',
    label: 'edit.cut',
    icon: CutIcon,
    shortcuts: [k('x', { mod: true })],
    enabled: () => pixelLayerEditable() && doc().selection.mask !== null,
    run: () => {
      if (copySelection(doc())) clearSelection(doc(), 'cel', ed().secondary, 'Cut');
    },
  },
  'edit.copyMerged': {
    group: 'edit',
    label: 'edit.copyMerged',
    icon: CopyMergedIcon,
    shortcuts: [k('c', { mod: true, shift: true })],
    enabled: () => !doc().recorder.active,
    run: () => copyMerged(doc()),
  },
  'edit.paste': {
    group: 'edit',
    label: 'edit.paste',
    icon: PasteIcon,
    shortcuts: [k('v', { mod: true })],
    enabled: () => !doc().recorder.active,
    run: () => {
      const c = clipboardData();
      if (c) pasteAndTransform(c);
      else void pasteFromSystem();
    },
  },
  'edit.pasteNewLayer': {
    group: 'edit',
    label: 'edit.pasteNewLayer',
    icon: PasteLayerIcon,
    shortcuts: [],
    enabled: idle,
    run: () => {
      const c = clipboardData();
      if (!c) toastKey('clipboard.empty');
      else if (!pasteAsNewLayer(doc(), c)) layerOp(() => false)();
      else warnIfLargeMemory(doc());
    },
  },
  'edit.pasteSystem': {
    group: 'edit',
    label: 'edit.pasteSystem',
    icon: PasteSystemIcon,
    shortcuts: [k('v', { mod: true, shift: true })],
    enabled: () => !doc().recorder.active,
    run: () => void pasteFromSystem(),
  },
  'edit.clear': {
    group: 'edit',
    label: 'edit.clear',
    icon: ClearIcon,
    shortcuts: [c('Delete'), c('Backspace')],
    enabled: () => !doc().recorder.active && doc().selection.mask !== null,
    run: () => clearSelection(doc(), toolOptionsOf().editScope, ed().secondary),
  },
  'edit.flipH': {
    group: 'edit',
    label: 'edit.flipH',
    icon: FlipHIcon,
    shortcuts: [],
    enabled: () => !doc().recorder.active,
    run: () => flipSelection('h'),
  },
  'edit.flipV': {
    group: 'edit',
    label: 'edit.flipV',
    icon: FlipVIcon,
    shortcuts: [],
    enabled: () => !doc().recorder.active,
    run: () => flipSelection('v'),
  },
  'edit.nudgeLeft': nudgeDef('move.nudgeLeft', ArrowLeftIcon, 'ArrowLeft', -1, 0),
  'edit.nudgeRight': nudgeDef('move.nudgeRight', ArrowRightIcon, 'ArrowRight', 1, 0),
  'edit.nudgeUp': nudgeDef('move.nudgeUp', ArrowUpIcon, 'ArrowUp', 0, -1),
  'edit.nudgeDown': nudgeDef('move.nudgeDown', ArrowDownIcon, 'ArrowDown', 0, 1),
  'tool.pixelPerfect': {
    group: 'tools',
    label: 'action.togglePixelPerfect',
    icon: PixelPerfectIcon,
    shortcuts: [k('p', { shift: true })],
    run: () => setActiveToolOptions({ pixelPerfect: !toolOptionsOf().pixelPerfect }),
  },
  'tool.resetOptions': {
    group: 'tools',
    label: 'action.resetToolOptions',
    icon: ResetLayoutIcon,
    shortcuts: [],
    run: () => useSettings.getState().resetToolOptions(ed().tool),
  },
  'tool.shapeFill': {
    group: 'tools',
    label: 'action.toggleShapeFill',
    shortcuts: [k('f', { shift: true })],
    run: () => setActiveToolOptions({ shapeFilled: !toolOptionsOf().shapeFilled }),
  },
  'shape.commit': {
    group: 'tools',
    label: 'shape.commit',
    icon: CheckIcon,
    shortcuts: [],
    enabled: () => pending() !== null,
    run: () => pending()?.commit(),
  },
  'shape.cancel': {
    group: 'tools',
    label: 'shape.cancel',
    icon: CloseIcon,
    shortcuts: [],
    enabled: () => pending() !== null,
    run: () => pending()?.cancel(),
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
    wheel: [{ dir: 'up', alt: true }],
    repeat: true,
    run: () => stepActiveToolSize(1),
  },
  'brush.smaller': {
    group: 'tools',
    label: 'brush.smaller',
    icon: MinusIcon,
    shortcuts: [c('BracketLeft')],
    wheel: [{ dir: 'down', alt: true }],
    repeat: true,
    run: () => stepActiveToolSize(-1),
  },
  'brush.bigger5': {
    group: 'tools',
    label: 'action.brushBigger5',
    shortcuts: [c('BracketRight', { shift: true })],
    repeat: true,
    run: () => stepActiveToolSize(5),
  },
  'brush.smaller5': {
    group: 'tools',
    label: 'action.brushSmaller5',
    shortcuts: [c('BracketLeft', { shift: true })],
    repeat: true,
    run: () => stepActiveToolSize(-5),
  },
  'brush.square': {
    group: 'tools',
    label: 'brush.square',
    icon: SquareIcon,
    shortcuts: [],
    run: () => setActiveToolOptions({ brushShape: 'square' }),
  },
  'brush.circle': {
    group: 'tools',
    label: 'brush.circle',
    icon: CircleIcon,
    shortcuts: [],
    run: () => setActiveToolOptions({ brushShape: 'circle' }),
  },
  'brush.line': {
    group: 'tools',
    label: 'brush.line',
    icon: LineBrushIcon,
    shortcuts: [],
    run: () => setActiveToolOptions({ brushShape: 'line' }),
  },
  // Selection (Phase 6). Every selection change is one undo step.
  'select.all': {
    group: 'select',
    label: 'select.all',
    icon: SelectAllIcon,
    shortcuts: [k('a', { mod: true })],
    run: () => sel.selectAllOf(doc()),
  },
  'select.none': {
    group: 'select',
    label: 'select.none',
    icon: DeselectIcon,
    // Ctrl+D (bookmark in browsers) is not a reserved key: preventDefault keeps it for us.
    shortcuts: [k('d', { mod: true })],
    enabled: () => ed().session.selection.mask !== null,
    run: () => sel.deselect(doc()),
  },
  'select.rect': selectMethodDef('rect', 'select.method.rect', RectSelectIcon, []),
  'select.ellipse': selectMethodDef('ellipse', 'select.method.ellipse', SelectEllipseIcon, []),
  'select.lasso': selectMethodDef('lasso', 'select.method.lasso', LassoIcon, []),
  'select.polygon': selectMethodDef('polygon', 'select.method.polygon', PolygonSelectIcon, []),
  'select.wand': selectMethodDef('wand', 'select.method.wand', WandIcon, [k('w')]),
  'select.color': selectMethodDef('color', 'select.method.color', ColorSelectIcon, []),
  'select.replace': selectModeDef('replace', ModeReplaceIcon),
  'select.add': selectModeDef('add', ModeAddIcon),
  'select.subtract': selectModeDef('subtract', ModeSubtractIcon),
  'select.intersect': selectModeDef('intersect', ModeIntersectIcon),
  'select.reselect': {
    group: 'select',
    label: 'select.reselect',
    icon: ReselectIcon,
    shortcuts: [k('d', { mod: true, shift: true })],
    enabled: () => sel.canReselect(doc()),
    run: () => sel.reselect(doc()),
  },
  'select.invert': {
    group: 'select',
    label: 'select.invert',
    icon: InvertSelectionIcon,
    // Not Ctrl+Shift+I: browsers keep it for the developer tools.
    shortcuts: [k('i', { mod: true })],
    run: () => sel.invert(doc()),
  },
  'select.quickMask': {
    group: 'select',
    label: 'select.quickMask',
    icon: QuickMaskIcon,
    shortcuts: [k('q', { alt: true })],
    enabled: () => !doc().recorder.active,
    run: () => {
      sel.toggleQuickMask(doc());
      if (doc().quickMask) {
        const lang = useSettings.getState().uiLanguage;
        showToast(translate(lang, 'select.quickMaskHint'));
      }
    },
  },
  'select.modify': {
    group: 'select',
    label: 'select.modify',
    icon: ModifySelectionIcon,
    shortcuts: [],
    enabled: () => doc().selection.mask !== null,
    run: () => ui().openDialog('selectModify'),
  },
  'select.named': {
    group: 'select',
    label: 'select.named',
    icon: BookmarkIcon,
    shortcuts: [],
    run: () => ui().openDialog('selectNamed'),
  },
  'select.layerContent': {
    group: 'select',
    label: 'select.layerContent',
    icon: LayerContentIcon,
    shortcuts: [],
    run: () => sel.selectLayerContent(doc()),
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
  'color.mode': {
    group: 'color',
    label: 'color.mode',
    icon: PaletteIcon,
    shortcuts: [k('m', { shift: true })],
    enabled: idle,
    run: () => ui().openDialog('colorMode'),
  },
  'color.remap': {
    group: 'color',
    label: 'color.remap',
    shortcuts: [],
    enabled: () => idle() && ed().session.sprite.colorMode === 'rgba',
    run: () => ui().openDialog('remap'),
  },
  // Palette
  'palette.addColor': {
    group: 'palette',
    label: 'palette.addColor',
    icon: PlusIcon,
    shortcuts: [],
    enabled: () => idle() && pal.canAddColor(),
    run: pal.addCurrentColor,
  },
  'palette.removeColors': {
    group: 'palette',
    label: 'palette.removeColors',
    icon: TrashIcon,
    shortcuts: [],
    enabled: () => idle() && pal.hasSelection(),
    run: pal.removeSelectedColors,
  },
  'palette.duplicateColors': {
    group: 'palette',
    label: 'palette.duplicateColors',
    shortcuts: [],
    enabled: () => idle() && pal.hasSelection() && pal.canAddColor(),
    run: pal.duplicateSelectedColors,
  },
  'palette.editColor': {
    group: 'palette',
    label: 'palette.editColor',
    icon: EditIcon,
    shortcuts: [],
    enabled: () => idle() && pal.hasSelection(),
    run: () => ui().openDialog('paletteEditColor'),
  },
  'palette.selectNone': {
    group: 'palette',
    label: 'palette.selectNone',
    shortcuts: [],
    enabled: pal.hasSelection,
    run: clearSwatchSelection,
  },
  'palette.sortHue': {
    group: 'palette',
    label: 'palette.sortHue',
    shortcuts: [],
    enabled: idle,
    run: () => pal.sortActive('hue'),
  },
  'palette.sortSaturation': {
    group: 'palette',
    label: 'palette.sortSaturation',
    shortcuts: [],
    enabled: idle,
    run: () => pal.sortActive('saturation'),
  },
  'palette.sortLightness': {
    group: 'palette',
    label: 'palette.sortLightness',
    shortcuts: [],
    enabled: idle,
    run: () => pal.sortActive('lightness'),
  },
  'palette.ramp': {
    group: 'palette',
    label: 'palette.ramp',
    icon: RampIcon,
    shortcuts: [],
    enabled: () => idle() && pal.canAddColor(),
    run: () => ui().openDialog('paletteRamp'),
  },
  'palette.new': {
    group: 'palette',
    label: 'palette.new',
    shortcuts: [],
    enabled: idle,
    run: pal.newPalette,
  },
  'palette.duplicate': {
    group: 'palette',
    label: 'palette.duplicate',
    shortcuts: [],
    enabled: idle,
    run: pal.duplicateActivePalette,
  },
  'palette.rename': {
    group: 'palette',
    label: 'palette.rename',
    shortcuts: [],
    enabled: idle,
    run: () => ui().openDialog('paletteRename'),
  },
  'palette.delete': {
    group: 'palette',
    label: 'palette.delete',
    icon: TrashIcon,
    shortcuts: [],
    enabled: () => idle() && pal.canDeletePalette(),
    run: () => ui().openDialog('paletteDelete'),
  },
  'palette.prev': {
    group: 'palette',
    label: 'palette.prev',
    shortcuts: [c('BracketLeft', { alt: true })],
    enabled: () => idle() && ed().session.sprite.palettes.length > 1,
    run: () => pal.stepPalette(-1),
  },
  'palette.next': {
    group: 'palette',
    label: 'palette.next',
    shortcuts: [c('BracketRight', { alt: true })],
    enabled: () => idle() && ed().session.sprite.palettes.length > 1,
    run: () => pal.stepPalette(1),
  },
  'palette.lock': {
    group: 'palette',
    label: 'palette.lock',
    icon: LockIcon,
    shortcuts: [k('k', { shift: true })],
    run: pal.toggleLock,
  },
  'palette.library': {
    group: 'palette',
    label: 'palette.library',
    icon: LibraryIcon,
    shortcuts: [k('p', { alt: true })],
    enabled: idle,
    run: () => ui().openDialog('paletteLibrary'),
  },
  'palette.import': {
    group: 'palette',
    label: 'palette.import',
    icon: OpenIcon,
    shortcuts: [],
    enabled: idle,
    run: () => void pal.importPaletteFiles(),
  },
  'palette.paste': {
    group: 'palette',
    label: 'palette.paste',
    shortcuts: [],
    enabled: idle,
    run: () => ui().openDialog('palettePaste'),
  },
  'palette.export': {
    group: 'palette',
    label: 'palette.export',
    icon: ExportIcon,
    shortcuts: [],
    enabled: () => ed().session.palette.colors.length > 0,
    run: () => ui().openDialog('paletteExport'),
  },
  'palette.extract': {
    group: 'palette',
    label: 'palette.extract',
    icon: ImageIcon,
    shortcuts: [],
    enabled: idle,
    run: () => ui().openDialog('paletteExtract'),
  },
  'palette.compact': {
    group: 'palette',
    label: 'palette.compact',
    shortcuts: [],
    run: () => {
      const s = useSettings.getState();
      s.setSwatchSize(s.swatchSize === 'compact' ? 'normal' : 'compact');
    },
  },
  // Adjustments: on the selection (or the whole cel), live preview, one undo step.
  'adjust.replace': {
    group: 'adjust',
    label: 'adjust.replace',
    shortcuts: [k('r', { shift: true })],
    enabled: idle,
    run: () => ui().openDialog('adjust.replace'),
  },
  'adjust.invert': {
    group: 'adjust',
    label: 'adjust.invert',
    icon: AdjustIcon,
    shortcuts: [k('i', { shift: true })],
    enabled: idle,
    run: () =>
      adjustActiveCel(
        ed().session,
        'Invert colors',
        { kind: 'invert' },
        useSettings.getState().tools.shared.colorScope,
      ),
  },
  'adjust.hsl': {
    group: 'adjust',
    label: 'adjust.hsl',
    shortcuts: [k('h', { shift: true })],
    enabled: idle,
    run: () => ui().openDialog('adjust.hsl'),
  },
  'adjust.brightnessContrast': {
    group: 'adjust',
    label: 'adjust.brightnessContrast',
    shortcuts: [k('b', { shift: true })],
    enabled: idle,
    run: () => ui().openDialog('adjust.brightnessContrast'),
  },
  'adjust.curve': {
    group: 'adjust',
    label: 'adjust.curve',
    shortcuts: [k('c', { shift: true })],
    enabled: idle,
    run: () => ui().openDialog('adjust.curve'),
  },
  // Layers: every operation is one undo step (state/layerOps.ts).
  'layer.new': {
    group: 'layer',
    label: 'layer.new',
    icon: PlusIcon,
    shortcuts: [k('n', { shift: true })],
    enabled: idle,
    run: layerOp(() => lo.addLayer(doc())),
  },
  'layer.newGroup': {
    group: 'layer',
    label: 'layer.newGroup',
    icon: FolderIcon,
    shortcuts: [k('g', { shift: true })],
    enabled: idle,
    run: layerOp(() => lo.groupActiveLayer(doc())),
  },
  'layer.duplicate': {
    group: 'layer',
    label: 'layer.duplicate',
    icon: DuplicateIcon,
    shortcuts: [k('d', { shift: true })],
    enabled: idle,
    run: layerOp(() => lo.duplicateLayer(doc())),
  },
  'layer.delete': {
    group: 'layer',
    label: 'layer.delete',
    icon: TrashIcon,
    shortcuts: [],
    enabled: () => idle() && canDeleteLayer(doc()),
    run: layerOp(() => lo.deleteLayer(doc())),
  },
  'layer.properties': {
    group: 'layer',
    label: 'layer.properties',
    icon: EditIcon,
    shortcuts: [c('F2')],
    enabled: idle,
    run: () => ui().openDialog('layerProperties'),
  },
  'layer.moveUp': {
    group: 'layer',
    label: 'layer.moveUp',
    icon: ArrowUpIcon,
    shortcuts: [c('BracketRight', { mod: true })],
    enabled: idle,
    run: layerOp(() => lo.stepLayer(doc(), 1)),
  },
  'layer.moveDown': {
    group: 'layer',
    label: 'layer.moveDown',
    icon: ArrowDownIcon,
    shortcuts: [c('BracketLeft', { mod: true })],
    enabled: idle,
    run: layerOp(() => lo.stepLayer(doc(), -1)),
  },
  'layer.selectAbove': {
    group: 'layer',
    label: 'layer.selectAbove',
    shortcuts: [k('ArrowUp', { alt: true })],
    run: () => selectNeighbour(1),
  },
  'layer.selectBelow': {
    group: 'layer',
    label: 'layer.selectBelow',
    shortcuts: [k('ArrowDown', { alt: true })],
    run: () => selectNeighbour(-1),
  },
  'layer.toggleVisible': {
    group: 'layer',
    label: 'layer.toggleVisible',
    icon: EyeIcon,
    shortcuts: [k('v', { shift: true })],
    enabled: idle,
    run: layerOp(() =>
      lo.setLayerProps(doc(), doc().activeLayerId, { visible: !activeLayer().visible }),
    ),
  },
  'layer.toggleLock': {
    group: 'layer',
    label: 'layer.toggleLock',
    icon: LockIcon,
    shortcuts: [k('l', { alt: true })],
    enabled: idle,
    run: layerOp(() =>
      lo.setLayerProps(doc(), doc().activeLayerId, { locked: !activeLayer().locked }),
    ),
  },
  'layer.mergeDown': {
    group: 'layer',
    label: 'layer.mergeDown',
    icon: MergeDownIcon,
    shortcuts: [k('e', { mod: true })],
    enabled: () => idle() && mergeTarget(doc()) !== null,
    run: layerOp(() => lo.mergeDown(doc())),
  },
  'layer.flatten': {
    group: 'layer',
    label: 'layer.flatten',
    icon: LayersIcon,
    shortcuts: [k('f', { mod: true, shift: true })],
    enabled: idle,
    run: layerOp(() => lo.flattenLayers(doc())),
  },
  'layer.viaCopy': {
    group: 'layer',
    label: 'layer.viaCopy',
    shortcuts: [k('j', { mod: true })],
    enabled: () => idle() && hasCels(activeLayer()),
    run: layerOp(() => lo.layerViaCopy(doc())),
  },
  'layer.fromSelection': {
    group: 'layer',
    label: 'layer.fromSelection',
    shortcuts: [k('j', { mod: true, shift: true })],
    enabled: () =>
      pixelLayerEditable() && activeLayer().type !== 'background' && doc().selection.mask !== null,
    run: layerOp(() => lo.layerViaCopy(doc(), false, true)),
  },
  'layer.toBackground': {
    group: 'layer',
    label: 'layer.toBackground',
    shortcuts: [],
    enabled: () =>
      pixelLayerEditable() &&
      activeLayer().type === 'normal' &&
      activeLayer().parentId === null &&
      doc().sprite.layers[0]?.type !== 'background',
    run: layerOp(() => lo.convertToBackground(doc(), ed().secondary)),
  },
  'layer.toLayer': {
    group: 'layer',
    label: 'layer.toLayer',
    shortcuts: [],
    enabled: () => idle() && activeLayer().type === 'background',
    run: layerOp(() => lo.convertToLayer(doc())),
  },
  // View. "+" and "-" match the typed character, so the keys labelled + and - work on every
  // layout (on a Turkish Q keyboard the physical US "=" key types "-").
  'view.zoomIn': {
    group: 'view',
    label: 'view.zoomIn',
    icon: ZoomInIcon,
    shortcuts: [k('+', { shift: 'any' }), k('=', { shift: 'any' }), c('NumpadAdd')],
    wheel: [{ dir: 'up' }, { dir: 'up', mod: true }],
    repeat: true,
    enabled: hasViewport,
    run: () => viewport()?.zoomStep(1),
  },
  'view.zoomOut': {
    group: 'view',
    label: 'view.zoomOut',
    icon: ZoomOutIcon,
    shortcuts: [k('-'), c('NumpadSubtract')],
    wheel: [{ dir: 'down' }, { dir: 'down', mod: true }],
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
  'view.useNewLayout': {
    group: 'view',
    label: 'layout.useNew',
    icon: LayoutIcon,
    shortcuts: [],
    enabled: () => useSettings.getState().layoutOffer,
    run: () => useSettings.getState().resetLayouts(),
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
  // Timeline (Phase 5). Every frame/cel/tag operation is one undo step.
  'frame.first': {
    group: 'timeline',
    label: 'frame.first',
    icon: FirstFrameIcon,
    shortcuts: [c('Home')],
    run: () => tl.setActiveFrame(doc(), 0),
  },
  'frame.prev': {
    group: 'timeline',
    label: 'frame.prev',
    icon: PrevFrameIcon,
    // Physical keys (like [ ]): the same place on every layout.
    shortcuts: [c('Comma')],
    repeat: true,
    run: () => tl.stepFrame(doc(), -1),
  },
  'frame.next': {
    group: 'timeline',
    label: 'frame.next',
    icon: NextFrameIcon,
    shortcuts: [c('Period')],
    repeat: true,
    run: () => tl.stepFrame(doc(), 1),
  },
  'frame.last': {
    group: 'timeline',
    label: 'frame.last',
    icon: LastFrameIcon,
    shortcuts: [c('End')],
    run: () => tl.setActiveFrame(doc(), doc().sprite.frames.length - 1),
  },
  'frame.play': {
    group: 'timeline',
    label: 'frame.play',
    icon: PlayIcon,
    shortcuts: [k('p')],
    enabled: () => doc().sprite.frames.length > 1,
    run: () => usePlayback.getState().toggle(doc()),
  },
  'frame.loop': {
    group: 'timeline',
    label: 'frame.loop',
    icon: LoopIcon,
    shortcuts: [],
    run: () => usePlayback.getState().setLoop(!usePlayback.getState().loop),
  },
  'frame.speed': {
    group: 'timeline',
    label: 'frame.speed',
    icon: TimerIcon,
    shortcuts: [],
    run: () => {
      const s = usePlayback.getState();
      const i = SPEEDS.indexOf(s.speed as (typeof SPEEDS)[number]);
      s.setSpeed(SPEEDS[(i + 1) % SPEEDS.length]!);
    },
  },
  'frame.new': {
    group: 'timeline',
    label: 'frame.new',
    icon: NewFrameIcon,
    shortcuts: [k('n', { alt: true, shift: true })],
    enabled: idle,
    run: frameOp(() => tl.newFrame(doc())),
  },
  'frame.duplicate': {
    group: 'timeline',
    label: 'frame.duplicate',
    icon: DuplicateFrameIcon,
    shortcuts: [k('d', { alt: true, shift: true })],
    enabled: idle,
    run: frameOp(() => tl.duplicateFrames(doc())),
  },
  'frame.duplicateLinked': {
    group: 'timeline',
    label: 'frame.duplicateLinked',
    icon: LinkIcon,
    shortcuts: [],
    enabled: idle,
    run: frameOp(() => tl.duplicateFrames(doc(), true)),
  },
  'frame.delete': {
    group: 'timeline',
    label: 'frame.delete',
    icon: TrashIcon,
    shortcuts: [c('Delete', { alt: true })],
    enabled: () => idle() && doc().sprite.frames.length > 1,
    run: frameOp(() => tl.deleteSelectedFrames(doc())),
  },
  'frame.moveEarlier': {
    group: 'timeline',
    label: 'frame.moveEarlier',
    icon: MoveLeftIcon,
    shortcuts: [c('Comma', { alt: true })],
    enabled: () => idle() && tl.frameRange(doc()).from > 0,
    run: frameOp(() => tl.shiftFrame(doc(), -1)),
  },
  'frame.moveLater': {
    group: 'timeline',
    label: 'frame.moveLater',
    icon: MoveRightIcon,
    shortcuts: [c('Period', { alt: true })],
    enabled: () => idle() && tl.frameRange(doc()).to < doc().sprite.frames.length - 1,
    run: frameOp(() => tl.shiftFrame(doc(), 1)),
  },
  'frame.duration': {
    group: 'timeline',
    label: 'frame.duration',
    icon: TimerIcon,
    shortcuts: [],
    enabled: idle,
    run: () => ui().openDialog('frameDuration'),
  },
  'cel.link': {
    group: 'timeline',
    label: 'cel.link',
    icon: LinkIcon,
    shortcuts: [],
    enabled: () => idle() && tl.frameRange(doc()).to > tl.frameRange(doc()).from,
    run: frameOp(() => tl.linkCels(doc())),
  },
  'cel.unlink': {
    group: 'timeline',
    label: 'cel.unlink',
    icon: UnlinkIcon,
    shortcuts: [],
    enabled: idle,
    run: frameOp(() => tl.unlinkCels(doc())),
  },
  'cel.clear': {
    group: 'timeline',
    label: 'cel.clear',
    icon: TrashIcon,
    shortcuts: [],
    enabled: idle,
    run: frameOp(() => tl.clearCels(doc())),
  },
  'tag.new': {
    group: 'timeline',
    label: 'tag.new',
    icon: TagIcon,
    shortcuts: [k('t', { alt: true })],
    enabled: idle,
    run: () => {
      if (!idle()) return;
      if (tl.addTag(doc())) ui().openDialog('tag');
    },
  },
  'tag.properties': {
    group: 'timeline',
    label: 'tag.properties',
    icon: TagIcon,
    shortcuts: [],
    enabled: () => idle() && tl.activeTag(doc()) !== null,
    run: () => ui().openDialog('tag'),
  },
  'tag.delete': {
    group: 'timeline',
    label: 'tag.delete',
    icon: TrashIcon,
    shortcuts: [],
    enabled: () => idle() && tl.activeTag(doc()) !== null,
    run: () => {
      const t = tl.activeTag(doc());
      if (t) tl.deleteTag(doc(), t.id);
    },
  },
  'onion.toggle': {
    group: 'timeline',
    label: 'onion.toggle',
    icon: OnionIcon,
    shortcuts: [k('o', { alt: true })],
    run: () => tl.setOnion(doc(), { enabled: !doc().onion.enabled }),
  },
  'onion.settings': {
    group: 'timeline',
    label: 'onion.settings',
    icon: OnionIcon,
    shortcuts: [],
    run: () => ui().openDialog('onion'),
  },
  'dialog.close': {
    group: 'edit',
    label: 'action.closeDialog',
    shortcuts: [k('Escape', { shift: 'any' })],
    inDialog: true,
    enabled: () =>
      dialogStack.open || useLayoutUi.getState().overlay !== null || pending() !== null,
    run: () => {
      const top = dialogStack.top();
      if (top) top.close();
      else if (useLayoutUi.getState().overlay !== null) useLayoutUi.getState().setOverlay(null);
      else pending()?.cancel();
    },
  },
  'dialog.confirm': {
    group: 'edit',
    label: 'action.confirmDialog',
    shortcuts: [k('Enter')],
    inDialog: true,
    yieldToControl: 'any',
    enabled: () => dialogStack.open || pending() !== null,
    run: () => {
      const top = dialogStack.top();
      if (top) void top.confirm();
      else pending()?.commit();
    },
  },
};

/** All actions, in display order. */
/** Actions that keep quick mask on (painting, views, undo); any other leaves it first. */
const KEEPS_QUICK_MASK = new Set<ActionId>([
  'color.swap',
  'color.default',
  'edit.undo',
  'edit.redo',
  'select.quickMask',
  'dialog.close',
  'dialog.confirm',
]);
const keepsQuickMask = (id: ActionId, a: Omit<ActionDef, 'id'>) =>
  a.group === 'tools' || a.group === 'view' || KEEPS_QUICK_MASK.has(id);

export const ACTIONS: readonly ActionDef[] = (Object.keys(DEFS) as ActionId[]).map((id) => {
  const def = DEFS[id];
  if (keepsQuickMask(id, def)) return { id, ...def };
  const run = def.run;
  return {
    id,
    ...def,
    run: () => {
      doc().leaveQuickMask();
      run();
    },
  };
});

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
