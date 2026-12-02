import { useCallback, useEffect, useState } from 'react';
import { MEMORY_WARNING_BYTES } from '../core/limits';
import { CanvasView } from './CanvasView';
import { CanvasSizeDialog } from './CanvasSizeDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { ExportDialog } from './ExportDialog';
import { FileReminderBanner } from './FileReminderBanner';
import { fileErrorMessage } from './fileErrorMessage';
import { MessageDialog } from './MessageDialog';
import { NewSpriteDialog } from './NewSpriteDialog';
import { ProgressDialog } from './ProgressDialog';
import { SaveProjectDialog } from './SaveProjectDialog';
import { SettingsDialog } from './SettingsDialog';
import { TabBar } from './TabBar';
import { DockLayout } from './layout/DockLayout';
import { TopBar } from './TopBar';
import { useOpenFiles } from './useOpenFiles';
import { useShortcuts } from './useShortcuts';
import { useSettings, useT } from '../state/settingsStore';
import { useStorageStatus } from '../state/storageStatus';

export function App() {
  const [dialog, setDialog] = useState<
    'settings' | 'new' | 'export' | 'saveProject' | 'canvasSize' | 'resetLayout' | null
  >(null);
  const t = useT();
  const opener = useOpenFiles();
  const { openFiles } = opener;
  const restoreFailed = useStorageStatus((s) => s.restoreFailed);
  const lockedNotice = useStorageStatus((s) => s.showLockedNotice);
  const saveProject = useCallback(() => setDialog('saveProject'), []);
  useShortcuts({ onSaveProject: saveProject });
  useFileDrop(openFiles);
  return (
    <div className="app">
      <TopBar
        onNew={() => setDialog('new')}
        onOpen={() => void opener.pickImages()}
        onSaveProject={saveProject}
        onOpenProject={() => void opener.pickProject()}
        onExport={() => setDialog('export')}
        onCanvasSize={() => setDialog('canvasSize')}
        onSettings={() => setDialog('settings')}
        onResetLayout={() => setDialog('resetLayout')}
      />
      <TabBar />
      <FileReminderBanner onSave={saveProject} />
      <DockLayout>
        <CanvasView />
      </DockLayout>
      {dialog === 'resetLayout' && (
        <ConfirmDialog
          title={t('layout.reset')}
          message={t('layout.resetConfirm')}
          confirmLabel={t('layout.resetAction')}
          onConfirm={() => useSettings.getState().resetLayouts()}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'new' && <NewSpriteDialog onClose={() => setDialog(null)} />}
      {dialog === 'canvasSize' && <CanvasSizeDialog onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'saveProject' && <SaveProjectDialog onClose={() => setDialog(null)} />}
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
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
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
