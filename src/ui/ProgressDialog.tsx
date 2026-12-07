import { useEffect, useState } from 'react';

/** Progress shown only for slow (large) work: nothing appears during the first 300 ms. */
export function ProgressDialog({ label, value }: { label: string; value: number }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 300);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-label={label}>
        <p className="dialog-text" aria-live="polite">
          {label}
        </p>
        {/* NaN = unknown length: an indeterminate bar. */}
        <progress className="progress" max={1} value={Number.isFinite(value) ? value : undefined} />
      </div>
    </div>
  );
}
