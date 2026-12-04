import { useEffect, useRef, type ReactNode } from 'react';
import { dialogStack } from './dialogStack';

/**
 * Simple modal dialog. Esc closes it, Enter runs `onConfirm` (or submits its form); both come
 * from the app keyboard handler via dialogStack. A backdrop tap also closes it.
 */
export function Dialog({
  title,
  onClose,
  onConfirm,
  children,
  wide = false,
}: {
  title: string;
  /** Wider dialog (lists, side-by-side previews). */
  wide?: boolean;
  onClose: () => void;
  /** Main action for Enter. Without it, Enter submits the dialog's form if it has one. */
  onConfirm?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onClose, onConfirm });
  useEffect(() => {
    handlers.current = { onClose, onConfirm };
  });
  useEffect(() => {
    const el = ref.current!;
    // Take focus from the button that opened the dialog, so Enter never clicks it again.
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    return dialogStack.push({
      close: () => handlers.current.onClose(),
      confirm: () => {
        const { onConfirm: confirm } = handlers.current;
        if (confirm) {
          confirm();
          return true;
        }
        const form = el.querySelector('form');
        if (!form) return false;
        form.requestSubmit();
        return true;
      },
    });
  }, []);
  return (
    <div
      className="dialog-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        className={`dialog${wide ? ' wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
