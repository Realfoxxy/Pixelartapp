import { useMemo, useState } from 'react';
import type { Rgba } from '../../core/color';
import { fileNameWithExtension } from '../../core/fileName';
import { generateRamp, MAX_PALETTE_COLORS, type RampSpace } from '../../core/palette';
import { ioWorker } from '../../io/ioClient';
import {
  PALETTE_FORMATS,
  PALETTE_MIME,
  parseHexText,
  type PaletteFormat,
} from '../../io/paletteFormats';
import { renamePalette } from '../../state/colorOps';
import { useEditor } from '../../state/editorStore';
import { useT } from '../../state/settingsStore';
import { browserFileExchange as files } from '../../storage/fileExchange';
import { ColorPicker } from '../color/ColorPicker';
import { SwatchCanvas } from '../color/ColorCanvases';
import { Dialog } from '../Dialog';
import { applyPaletteColors, insertColors, setSwatchColor } from './paletteActions';
import { selectedSwatches } from './paletteUiStore';
import { Strip } from './Strip';

/** Lospec .hex text pasted by the user (parsed here: plain text, small, validated). */
export function PalettePasteDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [text, setText] = useState('');
  const [name, setName] = useState('Lospec');
  const parsed = useMemo(() => {
    if (text.length > 64 * 1024) return null;
    try {
      return parseHexText(text);
    } catch {
      return null;
    }
  }, [text]);
  const use = (mode: 'add' | 'replace') => {
    if (parsed && applyPaletteColors(mode, name, parsed.colors, { source: 'Lospec .hex' }))
      onClose();
  };
  return (
    <Dialog title={t('paste.title')} onClose={onClose}>
      <div className="dialog-stack">
        <p className="hint">{t('paste.hint')}</p>
        <textarea
          className="textarea mono"
          value={text}
          spellCheck={false}
          maxLength={64 * 1024}
          aria-label={t('paste.title')}
          onChange={(e) => setText(e.target.value)}
        />
        <label className="field">
          <span>{t('palette.name')}</span>
          <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        {parsed ? (
          <>
            <Strip colors={parsed.colors} tall />
            <p className="hint">
              {t('palette.info', { count: parsed.colors.length })}
              {parsed.truncated ? ` · ${t('palette.truncated')}` : ''}
            </p>
          </>
        ) : (
          text.trim() && <p className="hint error">{t('paste.invalid')}</p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn" disabled={!parsed} onClick={() => use('replace')}>
            {t('palette.replaceCurrent')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!parsed}
            onClick={() => use('add')}
          >
            {t('palette.addNew')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Saves the active palette as .gpl, .pal, .hex, .png or .ase (encoded in the IO worker). */
export function PaletteExportDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const pal = doc.palette;
  const [format, setFormat] = useState<PaletteFormat>('gpl');
  const [name, setName] = useState(pal.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const fileName = fileNameWithExtension(name, format, 'palette');
  const save = async () => {
    setBusy(true);
    setError(false);
    try {
      const bytes = await ioWorker.call('encodePalette', {
        format,
        name: pal.name,
        colors: pal.colors.slice(),
      });
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: PALETTE_MIME[format] });
      if (files.canSaveWithPicker()) {
        const ok = await files.saveWithPicker(blob, fileName, {
          description: `${format.toUpperCase()} palette`,
          mime: PALETTE_MIME[format],
          extension: format,
        });
        if (!ok) return;
      } else files.download(blob, fileName);
      onClose();
    } catch (e) {
      console.error(e);
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={t('export.paletteTitle')} onClose={onClose} onConfirm={() => void save()}>
      <div className="dialog-stack">
        <Strip colors={pal.colors} tall />
        <label className="field">
          <span>{t('export.format')}</span>
          <select value={format} onChange={(e) => setFormat(e.target.value as PaletteFormat)}>
            {PALETTE_FORMATS.map((f) => (
              <option key={f} value={f}>
                .{f}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('export.fileName')}</span>
          <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="hint mono">{fileName}</p>
        <p className="hint">{t('export.alphaNote')}</p>
        {error && <p className="hint error">{t('export.failed')}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
            {t('export.save')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Ramp between two colors (first/last selected swatch, else primary/secondary). */
export function RampDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const primary = useEditor((s) => s.primary);
  const secondary = useEditor((s) => s.secondary);
  const [ends] = useState<[Rgba, Rgba]>(() => {
    const sel = selectedSwatches(doc);
    const cols = doc.palette.colors;
    return sel.length >= 2 ? [cols[sel[0]!]!, cols[sel[sel.length - 1]!]!] : [primary, secondary];
  });
  const room = MAX_PALETTE_COLORS - doc.palette.colors.length;
  const [steps, setSteps] = useState(() => Math.min(8, Math.max(2, room)));
  const [space, setSpace] = useState<RampSpace>('oklab');
  const ramp = useMemo(() => generateRamp(ends[0], ends[1], steps, space), [ends, steps, space]);
  const add = () => {
    insertColors(ramp);
    onClose();
  };
  return (
    <Dialog title={t('ramp.title')} onClose={onClose} onConfirm={add}>
      <div className="dialog-stack">
        <div className="swatches">
          <span className="swatch" title={t('ramp.from')}>
            <SwatchCanvas color={ends[0]} />
          </span>
          <span className="swatch" title={t('ramp.to')}>
            <SwatchCanvas color={ends[1]} />
          </span>
        </div>
        <p className="hint">{t('ramp.endsHint')}</p>
        <label className="slider-field">
          <span>
            {t('ramp.steps')}: {steps}
          </span>
          <input
            type="range"
            min={2}
            max={Math.max(2, Math.min(32, room))}
            value={steps}
            onChange={(e) => setSteps(Number(e.target.value))}
          />
        </label>
        <label className="field">
          <span>{t('ramp.space')}</span>
          <select value={space} onChange={(e) => setSpace(e.target.value as RampSpace)}>
            <option value="rgb">{t('ramp.rgb')}</option>
            <option value="hsv">{t('ramp.hsv')}</option>
            <option value="oklab">{t('ramp.oklab')}</option>
          </select>
        </label>
        <Strip colors={ramp} tall />
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" disabled={room < 2} onClick={add}>
            {t('ramp.add')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function RenamePaletteDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const [name, setName] = useState(doc.palette.name);
  return (
    <Dialog title={t('palette.renameTitle')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          renamePalette(doc, doc.sprite.activePalette, name);
          onClose();
        }}
      >
        <label className="field">
          <span>{t('palette.name')}</span>
          <input value={name} maxLength={100} autoFocus onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            {t('common.ok')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Edits one palette entry; in Indexed mode every pixel using it changes on OK (one undo step). */
export function EditSwatchDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const [index] = useState(() => selectedSwatches(doc)[0] ?? -1);
  const [color, setColor] = useState<Rgba>(() => doc.palette.colors[index] ?? 0);
  if (index < 0) return null;
  const ok = () => {
    const old = doc.palette.colors[index];
    setSwatchColor(index, color);
    // Keep drawing with the edited color.
    const ed = useEditor.getState();
    if (ed.primary === old) ed.setPrimary(color);
    if (ed.secondary === old) ed.setSecondary(color);
    onClose();
  };
  return (
    <Dialog title={t('palette.editTitle', { index })} onClose={onClose} onConfirm={ok}>
      <div className="dialog-stack">
        <div className="swatches">
          <span className="swatch big">
            <SwatchCanvas color={doc.palette.colors[index] ?? 0} />
          </span>
          <span className="swatch big">
            <SwatchCanvas color={color} />
          </span>
        </div>
        <ColorPicker color={color} onChange={setColor} />
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={ok}>
            {t('common.ok')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
