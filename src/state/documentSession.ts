import { UndoHistory } from '../commands/history';
import { StrokeRecorder } from '../commands/strokeRecorder';
import type { Command } from '../commands/command';
import { SetSelectionCommand } from '../commands/selectionCommand';
import type { PixelImage } from '../core/image';
import type { Rect } from '../core/rect';
import { noSelection, type Selection } from '../core/selection';
import { createSprite, getCel, type Cel, type Sprite } from '../core/sprite';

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

export type PixelsListener = (image: PixelImage, rect: Rect) => void;
export type ChangeListener = () => void;

/**
 * One open document: its sprite, its own undo history, view and (later) selection.
 * Nothing here is global; the app may hold many sessions at once.
 */
export class DocumentSession {
  /** Stable across reloads (autosave key). */
  readonly id: string;
  readonly history = new UndoHistory();
  readonly recorder = new StrokeRecorder();
  readonly view: ViewState = { zoom: 1, panX: 0, panY: 0, initialized: false };
  activeLayerId: string;
  activeFrame = 0;
  /** Active selection (stays when switching frames/layers). Change it only via setSelection(). */
  selection: Selection = noSelection();
  /** Bumped on every change React may need to show (undo state, view zoom, ...). */
  revision = 0;
  /** Bumped on every content change (edit, undo, redo, rename): autosave saves when it moves. */
  contentVersion = 0;

  private pixelListeners = new Set<PixelsListener>();
  private changeListeners = new Set<ChangeListener>();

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

  get activeCel(): Cel {
    const cel = getCel(this.sprite, this.activeLayerId, this.activeFrame);
    if (!cel) throw new Error('active cel missing');
    return cel;
  }

  onPixels(fn: PixelsListener): () => void {
    this.pixelListeners.add(fn);
    return () => this.pixelListeners.delete(fn);
  }

  onChange(fn: ChangeListener): () => void {
    this.changeListeners.add(fn);
    return () => this.changeListeners.delete(fn);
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
    if (cmd.dirty) this.emitPixels(cmd.dirty.image as PixelImage, cmd.dirty.rect);
    this.emitChange();
  }

  execute(cmd: Command): void {
    this.history.execute(cmd);
    this.contentVersion++;
    this.emitCommand(cmd);
  }

  /** Records an already-applied command (pixels are already on screen). */
  pushApplied(cmd: Command): void {
    this.history.push(cmd);
    this.contentVersion++;
    this.emitChange();
  }

  /** Replaces the selection as one undo step (no-op if nothing changes). */
  setSelection(next: Selection, label = 'Selection'): void {
    const prev = this.selection;
    if (prev.mask === null && next.mask === null) return;
    this.execute(new SetSelectionCommand(label, this, prev, next));
  }

  undo(): void {
    if (this.recorder.active) return;
    const cmd = this.history.undo();
    if (cmd) this.contentVersion++;
    this.emitCommand(cmd);
  }

  redo(): void {
    if (this.recorder.active) return;
    const cmd = this.history.redo();
    if (cmd) this.contentVersion++;
    this.emitCommand(cmd);
  }
}
