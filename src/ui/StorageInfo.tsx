import { useEffect, useState } from 'react';
import { useStorageStatus } from '../state/storageStatus';
import { useT } from '../state/settingsStore';
import { requestPersist, storageUsage, type StorageUsage } from '../storage/deviceStorage';

const mb = (bytes: number) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

/** Settings section: autosave state, storage usage and persistence. */
export function StorageInfo() {
  const t = useT();
  const autosave = useStorageStatus((s) => s.autosave);
  const persisted = useStorageStatus((s) => s.persisted);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  useEffect(() => {
    let live = true;
    void storageUsage().then((u) => live && setUsage(u));
    return () => {
      live = false;
    };
  }, [autosave]);

  return (
    <section aria-label={t('settings.storage')}>
      <h3 className="section-title">{t('settings.storage')}</h3>
      <p className="field">
        <span>{t('settings.autosave')}</span>
        <span className={autosave === 'error' ? 'error-text' : ''}>
          {t(`autosave.${autosave}`)}
        </span>
      </p>
      <p className="field">
        <span>{t('settings.usage')}</span>
        <span className="mono" data-testid="storage-usage">
          {usage
            ? t('settings.usageValue', { used: mb(usage.usage), quota: mb(usage.quota) })
            : t('settings.unknown')}
        </span>
      </p>
      <div className="field">
        <span>{t('settings.persistent')}</span>
        {persisted ? (
          <span>{t('common.yes')}</span>
        ) : (
          <span className="row">
            <span>{persisted === false ? t('common.no') : t('settings.unknown')}</span>
            <button
              type="button"
              className="btn"
              onClick={() =>
                void requestPersist().then((p) => useStorageStatus.setState({ persisted: p }))
              }
            >
              {t('settings.persistButton')}
            </button>
          </span>
        )}
      </div>
      {!persisted && <p className="hint">{t('settings.persistHint')}</p>}
    </section>
  );
}
