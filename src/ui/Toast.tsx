import { useEffect } from 'react';
import { TOAST_MS, useToast } from './toastStore';

/** Shows the current toast for a moment (screen readers hear it via aria-live). */
export function Toast() {
  const text = useToast((s) => s.text);
  const seq = useToast((s) => s.seq);
  const hide = useToast((s) => s.hide);
  useEffect(() => {
    if (text === null) return;
    const id = setTimeout(hide, TOAST_MS);
    return () => clearTimeout(id);
  }, [text, seq, hide]);
  return (
    <div className="toast-host" aria-live="polite" role="status">
      {text !== null && <div className="toast">{text}</div>}
    </div>
  );
}
