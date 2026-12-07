import { UndoHistory } from '../commands/history';
import { StrokeRecorder } from '../commands/strokeRecorder';
import type { Command } from '../commands/command';
import { CanvasSizeCommand, captureCanvas } from '../commands/canvasSizeCommand';
import { SetSelectionCommand } from '../commands/selectionCommand';
import { CompoundCommand } from '../commands/command';
import {
  applyLayers,
  captureLayers,
  LayerCommand,
  sameLayerState,
  type LayerState,
} from '../commands/layerCommand';
import { findLayer, hasCels, isLockedDeep, isShown } from '../core/layers';
import { resizeCanvas, type Anchor, type CanvasState } from '../core/canvasSize';
import type { PixelImage } from '../core/image';
import type { Rect } from '../core/rect';
import { noSelection, selectionFromMask, type Selection } from '../core/selection';
import { contentMask } from '../core/selectionOps';
import { toGray, type Rgba } from '../core/color';
import { conformGray, conformIndexed } from '../core/colorMode';
import { NearestColor, type Palette } from '../core/palette';
import { blankImage, indexedInfoFor } from '../core/layerPixels';
import { defaultOnionSkin, type OnionSkin } from '../core/playback';
import {
  activePaletteOf,
  celKey,
  createSprite,
  getCel,
  type Cel,
  type Layer,
  type Sprite,
} from '../core/sprite';
import type { Conform } from '../commands/strokeRecorder';
import type { Floating } from './floating';

/** Background layers are opaque: alpha 255 for every pixel in `rect`. */
function forceOpaque(image: PixelImage, rect: Rect): void {
  const { width, pixels } = image;
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let i = y * width + rect.x, end = i + rect.w; i < end; i++) {
      pixels[i] = (pixels[i]! | 0xff000000) >>> 0;
    }
  }
}

/** Random id (UUID v4 where available). */
export function newDocumentId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  return Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
}

/** Per-document view: integer zoom (1–64) and pan offset in device pixels. */
export interface ViewState {
  zoom: number;
  panX: number;
  panY: number;
  /** False until the view has been fitted to a real canvas size. */
  initialized: boolean;
}

/** A shape that waits for more input or Commit (Curve, Polygon); holds the stroke open. */
export interface PendingEdit {
  commit(): void;
  cancel(): void;
}

export type PixelsListener = (image: PixelImage, rect: Rect) => void;
export type ChangeListener = () => void;
export type StructureListener = () => void;
export type LayersListener = () => void;

/** Why the active layer cannot be drawn on (null = it can). */
export type DrawBlock = 'locked' | 'hidden' | 'group' | 'reference' | null;

/**
 * One open document: its sprite, its own undo history, view and (later) selection.
 * Nothing here is global; the app may hold many sessions at once.
 */
export class DocumentSession {
  /** Stable across reloads (autosave key). */
  readonly id: string;
  private readonly mainHistory = new UndoHistory();
  /**
   * Quick mask mode: brushes paint this sprite-sized image (shown as a red overlay) instead of
   * the active cel; its own undo history holds the strokes. Leaving quick mask turns it into
   * the selection (one undo step in the document history). Null = off. Not saved.
   */
  quickMask: { image: PixelImage; history: UndoHistory } | null = null;
  /** Floating pixels of a Move / Transform / Paste in progress (null = none). */
  floating: Floating | null = null;

  /** The undo history in use (the quick mask's own while it is on). */
  get history(): UndoHistory {
    return this.quickMask?.history ?? this.mainHistory;
  }
  readonly recorder = new StrokeRecorder();
  readonly view: ViewState = { zoom: 1, panX: 0, panY: 0, initialized: false };
  activeLayerId: string;
  activeFrame = 0;
  /** Frames selected in the timeline (range operations); null = only the active frame. */
  frameSelection: { from: number; to: number } | null = null;
  /** Onion skin settings of this document (saved in the project file; not undo steps). */
  onion: OnionSkin = defaultOnionSkin();
  /** Animation playback is running (views hide the onion skin; drawing pauses it). */
  playing = false;
  /** Active selection (stays when switching frames/layers). Change it only via setSelection(). */
  selection: Selection = noSelection();
  /** The selection before the last Deselect (Reselect brings it back); null = none. */
  lastSelection: Selection | null = null;
  /**
   * End point (sprite px) of the last committed Pencil/Eraser stroke in this document: the start
   * of a Shift+click line. Per document (multi-document rule); not saved.
   */
  lastStrokePoint: { x: number; y: number } | null = null;
  /** Uncommitted Curve / Polygon in this document. Set only via setPendingEdit(). */
  pendingEdit: PendingEdit | null = null;
  /**
   * Palette entry the user last picked (swatch tap). In Indexed mode a stroke in that exact
   * color uses this entry even when the palette holds the same color twice. -1 = none.
   */
  paletteHint = -1;
  private nearestCache: { colors: readonly Rgba[]; finder: NearestColor } | null = null;
  /** Bumped on every change React may need to show (undo state, view zoom, ...). */
  revision = 0;
  /** Bumped on every content change (edit, undo, redo, rename). */
  contentVersion = 0;
  /** Bumped on content and project-file status changes: autosave saves when it moves. */
  persistVersion = 0;
  /** Last save to a .pixelpad file (ms since epoch); null = never. */
  fileSavedAt: number | null = null;
  /** First change not yet saved to a .pixelpad file (ms since epoch); null = none. */
  dirtySince: number | null = null;

