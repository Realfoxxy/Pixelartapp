import { UndoHistory } from '../commands/history';
import { flattenFrame } from '../core/flatten';
import { createImage } from '../core/image';
import { QUICK_MASK_COLOR } from '../tools/stroke';
import { selectAll, selectionFromMask, noSelection } from '../core/selection';
import {
  borderSelection,
  contentMask,
  contractSelection,
  expandSelection,
  combineSelection,
  invertSelection,
  type ModifyShape,
  type SelectMode,
} from '../core/selectionOps';
import { cleanSelectionName, getCel, MAX_NAMED_SELECTIONS, newId } from '../core/sprite';
import { NamedSelectionsCommand } from '../commands/namedSelectionsCommand';
import type { DocumentSession } from './documentSession';

/**
 * Selection commands of a document (each one undo step, via DocumentSession.setSelection).
 * Pure document logic; the action registry and the on-canvas bar call these.
 */

export function selectAllOf(d: DocumentSession): void {
  d.setSelection(selectAll(d.sprite.width, d.sprite.height), 'Select all');
}

export function deselect(d: DocumentSession): void {
  d.setSelection(noSelection(), 'Deselect');
}

/** Brings back the selection before the last Deselect (if it still fits the canvas). */
export function canReselect(d: DocumentSession): boolean {
  const l = d.lastSelection;
  return (
    !!l?.mask && l.mask.length === d.sprite.width * d.sprite.height && d.selection.mask === null
  );
}

export function reselect(d: DocumentSession): void {
  if (!canReselect(d)) return;
  const l = d.lastSelection!;
  d.setSelection({ mask: l.mask!.slice(), bounds: { ...l.bounds } }, 'Reselect');
}

export function invert(d: DocumentSession): void {
  d.setSelection(invertSelection(d.selection, d.sprite.width, d.sprite.height), 'Invert selection');
}

/**
 * Select layer content: the non-transparent pixels of the active cel (a group / reference layer:
 * the merged visible image of the frame).
 */
export function selectLayerContent(d: DocumentSession): void {
  const sp = d.sprite;
  const cel = getCel(sp, d.activeLayerId, d.activeFrame);
  const l = d.activeLayer;
  const pixels =
    l.type === 'normal' || l.type === 'background'
      ? (cel?.image.pixels ?? new Uint32Array(sp.width * sp.height))
      : flattenFrame(sp, d.activeFrame).pixels;
  d.setSelection(
    selectionFromMask(contentMask(pixels), sp.width, sp.height),
    'Select layer content',
  );
}

export type ModifyKind = 'expand' | 'contract' | 'border';

export function modifySelection(
  d: DocumentSession,
  kind: ModifyKind,
  n: number,
  shape: ModifyShape,
): void {
  const { width, height } = d.sprite;
  const fn =
    kind === 'expand' ? expandSelection : kind === 'contract' ? contractSelection : borderSelection;
  const next = fn(d.selection, width, height, n, shape);
  if (next === d.selection) return;
  const label =
    kind === 'expand'
      ? 'Expand selection'
      : kind === 'contract'
        ? 'Contract selection'
        : 'Border selection';
  d.setSelection(next, label);
}

/** Quick mask on: the selection becomes a red image that brushes paint (own undo history). */
export function enterQuickMask(d: DocumentSession): void {
  if (d.quickMask || d.recorder.active) return;
  d.pendingEdit?.commit();
  const { width, height } = d.sprite;
  const image = createImage(width, height);
  const m = d.selection.mask;
  if (m) for (let i = 0; i < m.length; i++) if (m[i]) image.pixels[i] = QUICK_MASK_COLOR;
  d.quickMask = { image, history: new UndoHistory() };
  d.emitLayers();
}

/** Quick mask off: every painted pixel becomes the selection (one undo step). */
export function exitQuickMask(d: DocumentSession): void {
  d.leaveQuickMask();
}

export function toggleQuickMask(d: DocumentSession): void {
  if (d.quickMask) exitQuickMask(d);
  else enterQuickMask(d);
}

/** Saves the current selection under `name` (one undo step). False if none / at the limit. */
export function saveNamedSelection(d: DocumentSession, name: string): boolean {
  const sp = d.sprite;
  const m = d.selection.mask;
  if (!m || sp.selections.length >= MAX_NAMED_SELECTIONS) return false;
  const entry = { id: newId('sel'), name: cleanSelectionName(name), mask: m.slice() };
  d.execute(
    new NamedSelectionsCommand('Save selection', sp, sp.selections, [...sp.selections, entry]),
  );
  return true;
}

/** Selects a saved selection again (with the current Select mode: replace / add / ...). */
export function loadNamedSelection(d: DocumentSession, id: string, mode: SelectMode = 'replace') {
  const n = d.sprite.selections.find((s) => s.id === id);
  if (!n || n.mask.length !== d.sprite.width * d.sprite.height) return;
  const { width, height } = d.sprite;
  d.setSelection(combineSelection(d.selection, n.mask.slice(), width, height, mode), n.name);
}

export function renameNamedSelection(d: DocumentSession, id: string, name: string): void {
  const sp = d.sprite;
  const i = sp.selections.findIndex((s) => s.id === id);
  if (i < 0) return;
  const clean = cleanSelectionName(name, sp.selections[i]!.name);
  if (clean === sp.selections[i]!.name) return;
  const after = sp.selections.slice();
  after[i] = { ...after[i]!, name: clean };
  d.execute(new NamedSelectionsCommand('Rename selection', sp, sp.selections, after));
}

export function deleteNamedSelection(d: DocumentSession, id: string): void {
  const sp = d.sprite;
  if (!sp.selections.some((s) => s.id === id)) return;
  const after = sp.selections.filter((s) => s.id !== id);
  d.execute(new NamedSelectionsCommand('Delete saved selection', sp, sp.selections, after));
}
