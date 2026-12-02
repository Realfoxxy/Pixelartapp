import { create } from 'zustand';
import { isPersisted, requestPersist } from '../storage/deviceStorage';
import type { ProjectStorage } from '../storage/projectStorage';
import { Autosave } from './autosave';
import { useEditor } from './editorStore';

export type AutosaveState = 'starting' | 'on' | 'unavailable' | 'error';

interface StorageStatus {
  autosave: AutosaveState;
  persisted: boolean | null;
  lastSavedAt: number | null;
  restored: number;
  restoreFailed: number;
}

export const useStorageStatus = create<StorageStatus>(() => ({
  autosave: 'starting',
  persisted: null,
  lastSavedAt: null,
  restored: 0,
  restoreFailed: 0,
}));

let instance: Autosave | null = null;

/** Writes pending changes now (used by tests and before risky operations). */
export const flushAutosave = (): Promise<void> => instance?.flush() ?? Promise.resolve();

/** Restores the last session, then autosaves every 10 s and when the page is hidden. Call once. */
export async function initAutosave(storage: ProjectStorage): Promise<void> {
  if (instance) return;
  const set = useStorageStatus.setState;
  set({ persisted: await isPersisted() });
  if (!(await storage.available())) {
    set({ autosave: 'unavailable' });
    return;
  }
  let askedPersist = false;
  const autosave = new Autosave(storage, useEditor.getState().docs, {
    onSaved: () => {
      set({ lastSavedAt: Date.now(), autosave: 'on' });
      if (!askedPersist && useStorageStatus.getState().persisted !== true) {
        askedPersist = true;
        void requestPersist().then((persisted) => set({ persisted }));
      }
    },
    onError: (e) => {
      console.error('autosave failed', e);
      set({ autosave: 'error' });
    },
  });
  instance = autosave;
  try {
    const { restored, failed } = await autosave.restore();
    set({ restored, restoreFailed: failed });
  } catch (e) {
    console.error('restore failed', e);
    set({ restoreFailed: 1 });
  }
  autosave.start();
  set({ autosave: 'on' });
}