  private pixelListeners = new Set<PixelsListener>();
  private changeListeners = new Set<ChangeListener>();
  private structureListeners = new Set<StructureListener>();
  private layersListeners = new Set<LayersListener>();

  constructor(
    public name: string,
    readonly sprite: Sprite,
    id?: string,
  ) {
    this.id = id ?? newDocumentId();
    this.activeLayerId = sprite.layers[0]!.id;
  }

  static create(name: string, width: number, height: number): DocumentSession {
    return new DocumentSession(name, createSprite(width, height));
  }

  /** The palette tools and Indexed pixels use. */
  get palette(): Palette {
    return activePaletteOf(this.sprite);
  }

  /** Nearest-color finder for the active palette (rebuilt when the palette changes). */
  get nearest(): NearestColor {
    const colors = this.palette.colors;
    const c = this.nearestCache;
    if (c && c.colors === colors && c.finder.colors.length === colors.length) return c.finder;
    // Palette arrays are replaced on every edit, so identity tells when to rebuild.
    const finder = new NearestColor(colors.slice());
    this.nearestCache = { colors, finder };
    return finder;
  }

  /**
   * The color a tool really paints with: the nearest palette color with palette lock or in
   * Indexed mode, grey in Grayscale mode, else unchanged. Transparent (eraser) stays transparent.
   */
  constrainColor(c: Rgba): Rgba {
    const sp = this.sprite;
    if (c >>> 24 === 0) return 0;
    if (sp.colorMode === 'grayscale') return toGray(c);
    if ((sp.paletteLock || sp.colorMode === 'indexed') && this.palette.colors.length > 0)
      return this.nearest.color(c);
    return c >>> 0;
  }

  /**
   * Rule for painted pixels: the color mode (undefined in RGBA mode), and on a background layer
   * every painted pixel is made opaque.
   */
  get conform(): Conform | undefined {
    if (this.quickMask) return undefined;
    const base = this.modeConform;
    if (this.activeLayer.type !== 'background') return base;
    return (image, rect) => {
      forceOpaque(image, rect);
      base?.(image, rect);
    };
  }

  private get modeConform(): Conform | undefined {
    const mode = this.sprite.colorMode;
    if (mode === 'grayscale') return (image, rect) => void conformGray(image, rect);
    if (mode === 'indexed') {
      return (image, rect) =>
        void conformIndexed(image, rect, this.palette.colors, this.nearest, this.paletteHint);
    }
    return undefined;
  }

  get activeLayer(): Layer {
    return findLayer(this.sprite.layers, this.activeLayerId) ?? this.sprite.layers[0]!;
  }

  /** Why tools may not draw on the active layer now (locked, hidden, a group or reference). */
  get drawBlock(): DrawBlock {
    if (this.quickMask) return null; // brushes paint the mask
    return this.celBlock;
  }

  /** Why the active layer's pixels cannot be changed (ignores quick mask). */
  get celBlock(): DrawBlock {
    const layers = this.sprite.layers;
    const l = this.activeLayer;
    if (l.type === 'group') return 'group';
    if (l.type === 'reference') return 'reference';
    if (!hasCels(l)) return 'group';
    if (isLockedDeep(layers, l)) return 'locked';
    if (!isShown(layers, l)) return 'hidden';
    return null;
  }

  /** The active cel; throws if it is empty (tests). Tools use ensureActiveCel(). */
  get activeCel(): Cel {
    const cel = getCel(this.sprite, this.activeLayerId, this.activeFrame);
    if (!cel) throw new Error('active cel missing');
    return cel;
  }

  /** The active cel, or null if it is empty. */
  get activeCelOrNull(): Cel | null {
    return getCel(this.sprite, this.activeLayerId, this.activeFrame) ?? null;
  }

  /** Layer state before ensureActiveCel() created a cel that no undo step holds yet. */
  private createdCel: LayerState | null = null;

