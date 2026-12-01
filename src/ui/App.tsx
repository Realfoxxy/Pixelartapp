import { useState } from 'react';
import { useT } from '../state/settingsStore';
import { SettingsDialog } from './SettingsDialog';

export function App() {
  const t = useT();
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">{t('app.name')}</strong>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => setSettingsOpen(true)}>
          {t('settings.title')}
        </button>
      </header>
      <main className="workspace" />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
