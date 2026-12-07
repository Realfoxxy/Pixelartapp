import { useEffect } from 'react';
import { MEMORY_WARNING_BYTES } from '../core/limits';
import { CanvasView } from './CanvasView';
import { CanvasSizeDialog } from './CanvasSizeDialog';
import { ModifySelectionDialog, NamedSelectionsDialog } from './SelectionDialogs';
import { BusyOverlay } from './BusyOverlay';
import { ConfirmDialog } from './ConfirmDialog';
import { ExportDialog } from './ExportDialog';
import { FileReminderBanner } from './FileReminderBanner';
import { fileErrorMessage } from './fileErrorMessage';
import { MessageDialog } from './MessageDialog';
import { NewSpriteDialog } from './NewSpriteDialog';
import { ProgressDialog } from './ProgressDialog';
import { SaveProjectDialog } from './SaveProjectDialog';
import { SettingsDialog } from './SettingsDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { useAppUi } from './appUiStore';
import { TabBar } from './TabBar';
import { DockLayout } from './layout/DockLayout';
import { useLayoutUi } from './layout/layoutStore';
import { TopBar } from './TopBar';
import { useOpenFiles } from './useOpenFiles';
import { AdjustDialog } from './palette/AdjustDialogs';
import { ColorModeDialog, RemapDialog } from './palette/ColorModeDialogs';
import { ExtractDialog } from './palette/ExtractDialog';
import {
  EditSwatchDialog,
  PaletteExportDialog,
  PalettePasteDialog,
  RampDialog,
  RenamePaletteDialog,
} from './palette/PaletteDialogs';
import { PaletteLibraryDialog } from './palette/PaletteLibraryDialog';
import { deleteActivePalette } from './palette/paletteActions';
import { useEditor } from '../state/editorStore';
import { useShortcuts } from './useShortcuts';
import { Toast } from './Toast';
import { TouchTooltip } from './TouchTooltip';
import { LayerPropertiesDialog } from './layers/LayerPropertiesDialog';
import { FrameDurationDialog, OnionDialog, TagDialog } from './layers/TimelineDialogs';
import { useSettings, useT } from '../state/settingsStore';
import { useStorageStatus } from '../state/storageStatus';

