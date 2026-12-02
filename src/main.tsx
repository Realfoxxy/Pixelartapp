import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initAutosave } from './state/storageStatus';
import { workerProjectStorage } from './storage/workerProjectStorage';
import { App } from './ui/App';
import './ui/styles.css';

if (import.meta.env.MODE === 'e2e') {
  void import('./e2e/testHook').then((m) => m.installTestHook());
}

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void initAutosave(workerProjectStorage);