  /**
   * The active cel, created (transparent, sprite-sized) if it is empty. A created cel becomes
   * part of the next pushApplied() step (one undo step: cel + pixels), or is removed again by
   * discardCreatedCel() when the edit changed nothing.
   */
  ensureActiveCel(): Cel {
    const cel = this.activeCelOrNull;
    if (cel) return cel;
    const sp = this.sprite;
    const indexed = sp.colorMode === 'indexed';
    const before = captureLayers(this, indexed);
    // Indexed: empty pixels use the transparent palette entry (added if the palette has none).
    const ix = indexedInfoFor(sp);
    const created: Cel = {
      layerId: this.activeLayerId,
      frame: this.activeFrame,
      x: 0,
      y: 0,
      image: blankImage(sp.width, sp.height, ix ?? undefined),
    };
    sp.cels.set(celKey(created.layerId, created.frame), created);
    this.createdCel ??= before;
    // A layer change (views rebind the scene), not a structural one: that would cancel the
    // stroke that is just starting on this cel.
    for (const fn of this.layersListeners) fn();
    return created;
  }

  /** What brushes paint: the quick mask image while it is on, else the active cel. */
  drawTarget(): PixelImage {
    return this.quickMask?.image ?? this.ensureActiveCel().image;
  }

  /** Shows or drops floating pixels (views rebuild their scene). */
  setFloating(fl: Floating | null): void {
    this.floating = fl;
    this.emitFloating();
  }

  /** Floating previews changed: views rebuild the scene and re-upload the preview images. */
  emitFloating(): void {
    for (const fn of this.layersListeners) fn();
    if (this.floating) {
      for (const p of this.floating.pieces) {
        if (p.preview) {
          const { width: w, height: h } = p.preview;
          this.emitPixels(p.preview, { x: 0, y: 0, w, h });
        }
      }
    }
    this.emitChange();
  }

  /** The edit that needed ensureActiveCel() changed nothing: the empty cel stays empty. */
  discardCreatedCel(): void {
    const before = this.createdCel;
    if (!before) return;
    this.createdCel = null;
    applyLayers(this, before);
    for (const fn of this.layersListeners) fn();
  }

  onPixels(fn: PixelsListener): () => void {
    this.pixelListeners.add(fn);
    return () => this.pixelListeners.delete(fn);
  }

  onChange(fn: ChangeListener): () => void {
    this.changeListeners.add(fn);
    return () => this.changeListeners.delete(fn);
  }

  /** Called when the sprite size changes or cels are replaced (views rebuild textures). */
  onStructure(fn: StructureListener): () => void {
    this.structureListeners.add(fn);
    return () => this.structureListeners.delete(fn);
  }

  /** Called when layers change (order, properties, cels): views rebuild their layer list. */
  onLayers(fn: LayersListener): () => void {
    this.layersListeners.add(fn);
    return () => this.layersListeners.delete(fn);
  }

  /** Layer properties changed live (e.g. an opacity slider being dragged; no undo step yet). */
  emitLayers(): void {
    for (const fn of this.layersListeners) fn();
    this.emitChange();
  }

  /** Tell views that pixels inside `rect` of `image` changed. */
  emitPixels(image: PixelImage, rect: Rect): void {
    for (const fn of this.pixelListeners) fn(image, rect);
  }

  emitChange(): void {
    this.revision++;
    for (const fn of this.changeListeners) fn();
  }

  private emitCommand(cmd: Command | undefined): void {
    if (!cmd) return;
    if (cmd.structural) for (const fn of this.structureListeners) fn();
    if (cmd.layers) for (const fn of this.layersListeners) fn();
    if (cmd.dirty) this.emitPixels(cmd.dirty.image as PixelImage, cmd.dirty.rect);
    if (cmd.dirtyList)
      for (const d of cmd.dirtyList) this.emitPixels(d.image as PixelImage, d.rect);
    this.emitChange();
  }

  /** True if the document has changes not yet saved to a project file (autosave does not count). */
  get unsavedToFile(): boolean {
    return this.dirtySince !== null;
  }

  /** Records a content change (also marks the document as not saved to a file). */
  markChanged(now = Date.now()): void {
    this.contentVersion++;
    this.persistVersion++;
    this.dirtySince ??= now;
  }

  /**
   * Records a successful save to a project file of the content at `version` (contentVersion when
   * the snapshot was taken). Changes made while saving keep the document marked as unsaved.
   */
  markSavedToFile(version: number, at = Date.now()): void {
    this.fileSavedAt = at;
    if (this.contentVersion === version) this.dirtySince = null;
    this.persistVersion++;
    this.emitChange();
  }

