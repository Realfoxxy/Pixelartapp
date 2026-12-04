import { useState } from 'react';
import { DITHER_METHODS, type DitherMethod } from '../../core/remap';
import { COLOR_MODES, type ColorMode } from '../../core/sprite';
import { convertColorMode, remapSprite } from '../../state/colorOps';
import { useEditor } from '../../state/editorStore';
import { useSettings, useT } from '../../state/settingsStore';
import { runRemap } from '../../workers/paintClient';
import { ScopeField } from './ScopeField';
import { Dialog } from '../Dialog';
import { Strip } from './Strip';

function DitherSelect({
  value,
  onChange,
}: {
  value: DitherMethod;
  onChange: (d: DitherMethod) => void;
}) {
  const t = useT();
  return (
    <label className="field">
      <span>{t('mode.dither')}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as DitherMethod)}>
        {DITHER_METHODS.map((d) => (
          <option key={d} value={d}>
            {t(`dither.${d}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** RGBA / Indexed / Grayscale conversion of the whole sprite (one undo step). */
export function ColorModeDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const current = doc.sprite.colorMode;
  const [mode, setMode] = useState<ColorMode>(current === 'indexed' ? 'rgba' : 'indexed');
  const [dither, setDither] = useState<DitherMethod>('none');
  const [busy, setBusy] = useState(false);
  const pal = doc.palette;
  const canConvert = mode !== current && !(mode === 'indexed' && pal.colors.length === 0);
  const run = async () => {
    if (!canConvert || busy) return;
    setBusy(true);
    try {
      await convertColorMode(doc, mode, dither, runRemap);
    } finally {
      setBusy(false);
      onClose();
    }
  };
  return (
    <Dialog
      title={t('mode.title')}
      onClose={busy ? () => undefined : onClose}
      onConfirm={() => void run()}
    >
      <div className="dialog-stack">
        <p className="hint">{t('mode.current', { mode: t(`mode.${current}`) })}</p>
        <div className="segmented" role="radiogroup" aria-label={t('mode.title')}>
          {COLOR_MODES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={`btn${mode === m ? ' active' : ''}`}
              onClick={() => setMode(m)}
            >
              {t(`mode.${m}`)}
            </button>
          ))}
        </div>
        {mode === 'indexed' && (
          <>
            <p className="hint">
              {t('mode.indexedHint', { name: pal.name, count: pal.colors.length })}
            </p>
            <Strip colors={pal.colors} />
            <DitherSelect value={dither} onChange={setDither} />
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!canConvert || busy}
            onClick={() => void run()}
          >
            {busy ? t('extract.working') : t('mode.convert')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Maps the sprite's colors to the active palette (selection only, if any); one undo step. */
export function RemapDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const [dither, setDither] = useState<DitherMethod>('none');
  const [busy, setBusy] = useState(false);
  const pal = doc.palette;
  const run = async () => {
    if (busy || pal.colors.length === 0) return;
    setBusy(true);
    try {
      await remapSprite(doc, dither, runRemap, useSettings.getState().tools.shared.colorScope);
    } finally {
      setBusy(false);
      onClose();
    }
  };
  return (
    <Dialog
      title={t('remap.title')}
      onClose={busy ? () => undefined : onClose}
      onConfirm={() => void run()}
    >
      <div className="dialog-stack">
        <p className="hint">{t('remap.hint', { name: pal.name })}</p>
        <Strip colors={pal.colors} />
        <DitherSelect value={dither} onChange={setDither} />
        <ScopeField />
        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || pal.colors.length === 0}
            onClick={() => void run()}
          >
            {busy ? t('extract.working') : t('remap.apply')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
