import { useState } from 'react';
import { CanvasView } from './CanvasView';
import { CanvasSizeDialog } from './CanvasSizeDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { ExportDialog } from './ExportDialog';
import { fileErrorMessage } from './fileErrorMessage';
import { MessageDialog } from './MessageDialog';
import { NewSpriteDialog } from './NewSpriteDialog';
import { SettingsDialog } from './SettingsDialog';
import { TabBar } from './TabBar';
import { DockLayout } from './layout/DockLayout';
import { TopBar } from './TopBar';
import { useOpenImage } from './useOpenImage';
import { useShortcuts } from './useShortcuts';
import { useSettings, useT } from '../state/settingsStore';
import { useStorageStatus } from '../state/storageStatus';

export function App() {
  const [dialog, setDialog] = useState<
    'settings' | 'new' | 'export' | 'canvasSize' | 'resetLayout' | null
  >(null);
  const t = useT();
  const openImage = useOpenImage();
  const restoreFailed = useStorageStatus((s) => s.restoreFailed);
  const lockedNotice = useStorageStatus((s) => s.showLockedNotice);
  useShortcuts();
  return (
    <div className="app">
      <TopBar
        onNew={() => setDialog('new')}
        onOpen={() => void openImage.open()}
        onExport={() => setDialog('export')}
        onCanvasSize={() => setDialog('canvasSize')}
        onSettings={() => setDialog('settings')}
        onResetLayout={() => setDialog('resetLayout')}
      />
      <TabBar />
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
      {openImage.error !== null && (
        <MessageDialog
          title={t('open.failedTitle')}
          message={fileErrorMessage(t, openImage.error)}
          onClose={openImage.clearError}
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
