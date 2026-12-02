import { useCallback, useState } from 'react';
import { sanitizeFileName, stripExtension } from '../core/fileName';
import { MAX_IMPORT_FILE_BYTES } from '../core/limits';
import { createSpriteFromImage } from '../core/sprite';
import { FileError } from '../io/errors';
import { ioWorker } from '../io/ioClient';
import { DocumentSession } from '../state/documentSession';
import { useEditor } from '../state/editorStore';
import { browserFileExchange as files } from '../storage/fileExchange';

export const OPEN_IMAGE_ACCEPT = [
  'image/png',
  'image/gif',
  'image/jpeg',
  'image/webp',
  '.png',
  '.gif',
  '.jpg',
  '.jpeg',
  '.webp',
] as const;

/** Picks image files and opens each as a new tab. Decoding happens in the IO worker. */
export function useOpenImage(): {
  open: () => Promise<void>;
  busy: boolean;
  error: unknown;
  clearError: () => void;
} {
  const openDocument = useEditor((s) => s.openDocument);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const open = useCallback(async () => {
    const picked = await files.pickFiles(OPEN_IMAGE_ACCEPT, true);
    if (picked.length === 0) return;
    setBusy(true);
    try {
      for (const file of picked) {
        if (file.size > MAX_IMPORT_FILE_BYTES) throw new FileError('too-large-file');
        const bytes = new Uint8Array(await file.arrayBuffer());
        const { image } = await ioWorker.call('decodeImage', { bytes }, [bytes.buffer]);
        const name = sanitizeFileName(stripExtension(file.name), 'Image');
        openDocument(new DocumentSession(name, createSpriteFromImage(image)));
      }
    } catch (e) {
      console.error(e);
      setError(e);
    } finally {
      setBusy(false);
    }
  }, [openDocument]);

  return { open, busy, error, clearError: () => setError(null) };
}
