import { useState } from 'react';
import { CanvasView } from './CanvasView';
import { ColorPanel } from './color/ColorPanel';
import { ExportDialog } from './ExportDialog';
import { fileErrorMessage } from './fileErrorMessage';
import { MessageDialog } from './MessageDialog';
import { NewSpriteDialog } from './NewSpriteDialog';
import { SettingsDialog } from './SettingsDialog';
import { TabBar } from './TabBar';
import { ToolPanel } from './ToolPanel';
import { TopBar } from './TopBar';
import { useOpenImage } from './useOpenImage';
import { useShortcuts } from './useShortcuts';
import { useT } from '../state/settingsStore';

export function App() {
  const [dialog, setDialog] = useState<'settings' | 'new' | 'export' | null>(null);
  const [colorsOpen, setColorsOpen] = useState(
    () => window.matchMedia('(min-width: 701px)').matches,
  );
  const t = useT();
  const openImage = useOpenImage();
  useShortcuts();
  return (
    <div className="app">
      <TopBar
        onNew={() => setDialog('new')}
        onOpen={() => void openImage.open()}
        onExport={() => setDialog('export')}
        onSettings={() => setDialog('settings')}
        colorsOpen={colorsOpen}
        onToggleColors={() => setColorsOpen((o) => !o)}
      />
      <TabBar />
      <main className="workspace">
        <ToolPanel />
        <CanvasView />
        {colorsOpen && <ColorPanel />}
      </main>
      {dialog === 'new' && <NewSpriteDialog onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {openImage.error !== null && (
        <MessageDialog
          title={t('open.failedTitle')}
          message={fileErrorMessage(t, openImage.error)}
          onClose={openImage.clearError}
        />
      )}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
