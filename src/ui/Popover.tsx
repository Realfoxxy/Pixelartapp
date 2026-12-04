import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

const MARGIN = 4;

/**
 * A small popup anchored under (or above) a button: options "more" menu, size presets. Portal
 * to <body> so panel clipping never cuts it; closes on Esc, on a press outside and on
 * `onClose`. Kept fully inside the viewport.
 */
export function Popover({
  anchor,
  onClose,
  label,
  children,
  className = '',
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  // Runs after every render on purpose (content size may change); the update is guarded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const a = anchor.current?.getBoundingClientRect();
    const el = ref.current;
    if (!a || !el) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const x = Math.max(MARGIN, Math.min(a.left, vw - w - MARGIN));
    const below = a.bottom + MARGIN;
    const y = below + h <= vh - MARGIN ? below : Math.max(MARGIN, a.top - h - MARGIN);
    setPos((p) => (p && p.x === x && p.y === y ? p : { x, y }));
  });

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!ref.current?.contains(n) && !anchor.current?.contains(n)) close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close.current();
        anchor.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={ref}
      className={`popover ${className}`}
      role="dialog"
      aria-label={label}
      style={{
        left: pos?.x ?? 0,
        top: pos?.y ?? 0,
        visibility: pos ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
