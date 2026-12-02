import { create } from 'zustand';
import { isSpriteBlank } from '../core/sprite';
import type { DocumentSession } from '../state/documentSession';
import { useEditor } from '../state/editorStore';

/** App-level dialogs opened by actions (toolbar, shortcuts, help). */
export type AppDialog =
  'settings' | 'new' | 'export' | 'saveProject' | 'canvasSize' | 'resetLayout' | 'shortcuts';

export interface FilePicker {
  /** Images and project files. */
  pickAny(): void;
  pickImages(): void;
  pickProject(): void;
}

interface AppUiState {
  dialog: AppDialog | null;
  /** Tab waiting for "Close sprite?" confirmation. */
  closing: DocumentSession | null;
  /** Set by the mounted App (file pickers need its hook state). */
  files: FilePicker | null;
  openDialog: (d: AppDialog) => void;
  closeDialog: () => void;
  /** Closes a tab; asks first if it holds work (non-blank or with undo steps). */
  requestClose: (doc: DocumentSession) => void;
  cancelClose: () => void;
  setFiles: (f: FilePicker | null) => void;
}

export const useAppUi = create<AppUiState>((set) => ({
  dialog: null,
  closing: null,
  files: null,
  openDialog: (dialog) => set({ dialog }),
  closeDialog: () => set({ dialog: null }),
  requestClose: (doc) => {
    if (isSpriteBlank(doc.sprite) && !doc.history.canUndo)
      useEditor.getState().closeDocument(doc.id);
    else set({ closing: doc });
  },
  cancelClose: () => set({ closing: null }),
  setFiles: (files) => set({ files }),
}));
