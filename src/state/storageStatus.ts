import { create } from 'zustand';
import { isPersisted, requestPersist } from '../storage/deviceStorage';
import type { ProjectStorage } from '../storage/projectStorage';
import {
  acquireTabLock,
  AUTOSAVE_LOCK,
  browserLocks,
  type LockManagerLike,
} from '../storage/tabLock';
import { Autosave } from './autosave';
import { useEditor } from './editorStore';

/** 'locked': the app is open in another browser tab, which owns autosave; this tab does not save. */
export type AutosaveState = 'starting' | 'on' | 'unavailable' | 'error' | 'locked';

interface StorageStatus {
  autosave: AutosaveState;
  persisted: boolean | null;
  lastSavedAt: number | null;
  restored: number;
  restoreFailed: number;
  /** Show the "open in another tab" message (until dismissed). */
  showLockedNotice: boolean;
}

export const useStorageStatus = create<StorageStatus>(() => ({
  autosave: 'starting',
  persisted: null,
  lastSavedAt: null,
  restored: 0,
  restoreFailed: 0,
  showLockedNotice: false,
}));

let instance: Autosave | null = null;
let started = false;

/** Writes pending changes now (used by tests and before risky operations). */
export const flushAutosave = (): Promise<void> => instance?.flush() ?? Promise.resolve();

/**
 * Restores the last session, then autosaves every 10 s and when the page is hidden. Call once.
 * Only one browser tab may write autosave (Web Locks): a second tab shows a notice and does not
 * restore or save; if the first tab closes, it takes over (restoring, then saving its own edits).
 */
export async function initAutosave(
  storage: ProjectStorage,
  locks: LockManagerLike | undefined = browserLocks(),
): Promise<void> {
  if (instance || started) return;
  started = true;
  const set = useStorageStatus.setState;
  set({ persisted: await isPersisted() });
  if (!(await storage.available())) {
    set({ autosave: 'unavailable' });
    return;
  }
  const lock = await acquireTabLock(locks, AUTOSAVE_LOCK, () => {
    set({ showLockedNotice: false });
    void startAutosave(storage);
  });
  if (lock === 'busy') {
    set({ autosave: 'locked', showLockedNotice: true });
    return;
  }
  if (lock === 'unsupported') console.warn('Web Locks unavailable: cannot detect other tabs');
  await startAutosave(storage);
}

async function startAutosave(storage: ProjectStorage): Promise<void> {
  if (instance) return;
  const set = useStorageStatus.setState;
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
