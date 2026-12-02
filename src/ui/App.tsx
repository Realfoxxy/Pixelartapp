import { useState } from 'react';
import { CanvasView } from './CanvasView';
import { ColorPanel } from './color/ColorPanel';
import { ExportDialog } from './ExportDialog';
import { NewSpriteDialog } from './NewSpriteDialog';
import { SettingsDialog } from './SettingsDialog';
import { TabBar } from './TabBar';
import { ToolPanel } from './ToolPanel';
import { TopBar } from './TopBar';
import { useShortcuts } from './useShortcuts';

export function App() {
  const [dialog, setDialog] = useState<'settings' | 'new' | 'export' | null>(null);
  const [colorsOpen, setColorsOpen] = useState(
    () => window.matchMedia('(min-width: 701px)').matches,
  );
  useShortcuts();
  return (
    <div className="app">
      <TopBar
        onNew={() => setDialog('new')}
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
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
