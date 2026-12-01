import { useState } from 'react';
import { CanvasView } from './CanvasView';
import { SettingsDialog } from './SettingsDialog';
import { ToolPanel } from './ToolPanel';
import { TopBar } from './TopBar';
import { useShortcuts } from './useShortcuts';

export function App() {
  const [dialog, setDialog] = useState<'settings' | 'new' | null>(null);
  useShortcuts();
  return (
    <div className="app">
      <TopBar onNew={() => setDialog('new')} onSettings={() => setDialog('settings')} />
      <main className="workspace">
        <ToolPanel />
        <CanvasView />
      </main>
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
