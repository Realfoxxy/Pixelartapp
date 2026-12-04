import { useState } from 'react';
import { LANGUAGES } from '../i18n';
import { useDocuments } from '../state/editorStore';
import { FILE_REMINDER_DAYS } from '../state/projectFile';
import { HOLD_DELAY_MAX_MS, HOLD_DELAY_MIN_MS } from '../state/settingsFormat';
import { useSettings, useT } from '../state/settingsStore';
import { flushAutosave } from '../state/storageStatus';
import {
  browserFetchText,
  checkForUpdate,
  reloadUrl,
  VERSION_URL,
  type UpdateCheckResult,
} from '../state/updateCheck';
import { useAppUi } from './appUiStore';
import { ActionButton } from './ActionButton';
import { Dialog } from './Dialog';
import { KeyboardIcon } from './icons';
import { StorageInfo } from './StorageInfo';
import { sanitizeTheme, THEMES } from './theme';

const LANGUAGE_NAMES = { en: 'English', tr: 'Türkçe' } as const;

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const language = useSettings((s) => s.uiLanguage);
  const setLanguage = useSettings((s) => s.setLanguage);
  const hold = useSettings((s) => s.holdToStraighten);
  const setHold = useSettings((s) => s.setHoldToStraighten);
  const holdDelay = useSettings((s) => s.holdDelayMs);
  const theme = useSettings((s) => s.theme);
  const setTheme = useSettings((s) => s.setTheme);
  const setHoldDelay = useSettings((s) => s.setHoldDelayMs);
  return (
    <Dialog title={t('settings.title')} onClose={onClose}>
      <label className="field">
        <span>{t('settings.language')}</span>
        <select value={language} onChange={(e) => setLanguage(e.target.value as typeof language)}>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {LANGUAGE_NAMES[l]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t('settings.theme')}</span>
        <select value={theme} onChange={(e) => setTheme(sanitizeTheme(e.target.value))}>
          {THEMES.map((th) => (
            <option key={th} value={th}>
              {t(`theme.${th}`)}
            </option>
          ))}
        </select>
      </label>
      <LayoutOffer />
      <h3 className="section-title">{t('settings.drawing')}</h3>
      <label className="field toggle">
        <span>{t('settings.holdToStraighten')}</span>
        <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} />
      </label>
      <label className="field">
        <span>{t('settings.holdDelay')}</span>
        <span className="row">
          <input
            type="range"
            className="range"
            min={HOLD_DELAY_MIN_MS}
            max={HOLD_DELAY_MAX_MS}
            step={50}
            value={holdDelay}
            disabled={!hold}
            onChange={(e) => setHoldDelay(Number(e.target.value))}
          />
          <span className="mono">{t('settings.ms', { ms: holdDelay })}</span>
        </span>
      </label>
      <p className="hint">{t('settings.holdHint')}</p>
      <p className="field">
        <span>{t('action.shortcuts')}</span>
        <button
          type="button"
          className="btn"
          onClick={() => useAppUi.getState().openDialog('shortcuts')}
        >
          <KeyboardIcon />
          <span>{t('action.shortcuts')}</span>
        </button>
      </p>
      <ProjectFiles />
      <StorageInfo />
      <p className="field">
        <span>{t('settings.version')}</span>
        <span className="mono">{__APP_VERSION__}</span>
      </p>
      <UpdateCheck />
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Dialog>
  );
}

function UpdateCheck() {
  const t = useT();
  const [state, setState] = useState<UpdateCheckResult | 'checking' | null>(null);
  const [reloading, setReloading] = useState(false);
  const check = async () => {
    setState('checking');
    setState(await checkForUpdate(__APP_VERSION__, VERSION_URL, browserFetchText));
  };
  const reload = async (version: string) => {
    setReloading(true);
    try {
      await flushAutosave();
    } finally {
      location.replace(reloadUrl(location.href, version));
    }
  };
  return (
    <div aria-live="polite">
      <div className="field">
        <span>
          {state === 'checking' && t('update.checking')}
          {state !== null && state !== 'checking' && state.kind === 'latest' && t('update.latest')}
          {state !== null &&
            state !== 'checking' &&
            state.kind === 'available' &&
            t('update.available', { version: state.version })}
          {state !== null && state !== 'checking' && state.kind === 'error' && (
            <span className="error-text">{t('update.error')}</span>
          )}
        </span>
        {state !== null && state !== 'checking' && state.kind === 'available' ? (
          <button
            type="button"
            className="btn primary"
            disabled={reloading}
            onClick={() => void reload(state.version)}
          >
            {t('update.reload')}
          </button>
        ) : (
          <button
            type="button"
            className="btn"
            disabled={state === 'checking'}
            onClick={() => void check()}
          >
            {t('update.check')}
          </button>
        )}
      </div>
    </div>
  );
}

/** "Last saved to file" per open document, and the reminder toggle. */
function ProjectFiles() {
  const t = useT();
  const language = useSettings((s) => s.uiLanguage);
  const reminder = useSettings((s) => s.fileReminder);
  const setReminder = useSettings((s) => s.setFileReminder);
  const docs = useDocuments();
  const format = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <>
      <h3 className="section-title">{t('settings.projectFiles')}</h3>
      <ul className="saved-list">
        {docs.documents.map((d) => (
          <li key={d.id}>
            <span>{d.name}</span>
            <span className="hint-inline">
              {t('settings.lastSaved', {
                date: d.fileSavedAt === null ? t('settings.never') : format.format(d.fileSavedAt),
              })}
              {d.unsavedToFile && ` · ${t('settings.unsavedChanges')}`}
            </span>
          </li>
        ))}
      </ul>
      <label className="field toggle">
        <span>{t('settings.fileReminder')}</span>
        <input type="checkbox" checked={reminder} onChange={(e) => setReminder(e.target.checked)} />
      </label>
      <p className="hint">{t('settings.fileReminderHint', { days: FILE_REMINDER_DAYS })}</p>
    </>
  );
}

/** After an update kept a customized layout: one tap to the new default (it is a reset). */
function LayoutOffer() {
  const t = useT();
  const offer = useSettings((s) => s.layoutOffer);
  if (!offer) return null;
  return (
    <>
      <h3 className="section-title">{t('settings.layout')}</h3>
      <div className="field">
        <span>{t('layout.newOffer')}</span>
        <ActionButton id="view.useNewLayout" className="btn">
          <span>{t('layout.useNew')}</span>
        </ActionButton>
      </div>
    </>
  );
}
