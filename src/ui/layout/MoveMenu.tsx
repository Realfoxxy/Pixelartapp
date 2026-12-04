import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useSettings, useT } from '../../state/settingsStore';
import { MoveIcon } from '../icons';
import { canDock, findPanel } from './layoutModel';
import { dispatchLayout, useLayoutUi } from './layoutStore';
import type { PanelId, ZoneId } from './registry';

type Dest = ZoneId | 'float';
const DESTS: Dest[] = ['left', 'right', 'bottom', 'top', 'float'];
const LABEL = {
  left: 'layout.left',
  right: 'layout.right',
  bottom: 'layout.bottom',
  top: 'layout.top',
  float: 'layout.float',
} as const;
const MENU_W = 180;

/**
 * "Move to…" menu in a panel header (Edit layout mode): the touch / keyboard / screen-reader
 * alternative to dragging. Rendered in a portal so panel containment never clips it.
 */
export function MoveMenu({ id, title }: { id: PanelId; title: string }) {
  const t = useT();
  const orientation = useLayoutUi((s) => s.orientation);
  const layout = useSettings((s) => s.layouts[orientation]);
  const place = findPanel(layout, id);
  const current: Dest | null = place ? (place.kind === 'zone' ? place.zone : 'float') : null;
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = (refocus: boolean) => {
    setPos(null);
    if (refocus) btnRef.current?.focus();
  };

  useEffect(() => {
    if (!pos) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not([disabled])')?.focus();
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!menuRef.current?.contains(n) && !btnRef.current?.contains(n)) setPos(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [pos]);

  const choose = (d: Dest) => {
    close(false);
    if (d === 'float') dispatchLayout({ type: 'float', id });
    else dispatchLayout({ type: 'dock', id, zone: d });
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not([disabled])') ?? [],
    );
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = (i + 1) % items.length;
    else if (e.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
      return;
    } else if (e.key === 'Tab') {
      close(false);
      return;
    }
    if (next >= 0) {
      e.preventDefault();
      items[next]?.focus();
    }
  };

  const label = t('layout.moveTo', { panel: title });
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="btn icon panel-move"
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={pos !== null}
        onClick={() => {
          if (pos) return close(false);
          const r = btnRef.current!.getBoundingClientRect();
          const x = Math.max(4, Math.min(r.left, window.innerWidth - MENU_W - 4));
          const y = Math.max(
            4,
            Math.min(r.bottom + 4, window.innerHeight - DESTS.length * 48 - 12),
          );
          setPos({ x, y });
        }}
      >
        <MoveIcon />
      </button>
      {pos &&
        createPortal(
          <div
            ref={menuRef}
            className="menu"
            role="menu"
            aria-label={label}
            style={{ left: pos.x, top: pos.y, width: MENU_W }}
            onKeyDown={onKey}
          >
            {DESTS.filter((d) => d === 'float' || canDock(id, d)).map((d) => (
              <button
                key={d}
                type="button"
                role="menuitem"
                className="menu-item"
                disabled={d === current}
                aria-current={d === current ? 'true' : undefined}
                onClick={() => choose(d)}
              >
                {t(LABEL[d])}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
