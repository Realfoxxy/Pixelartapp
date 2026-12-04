import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

/** Hold this long on a button to see its label and shortcut. */
export const TOOLTIP_HOLD_MS = 500;
const SLOP = 10;
const SHOW_MS = 1800;

/**
 * Touch / pen tooltips: hovering does not exist on a tablet, so a long-press on any button with
 * a `title` shows that text (label + shortcut) next to it; the press then does not click.
 * Mouse users keep the browser's own hover tooltip.
 */
export function TouchTooltip() {
  const [tip, setTip] = useState<{ text: string; style: CSSProperties } | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let hide: ReturnType<typeof setTimeout> | null = null;
    let start: { x: number; y: number; id: number } | null = null;
    let swallow = false;
    const cancel = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      start = null;
    };
    const onDown = (e: PointerEvent) => {
      cancel();
      if (e.pointerType === 'mouse') return;
      const el = (e.target as Element | null)?.closest?.('button[title]');
      if (!(el instanceof HTMLElement) || el.closest('.popover, .dialog')) return;
      const text = el.getAttribute('title') ?? '';
      if (!text) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      timer = setTimeout(() => {
        timer = null;
        swallow = true;
        setTip({ text, style: tipStyle(el.getBoundingClientRect()) });
        if (hide !== null) clearTimeout(hide);
        hide = setTimeout(() => setTip(null), SHOW_MS);
      }, TOOLTIP_HOLD_MS);
    };
    const onMove = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      if (Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > SLOP) cancel();
    };
    const onUp = () => cancel();
    // The long-press showed a tooltip: that press must not also run the button.
    const onClick = (e: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const onContext = (e: Event) => {
      if (swallow || timer !== null) e.preventDefault();
    };
    const onDownReset = () => {
      swallow = false;
    };
    document.addEventListener('pointerdown', onDownReset, true);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onUp, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('contextmenu', onContext, true);
    return () => {
      cancel();
      if (hide !== null) clearTimeout(hide);
      document.removeEventListener('pointerdown', onDownReset, true);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onUp, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('contextmenu', onContext, true);
    };
  }, []);

  if (!tip) return null;
  return createPortal(
    <div className="touch-tooltip" role="tooltip" style={tip.style}>
      {tip.text}
    </div>,
    document.body,
  );
}

/** Above the button (below it near the top edge), kept inside the screen horizontally. */
function tipStyle(r: DOMRect): CSSProperties {
  const vw = document.documentElement.clientWidth;
  const below = r.top < 60;
  const y = below ? r.bottom + 8 : r.top - 8;
  const ty = below ? '0' : '-100%';
  const cx = r.left + r.width / 2;
  if (cx > vw - 170) return { right: 8, top: y, transform: `translateY(${ty})` };
  if (cx < 170) return { left: 8, top: y, transform: `translateY(${ty})` };
  return { left: cx, top: y, transform: `translate(-50%, ${ty})` };
}
