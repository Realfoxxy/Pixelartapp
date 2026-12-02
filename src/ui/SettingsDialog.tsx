import { LANGUAGES } from '../i18n';
import { useSettings, useT } from '../state/settingsStore';
import { Dialog } from './Dialog';
import { StorageInfo } from './StorageInfo';

const LANGUAGE_NAMES = { en: 'English', tr: 'Türkçe' } as const;

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const setLanguage = useSettings((s) => s.setLanguage);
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
      <StorageInfo />
      <p className="field">
        <span>{t('settings.version')}</span>
        <span className="mono">{__APP_VERSION__}</span>
      </p>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Dialog>
  );
}
