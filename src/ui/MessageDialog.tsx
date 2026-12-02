import { useT } from '../state/settingsStore';
import { Dialog } from './Dialog';

/** Plain-text message with an OK button (text is never rendered as HTML). */
export function MessageDialog({
  title,
  message,
  onClose,
}: {
  title: string;
  message: string;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog title={title} onClose={onClose} onConfirm={onClose}>
      <p className="dialog-text" role="alert">
        {message}
      </p>
      <div className="dialog-actions">
        <button type="button" className="btn primary" onClick={onClose}>
          {t('common.ok')}
        </button>
      </div>
    </Dialog>
  );
}
