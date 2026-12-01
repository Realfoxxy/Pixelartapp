import { useState } from 'react';
import { MAX_SPRITE_SIZE, parseDimension } from '../core/limits';
import { useEditor } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import { Dialog } from './Dialog';

const PRESETS = [16, 32, 64, 128, 256] as const;

export function NewSpriteDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const newDocument = useEditor((s) => s.newDocument);
  const hasChanges = useEditor((s) => s.session.history.canUndo);
  const [w, setW] = useState('32');
  const [h, setH] = useState('32');
  const width = parseDimension(w);
  const height = parseDimension(h);
  const valid = width !== null && height !== null;

  const create = () => {
    if (!valid) return;
    newDocument(width, height);
    onClose();
  };

  return (
    <Dialog title={t('newSprite.title')} onClose={onClose}>
      <div className="preset-grid">
        {PRESETS.map((n) => (
          <button
            key={n}
            type="button"
            className={`btn preset${width === n && height === n ? ' active' : ''}`}
            onClick={() => {
              setW(String(n));
              setH(String(n));
            }}
          >
            {n}×{n}
          </button>
        ))}
      </div>
      <form
        className="size-form"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <label className="field">
          <span>{t('newSprite.width')}</span>
          <input
            className="mono"
            inputMode="numeric"
            value={w}
            aria-invalid={width === null}
            onChange={(e) => setW(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t('newSprite.height')}</span>
          <input
            className="mono"
            inputMode="numeric"
            value={h}
            aria-invalid={height === null}
            onChange={(e) => setH(e.target.value)}
          />
        </label>
        {!valid && <p className="hint error">{t('newSprite.invalid', { max: MAX_SPRITE_SIZE })}</p>}
        {hasChanges && <p className="hint">{t('newSprite.replaces')}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn primary" disabled={!valid}>
            {t('common.create')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
