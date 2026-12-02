import { useEffect, useMemo, useState } from 'react';
import { useEditor } from '../state/editorStore';
import { projectFileName, snapshotForFile } from '../state/projectFile';
import { useT } from '../state/settingsStore';
import { browserFileExchange as files } from '../storage/fileExchange';
import { PROJECT_FILE_EXTENSION } from '../storage/projectFormat';
import { projectFileCodec } from '../storage/workerProjectStorage';
import { Dialog } from './Dialog';

const MIME = 'application/octet-stream';

/**
 * Save project file: the document is encoded in the storage worker as soon as the dialog opens
 * (with progress), then saved with the system "Save as" picker where it exists, else downloaded,
 * or shared (Android/iOS share sheet). Only a confirmed save clears the unsaved marker.
 */
export function SaveProjectDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const session = useEditor((s) => s.session);
  const fileName = projectFileName(session.name);
  const [progress, setProgress] = useState(0);
  const [encoded, setEncoded] = useState<{ blob: Blob; version: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const canShare = useMemo(() => files.canShareFiles(), []);
  const canPick = useMemo(() => files.canSaveWithPicker(), []);

  useEffect(() => {
    let cancelled = false;
    const version = session.contentVersion;
    projectFileCodec
      .encode(snapshotForFile(session), (f) => !cancelled && setProgress(f))
      .then((bytes) => {
        if (cancelled) return;
        const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME });
        setEncoded({ blob, version });
      })
      .catch((e: unknown) => {
        console.error(e);
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  const run = async (mode: 'save' | 'share') => {
    if (!encoded) return;
    setBusy(true);
    setError(false);
    try {
      let saved = true;
      if (mode === 'share') saved = await files.share(encoded.blob, fileName);
      else if (canPick)
        saved = await files.saveWithPicker(encoded.blob, fileName, {
          description: t('project.fileType'),
          mime: MIME,
          extension: PROJECT_FILE_EXTENSION,
        });
      else files.download(encoded.blob, fileName);
      if (!saved) return;
      session.markSavedToFile(encoded.version);
      onClose();
    } catch (e) {
      console.error(e);
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const ready = encoded !== null && !busy;
  return (
    <Dialog title={t('project.saveTitle')} onClose={onClose}>
      <p className="hint">{t('project.saveNote')}</p>
      <p className="field">
        <span>{t('project.fileName')}</span>
        <span className="mono" data-testid="project-file-name">
          {fileName}
        </span>
      </p>
      {!encoded && !error && (
        <div className="field" aria-live="polite">
          <progress className="progress" max={1} value={progress} />
          <span>{t('project.encoding', { pct: Math.floor(progress * 100) })}</span>
        </div>
      )}
      {error && <p className="hint error">{t('project.saveFailed')}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        {canShare && (
          <button type="button" className="btn" disabled={!ready} onClick={() => void run('share')}>
            {t('project.share')}
          </button>
        )}
        <button
          type="button"
          className="btn primary"
          disabled={!ready}
          onClick={() => void run('save')}
        >
          {canPick ? t('project.save') : t('project.download')}
        </button>
      </div>
    </Dialog>
  );
}
