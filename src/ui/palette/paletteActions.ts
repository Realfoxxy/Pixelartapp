import type { Rgba } from '../../core/color';
import {
  createPalette,
  insertEntries,
  MAX_PALETTE_COLORS,
  moveEntries,
  removeEntries,
  sortEntries,
  type PaletteMeta,
  type SortKey,
} from '../../core/palette';
import { stripExtension } from '../../core/fileName';
import { translate, type StringKey } from '../../i18n';
import { FileError, isFileError } from '../../io/errors';
import { ioWorker } from '../../io/ioClient';
import { MAX_PALETTE_FILE_BYTES } from '../../io/paletteFormats';
import {
  addPalette,
  duplicatePalette,
  editActivePalette,
  removePalette,
  setActiveColors,
  setPaletteLock,
  switchPalette,
} from '../../state/colorOps';
import type { DocumentSession } from '../../state/documentSession';
import { useEditor } from '../../state/editorStore';
import { useSettings } from '../../state/settingsStore';
import { browserFileExchange } from '../../storage/fileExchange';
import { useAppUi } from '../appUiStore';
import { fileErrorMessage } from '../fileErrorMessage';
import { paletteOwner, selectedSwatches, usePaletteUi } from './paletteUiStore';

/** UI-level palette operations used by the action registry and the palette panel. */

const doc = (): DocumentSession => useEditor.getState().session;
const tr = (key: StringKey, params?: Record<string, string | number>) =>
  translate(useSettings.getState().uiLanguage, key, params);

const select = (d: DocumentSession, indices: number[]) =>
  usePaletteUi.getState().setSelected(paletteOwner(d), indices, indices[0] ?? -1);

/** Tap on a swatch: its color goes to the active color slot (or `slot`). */
export function pickSwatch(index: number, slot?: 'primary' | 'secondary'): void {
  const d = doc();
  const c = d.palette.colors[index];
  if (c === undefined) return;
  d.paletteHint = index;
  const ed = useEditor.getState();
  const s = slot ?? ed.colorSlot;
  if (s === 'primary') ed.setPrimary(c);
  else ed.setSecondary(c);
}

export const hasSelection = (): boolean => selectedSwatches(doc()).length > 0;
export const canAddColor = (): boolean => doc().palette.colors.length < MAX_PALETTE_COLORS;

/** Adds the active slot's color after the last selected swatch (or at the end). */
export function addCurrentColor(): void {
  const d = doc();
  const ed = useEditor.getState();
  const color = ed.colorSlot === 'primary' ? ed.primary : ed.secondary;
  const sel = selectedSwatches(d);
  const at = sel.length ? sel[sel.length - 1]! + 1 : d.palette.colors.length;
  editActivePalette(d, 'Add color', insertEntries(d.palette.colors, at, [color]));
  select(d, [at]);
}

export function removeSelectedColors(): void {
  const d = doc();
  const sel = selectedSwatches(d);
  if (!sel.length) return;
  editActivePalette(d, 'Remove colors', removeEntries(d.palette.colors, sel));
  select(d, []);
}

export function duplicateSelectedColors(): void {
  const d = doc();
  const sel = selectedSwatches(d);
  if (!sel.length) return;
  const at = sel[sel.length - 1]! + 1;
  const added = sel.map((i) => d.palette.colors[i]!);
  editActivePalette(d, 'Duplicate colors', insertEntries(d.palette.colors, at, added));
  select(
    d,
    added.map((_, k) => at + k).filter((i) => i < MAX_PALETTE_COLORS),
  );
}

/** Moves the selected swatches so they start at `target` (an index in the current list). */
export function moveSelectedColors(target: number): void {
  const d = doc();
  const sel = selectedSwatches(d);
  if (!sel.length) return;
  const edit = moveEntries(d.palette.colors, sel, target);
  if (edit.origin.every((o, i) => o === i)) return;
  editActivePalette(d, 'Move colors', edit);
  select(
    d,
    edit.origin.flatMap((o, i) => (sel.includes(o) ? [i] : [])),
  );
}

export function sortActive(key: SortKey): void {
  const d = doc();
  const sel = selectedSwatches(d);
  const edit = sortEntries(d.palette.colors, key, sel);
  if (edit.origin.every((o, i) => o === i)) return;
  editActivePalette(d, 'Sort palette', edit);
  if (sel.length >= 2) select(d, sel);
}

