import { useCallback, useState } from 'react';
import { sanitizeFileName, stripExtension } from '../core/fileName';
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_PROJECT_FILE_BYTES,
  MEMORY_WARNING_BYTES,
} from '../core/limits';
import { createSpriteFromImage } from '../core/sprite';
import { FileError } from '../io/errors';
import { ioWorker } from '../io/ioClient';
import { DocumentSession } from '../state/documentSession';
import { useEditor } from '../state/editorStore';
import { sessionFromProjectFile } from '../state/projectFile';
import { browserFileExchange as files } from '../storage/fileExchange';
import {
  isProjectFile,
  PROJECT_FILE_EXTENSION,
  PROJECT_HEADER_BYTES,
  readProjectHeader,
} from '../storage/projectFormat';
import { projectFileCodec } from '../storage/workerProjectStorage';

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

export const OPEN_PROJECT_ACCEPT = [`.${PROJECT_FILE_EXTENSION}`] as const;

export interface OpenError {
  error: unknown;
  kind: 'image' | 'project';
}

export interface MemoryQuestion {
  mb: number;
  answer: (open: boolean) => void;
}

/**
 * Opens images and .pixelpad project files (picked or dropped), each as a new tab. Files are
 * routed by their first bytes, not their name. Decoding happens in workers; a failure shows a
 * message and never touches the open tabs.
 */
export function useOpenFiles(): {
  /** Images and project files in one picker (Ctrl+O). */
  pickAny: () => Promise<void>;
  pickImages: () => Promise<void>;
  pickProject: () => Promise<void>;
  openFiles: (picked: File[]) => Promise<void>;
  busy: boolean;
  /** Decode progress (0–1) of a project being opened, else null. */
  progress: number | null;
  memoryQuestion: MemoryQuestion | null;
  error: OpenError | null;
  clearError: () => void;
} {
  const openDocument = useEditor((s) => s.openDocument);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [memoryQuestion, setMemoryQuestion] = useState<MemoryQuestion | null>(null);
  const [error, setError] = useState<OpenError | null>(null);

  const askMemory = (mb: number) =>
    new Promise<boolean>((resolve) =>
      setMemoryQuestion({
        mb,
        answer: (open) => {
          setMemoryQuestion(null);
          resolve(open);
        },
      }),
    );

  const openProject = useCallback(
    async (file: File, head: Uint8Array) => {
      if (file.size > MAX_PROJECT_FILE_BYTES) throw new FileError('too-large-file');
      // Header first: a newer or broken file is refused before anything is read or decoded.
      const { rawLength } = readProjectHeader(head);
      // rawLength bounds the decoded size (pixels of every cel + selection): the memory estimate.
      if (rawLength > MEMORY_WARNING_BYTES) {
        if (!(await askMemory(Math.ceil(rawLength / (1024 * 1024))))) return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      setProgress(0);
      try {
        const snapshot = await projectFileCodec.decode(bytes, setProgress);
        openDocument(sessionFromProjectFile(snapshot));
      } finally {
        setProgress(null);
      }
    },
    [openDocument],
  );

  const openImage = useCallback(
    async (file: File) => {
      if (file.size > MAX_IMPORT_FILE_BYTES) throw new FileError('too-large-file');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { image } = await ioWorker.call('decodeImage', { bytes }, [bytes.buffer]);
      const name = sanitizeFileName(stripExtension(file.name), 'Image');
      openDocument(new DocumentSession(name, createSpriteFromImage(image)));
    },
    [openDocument],
  );

  const openFiles = useCallback(
    async (picked: File[]) => {
      if (picked.length === 0) return;
      setBusy(true);
      let kind: OpenError['kind'] = 'image';
      try {
        for (const file of picked) {
          const head = new Uint8Array(await file.slice(0, PROJECT_HEADER_BYTES).arrayBuffer());
          const project =
            isProjectFile(head) || file.name.toLowerCase().endsWith(`.${PROJECT_FILE_EXTENSION}`);
          kind = project ? 'project' : 'image';
          if (project) await openProject(file, head);
          else await openImage(file);
        }
      } catch (e) {
        console.error(e);
        setError({ error: e, kind });
      } finally {
        setBusy(false);
      }
    },
    [openImage, openProject],
  );

  const pickAny = useCallback(
    async () =>
      openFiles(await files.pickFiles([...OPEN_IMAGE_ACCEPT, ...OPEN_PROJECT_ACCEPT], true)),
    [openFiles],
  );
  const pickImages = useCallback(
    async () => openFiles(await files.pickFiles(OPEN_IMAGE_ACCEPT, true)),
    [openFiles],
  );
  const pickProject = useCallback(
    async () => openFiles(await files.pickFiles(OPEN_PROJECT_ACCEPT, true)),
    [openFiles],
  );

  return {
    pickAny,
    pickImages,
    pickProject,
    openFiles,
    busy,
    progress,
    memoryQuestion,
    error,
    clearError: () => setError(null),
  };
}