export function App() {
  const dialog = useAppUi((s) => s.dialog);
  const busy = useAppUi((s) => s.busy);
  const closeDialog = useAppUi((s) => s.closeDialog);
  const openDialog = useAppUi((s) => s.openDialog);
  const t = useT();
  const opener = useOpenFiles();
  const { openFiles, pickAny, pickImages, pickProject } = opener;
  const restoreFailed = useStorageStatus((s) => s.restoreFailed);
  const lockedNotice = useStorageStatus((s) => s.showLockedNotice);
  const notice = useAppUi((s) => s.notice);
  const clearNotice = useAppUi((s) => s.clearNotice);
  const paletteName = useEditor((s) => s.session.palette.name);
  // Landscape: the tabs sit in the top bar (TopBar); portrait: their own row.
  const landscape = useLayoutUi((s) => s.orientation === 'landscape');
  useEffect(() => {
    useAppUi.getState().setFiles({
      pickAny: () => void pickAny(),
      pickImages: () => void pickImages(),
      pickProject: () => void pickProject(),
    });
    return () => useAppUi.getState().setFiles(null);
  }, [pickAny, pickImages, pickProject]);
  useShortcuts();
  useFileDrop(openFiles);
  return (
    <div className="app">
      <TopBar />
      {!landscape && <TabBar />}
      <FileReminderBanner onSave={() => openDialog('saveProject')} />
      <DockLayout>
        <CanvasView />
      </DockLayout>
      <Toast />
      <TouchTooltip />
      {dialog === 'resetLayout' && (
        <ConfirmDialog
          title={t('layout.reset')}
          message={t('layout.resetConfirm')}
          confirmLabel={t('layout.resetAction')}
          onConfirm={() => useSettings.getState().resetLayouts()}
          onClose={closeDialog}
        />
      )}
      {dialog === 'new' && <NewSpriteDialog onClose={closeDialog} />}
      {dialog === 'canvasSize' && <CanvasSizeDialog onClose={closeDialog} />}
      {busy && <BusyOverlay />}
      {dialog === 'selectModify' && <ModifySelectionDialog onClose={closeDialog} />}
      {dialog === 'selectNamed' && <NamedSelectionsDialog onClose={closeDialog} />}
      {dialog === 'export' && <ExportDialog onClose={closeDialog} />}
      {dialog === 'saveProject' && <SaveProjectDialog onClose={closeDialog} />}
      {opener.progress !== null && (
        <ProgressDialog
          label={t('project.opening', { pct: Math.floor(opener.progress * 100) })}
          value={opener.progress}
        />
      )}
      {opener.memoryQuestion && (
        <ConfirmDialog
          title={t('project.memoryTitle')}
          message={t('project.memoryBody', {
            mb: opener.memoryQuestion.mb,
            limit: MEMORY_WARNING_BYTES / (1024 * 1024),
          })}
          confirmLabel={t('project.open')}
          onConfirm={() => opener.memoryQuestion?.answer(true)}
          onClose={() => opener.memoryQuestion?.answer(false)}
        />
      )}
      {opener.error !== null && (
        <MessageDialog
          title={
            opener.error.kind === 'project' ? t('project.openFailedTitle') : t('open.failedTitle')
          }
          message={fileErrorMessage(t, opener.error.error, opener.error.kind)}
          onClose={opener.clearError}
        />
      )}
      {lockedNotice && (
        <MessageDialog
          title={t('autosave.lockedTitle')}
          message={t('autosave.lockedBody')}
          onClose={() => useStorageStatus.setState({ showLockedNotice: false })}
        />
      )}
      {restoreFailed > 0 && (
        <MessageDialog
          title={t('restore.failedTitle')}
          message={t('restore.failedBody', { count: restoreFailed })}
          onClose={() => useStorageStatus.setState({ restoreFailed: 0 })}
        />
      )}
      {dialog === 'paletteLibrary' && <PaletteLibraryDialog onClose={closeDialog} />}
      {dialog === 'palettePaste' && <PalettePasteDialog onClose={closeDialog} />}
      {dialog === 'paletteExport' && <PaletteExportDialog onClose={closeDialog} />}
      {dialog === 'paletteRamp' && <RampDialog onClose={closeDialog} />}
      {dialog === 'paletteExtract' && <ExtractDialog onClose={closeDialog} />}
      {dialog === 'paletteRename' && <RenamePaletteDialog onClose={closeDialog} />}
      {dialog === 'paletteEditColor' && <EditSwatchDialog onClose={closeDialog} />}
      {dialog === 'paletteDelete' && (
        <ConfirmDialog
          title={t('palette.delete')}
          message={t('palette.deleteConfirm', { name: paletteName })}
          confirmLabel={t('palette.delete')}
          danger
          onConfirm={deleteActivePalette}
          onClose={closeDialog}
        />
      )}
      {dialog === 'colorMode' && <ColorModeDialog onClose={closeDialog} />}
      {dialog === 'remap' && <RemapDialog onClose={closeDialog} />}
      {dialog === 'layerProperties' && <LayerPropertiesDialog onClose={closeDialog} />}
      {dialog === 'frameDuration' && <FrameDurationDialog onClose={closeDialog} />}
      {dialog === 'tag' && <TagDialog onClose={closeDialog} />}
      {dialog === 'onion' && <OnionDialog onClose={closeDialog} />}
      {dialog === 'adjust.replace' && <AdjustDialog kind="replace" onClose={closeDialog} />}
      {dialog === 'adjust.hsl' && <AdjustDialog kind="hsl" onClose={closeDialog} />}
      {dialog === 'adjust.brightnessContrast' && (
        <AdjustDialog kind="brightnessContrast" onClose={closeDialog} />
      )}
      {dialog === 'adjust.curve' && <AdjustDialog kind="curve" onClose={closeDialog} />}
      {notice && (
        <MessageDialog title={notice.title} message={notice.message} onClose={clearNotice} />
      )}
      {dialog === 'settings' && <SettingsDialog onClose={closeDialog} />}
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={closeDialog} />}
    </div>
  );
}

/** Desktop: files dropped anywhere on the app open as new tabs (images and project files). */
function useFileDrop(openFiles: (files: File[]) => Promise<void>): void {
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // never let the browser navigate to the file
      void openFiles(Array.from(e.dataTransfer!.files));
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [openFiles]);
}