/** Inserts colors after the selection (or at the end), e.g. a generated ramp. */
export function insertColors(colors: readonly Rgba[]): void {
  const d = doc();
  const sel = selectedSwatches(d);
  const at = sel.length ? sel[sel.length - 1]! + 1 : d.palette.colors.length;
  const edit = insertEntries(d.palette.colors, at, colors);
  editActivePalette(d, 'Add ramp', edit);
  select(
    d,
    edit.origin.flatMap((o, i) => (o < 0 ? [i] : [])),
  );
}

export function setSwatchColor(index: number, color: Rgba): void {
  const d = doc();
  if (index < 0 || index >= d.palette.colors.length || d.palette.colors[index] === color) return;
  const colors = d.palette.colors.slice();
  colors[index] = color >>> 0;
  setActiveColors(d, 'Edit palette color', colors);
}

export function newPalette(): void {
  const d = doc();
  const name = tr('palette.newName', { n: d.sprite.palettes.length + 1 });
  if (!addPalette(d, createPalette(name, []))) notice('palette.importFailed', tr('palette.full'));
}

export function duplicateActivePalette(): void {
  const d = doc();
  if (d.sprite.palettes.length >= 64) {
    notice('palette.importFailed', tr('palette.full'));
    return;
  }
  duplicatePalette(d, d.sprite.activePalette, tr('palette.copyName', { name: d.palette.name }));
}

export const deleteActivePalette = (): void => removePalette(doc(), doc().sprite.activePalette);
export const canDeletePalette = (): boolean => doc().sprite.palettes.length > 1;

export function stepPalette(delta: 1 | -1): void {
  const d = doc();
  const n = d.sprite.palettes.length;
  if (n > 1) switchPalette(d, (d.sprite.activePalette + delta + n) % n);
}

export const toggleLock = (): void => setPaletteLock(doc(), !doc().sprite.paletteLock);

/**
 * Adds (or replaces the active palette with) colors from a file, the library, a paste or an
 * extraction. Returns false if the project already has 64 palettes.
 */
export function applyPaletteColors(
  mode: 'add' | 'replace',
  name: string,
  colors: readonly Rgba[],
  meta: PaletteMeta = {},
): boolean {
  const d = doc();
  if (mode === 'replace') {
    setActiveColors(d, 'Replace palette', colors);
    return true;
  }
  if (!addPalette(d, createPalette(name, colors, meta))) {
    notice('palette.importFailed', tr('palette.full'));
    return false;
  }
  return true;
}

function notice(title: StringKey, message: string): void {
  useAppUi.getState().showNotice(tr(title), message);
}

export const PALETTE_ACCEPT = ['.gpl', '.pal', '.hex', '.png', '.ase', '.txt', 'image/png'];

/** Message for a palette file that could not be read. */
export function paletteErrorMessage(e: unknown): string {
  const t = (k: StringKey, p?: Record<string, string | number>) => tr(k, p);
  if (isFileError(e) && (e.code === 'corrupt' || e.code === 'unsupported-format')) {
    return t(`paletteError.${e.code}`);
  }
  if (isFileError(e) && e.code === 'too-large-file') {
    return t('fileError.too-large-file', { mb: MAX_PALETTE_FILE_BYTES / (1024 * 1024) });
  }
  return fileErrorMessage(t, e, 'image');
}

/** Picks palette files and adds each as a new palette (parsed in the IO worker). */
export async function importPaletteFiles(): Promise<void> {
  const files = await browserFileExchange.pickFiles(PALETTE_ACCEPT, true);
  for (const file of files) {
    try {
      if (file.size > MAX_PALETTE_FILE_BYTES) throw new FileError('too-large-file');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const p = await ioWorker.call('parsePalette', { bytes }, [bytes.buffer]);
      const name = p.name || stripExtension(file.name);
      if (!applyPaletteColors('add', name, p.colors, { source: file.name })) return;
      if (p.truncated) notice('palette.importedTitle', tr('palette.truncated'));
    } catch (e) {
      console.error(e);
      notice('palette.importFailed', paletteErrorMessage(e));
      return;
    }
  }
}
