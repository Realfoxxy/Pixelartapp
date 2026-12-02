import { useEffect, useState } from 'react';
import { useDocuments, useSessionRevision } from '../state/editorStore';
import { FILE_REMINDER_DAYS, needsFileReminder } from '../state/projectFile';
import { useSettings, useT } from '../state/settingsStore';
import { CloseIcon } from './icons';

/** Dismissed for this app run (per document); it may return after a reload, never as a dialog. */
const dismissed = new Set<string>();

/**
 * Gentle reminder: when the active document has had changes not saved to a project file for
 * FILE_REMINDER_DAYS days, offer "Save project file". Dismissible; can be turned off in Settings.
 */
export function FileReminderBanner({ onSave }: { onSave: () => void }) {
  const t = useT();
  const enabled = useSettings((s) => s.fileReminder);
  const doc = useDocuments().active;
  useSessionRevision(doc);
  const [now, setNow] = useState(() => Date.now());
  const [, setDismissals] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  if (!enabled || dismissed.has(doc.id) || !needsFileReminder(doc, now)) return null;
  return (
    <div className="banner" role="status">
      <span className="banner-text">
        {t('reminder.body', { name: doc.name, days: FILE_REMINDER_DAYS })}
      </span>
      <button type="button" className="btn primary" onClick={onSave}>
        {t('project.saveTitle')}
      </button>
      <button
        type="button"
        className="btn icon"
        title={t('reminder.dismiss')}
        aria-label={t('reminder.dismiss')}
        onClick={() => {
          dismissed.add(doc.id);
          setDismissals((n) => n + 1);
        }}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
