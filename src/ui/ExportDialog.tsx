import { useMemo, useState } from 'react';
import { fileNameWithExtension } from '../core/fileName';
import { flattenFrame } from '../core/flatten';
import { MAX_EXPORT_SIDE, maxExportScale } from '../io/exportPng';
import { ioWorker } from '../io/ioClient';
import { useEditor } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import { browserFileExchange as files } from '../storage/fileExchange';
import { Dialog } from './Dialog';

const PRESETS = [1, 2, 4, 8, 10, 16, 32, 64];

/** Export the current frame as PNG, scaled 1x–64x by pixel replication in a worker. */
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const session = useEditor((s) => s.session);
  const { width, height } = session.sprite;
  const max = maxExportScale(width, height);
  const [scale, setScale] = useState(() => Math.min(max, 10));
  const [name, setName] = useState(session.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const canShare = useMemo(() => files.canShareFiles(), []);
  const fileName = fileNameWithExtension(name, 'png');

  const run = async (mode: 'save' | 'share') => {
    setBusy(true);
    setError(false);
    try {
      const image = flattenFrame(session.sprite, session.activeFrame);
      const png = await ioWorker.call('exportPng', { image, scale }, [image.pixels.buffer]);
      const blob = new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' });
      if (mode === 'share') {
        if (!(await files.share(blob, fileName))) return;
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
    <Dialog title={t('export.title')} onClose={onClose}>
      <p className="hint">{t('export.note')}</p>
      <div className="preset-grid">
        {PRESETS.filter((p) => p <= max).map((p) => (
          <button
            key={p}
            type="button"
            className={`btn preset${scale === p ? ' active' : ''}`}
            onClick={() => setScale(p)}
          >
            {p}x
          </button>
        ))}
      </div>
      <label className="field">
        <span>{t('export.scale')}</span>
        <input
          type="range"
          className="range"
          min={1}
          max={max}
          step={1}
          value={scale}
          onChange={(e) => setScale(Number(e.target.value))}
        />
        <span className="mono">{scale}x</span>
      </label>
      {max < 64 && <p className="hint">{t('export.maxScale', { max, limit: MAX_EXPORT_SIDE })}</p>}
      <p className="field">
        <span>{t('export.outputSize')}</span>
        <span className="mono" data-testid="export-size">
          {width * scale}×{height * scale}
        </span>
      </p>
      <label className="field">
        <span>{t('export.fileName')}</span>
        <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
      </label>
      <p className="hint mono">{fileName}</p>
      {error && <p className="hint error">{t('export.failed')}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        {canShare && (
          <button type="button" className="btn" disabled={busy} onClick={() => void run('share')}>
            {t('export.share')}
          </button>
        )}
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={() => void run('save')}
        >
          {busy ? t('export.busy') : t('export.save')}
        </button>
      </div>
    </Dialog>
  );
}