  execute(cmd: Command): void {
    this.leaveQuickMask();
    this.history.execute(cmd);
    this.markChanged();
    this.emitCommand(cmd);
  }

  /** Records an already-applied command (pixels are already on screen). */
  pushApplied(cmd: Command): void {
    // Only quick mask strokes go into the quick mask's history.
    if (this.quickMask && cmd.dirty?.image !== this.quickMask.image) this.leaveQuickMask();
    const created = this.createdCel;
    if (created) {
      // The cel this edit created and its pixels are one undo step.
      this.createdCel = null;
      const cel = new LayerCommand(
        cmd.label,
        this,
        created,
        captureLayers(this, !!created.palettes),
      );
      cmd = new CompoundCommand(cmd.label, [cel, cmd]);
    }
    this.history.push(cmd);
    if (!this.quickMask) this.markChanged();
    this.emitChange();
  }

  /** Captures the layer state before a live edit (see commitLayers). */
  captureLayers(withPalettes = false): LayerState {
    return captureLayers(this, withPalettes);
  }

  /**
   * Records the layer changes made since `before` as one undo step (they are already applied).
   * Returns false if nothing changed.
   */
  commitLayers(label: string, before: LayerState): boolean {
    this.leaveQuickMask();
    const after = captureLayers(this, !!before.palettes);
    if (sameLayerState(before, after)) return false;
    this.history.push(new LayerCommand(label, this, before, after));
    this.markChanged();
    for (const fn of this.layersListeners) fn();
    this.emitChange();
    return true;
  }

  /**
   * Runs a layer operation as one undo step. `edit` mutates layers, their properties and the
   * cel map (never the pixels of an existing image: it puts new images in new cels). It may
   * return false to cancel (nothing changed). No-op while a stroke is active.
   */
  layerEdit(label: string, edit: () => boolean | void, withPalettes = false): boolean {
    if (this.recorder.active) return false;
    this.pendingEdit?.commit();
    const before = captureLayers(this, withPalettes);
    if (edit() === false) {
      // Undo any partial change the edit made before giving up.
      new LayerCommand(label, this, before, before).undo();
      return false;
    }
    return this.commitLayers(label, before);
  }

  /**
   * Leaves quick mask: every painted pixel becomes the selection (one undo step). Called before
   * any other document edit, so nothing else lands in the quick mask's own history.
   */
  leaveQuickMask(): void {
    const q = this.quickMask;
    if (!q || this.recorder.active) return;
    this.quickMask = null;
    const { width, height } = this.sprite;
    this.setSelection(selectionFromMask(contentMask(q.image.pixels), width, height), 'Quick mask');
    for (const fn of this.layersListeners) fn();
    this.emitChange();
  }

  setPendingEdit(p: PendingEdit | null): void {
    if (this.pendingEdit === p) return;
    this.pendingEdit = p;
    this.emitChange();
  }

  /** Replaces the selection as one undo step (no-op if nothing changes). */
  setSelection(next: Selection, label = 'Selection'): void {
    const prev = this.selection;
    if (prev.mask === null && next.mask === null) return;
    // Deselect remembers the selection for Reselect (view state, not saved).
    if (next.mask === null) this.lastSelection = prev;
    this.execute(new SetSelectionCommand(label, this, prev, next));
  }

  /** Canvas Size: all layers, frames and the selection; one undo step. */
  resizeCanvas(width: number, height: number, anchor: Anchor): void {
    if (this.recorder.active) return;
    if (width === this.sprite.width && height === this.sprite.height && anchor === 4) return;
    const before = captureCanvas(this);
    const after = resizeCanvas(this.sprite, this.selection, width, height, anchor);
    this.execute(new CanvasSizeCommand('Canvas size', this, before, after));
  }

  /**
   * A whole-canvas operation (flip, rotate, crop, trim) as one undo step: `make` builds the new
   * canvas state from the current one. False if nothing would change or a stroke is active.
   */
  applyCanvas(label: string, make: () => CanvasState | null): boolean {
    if (this.recorder.active) return false;
    this.pendingEdit?.commit();
    this.leaveQuickMask();
    const after = make();
    if (!after) return false;
    this.execute(new CanvasSizeCommand(label, this, captureCanvas(this), after));
    return true;
  }

  /** Undo while a shape is pending discards the shape (it was never an undo step). */
  undo(): void {
    if (this.pendingEdit) {
      this.pendingEdit.cancel();
      return;
    }
    if (this.recorder.active) return;
    const cmd = this.history.undo();
    if (cmd) this.markChanged();
    this.emitCommand(cmd);
  }

  redo(): void {
    if (this.recorder.active) return;
    const cmd = this.history.redo();
    if (cmd) this.markChanged();
    this.emitCommand(cmd);
  }
}
