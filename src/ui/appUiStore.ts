import { create } from 'zustand';
import { isSpriteBlank } from '../core/sprite';
import type { DocumentSession } from '../state/documentSession';
import { useEditor } from '../state/editorStore';

/** App-level dialogs opened by actions (toolbar, shortcuts, help). */
export type AppDialog =
  | 'settings'
  | 'new'
  | 'export'
  | 'saveProject'
  | 'canvasSize'
  | 'selectModify'
  | 'selectNamed'
  | 'resetLayout'
  | 'shortcuts'
  | 'paletteLibrary'
  | 'palettePaste'
  | 'paletteExport'
  | 'paletteRamp'
  | 'paletteExtract'
  | 'paletteRename'
  | 'paletteDelete'
  | 'paletteEditColor'
  | 'colorMode'
  | 'remap'
  | 'adjust.replace'
  | 'adjust.hsl'
  | 'adjust.brightnessContrast'
  | 'adjust.curve'
  | 'layerProperties'
  | 'frameDuration'
  | 'tag'
  | 'onion';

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
  /** A short message (plain text) shown in a dialog, e.g. after a palette import. */
  notice: { title: string; message: string } | null;
  showNotice: (title: string, message: string) => void;
  clearNotice: () => void;
  openDialog: (d: AppDialog) => void;
  closeDialog: () => void;
  /** Closes a tab; asks first if it holds work (non-blank or with undo steps). */
  requestClose: (doc: DocumentSession) => void;
  cancelClose: () => void;
  setFiles: (f: FilePicker | null) => void;
  /** Long work in a worker (e.g. a large transform): input is blocked until it ends. */
  busy: boolean;
  setBusy: (on: boolean) => void;
}

export const useAppUi = create<AppUiState>((set) => ({
  dialog: null,
  busy: false,
  setBusy: (busy) => set({ busy }),
  closing: null,
  files: null,
  notice: null,
  showNotice: (title, message) => set({ notice: { title, message } }),
  clearNotice: () => set({ notice: null }),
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
