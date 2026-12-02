import { useRef, type KeyboardEvent, type RefObject } from 'react';
import { useT } from '../../state/settingsStore';
import type { ResolvedZone } from './layoutModel';
import { dispatchLayout, useLayoutUi } from './layoutStore';
import { PanelFrame } from './PanelFrame';
import { PANEL_VIEWS } from './panels';
import { PANELS, type PanelId, type ZoneId } from './registry';

/** Icon button of a collapsed panel; opens it as an overlay. */
export function CollapsedIcon({ id, style }: { id: PanelId; style?: React.CSSProperties }) {
  const t = useT();
  const overlay = useLayoutUi((s) => s.overlay);
  const setOverlay = useLayoutUi((s) => s.setOverlay);
  const { Icon } = PANEL_VIEWS[id];
  const label = t('layout.open', { panel: t(PANELS[id].titleKey) });
  return (
    <button
      type="button"
      className={`btn icon strip-btn${overlay === id ? ' active' : ''}`}
      data-strip={id}
      style={style}
      title={label}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={overlay === id}
      onClick={() => setOverlay(overlay === id ? null : id)}
    >
      <Icon />
    </button>
  );
}

/** A dock zone: collapsed-icon strip, optional tabs, the open panels and (editing) a splitter. */
export function DockZone({
  zone,
  min,
  max,
  workspace,
}: {
  zone: ResolvedZone;
  min: number;
  max: number;
  workspace: RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const editing = useLayoutUi((s) => s.editing);
  const shown = zone.tabs ? (zone.active ? [zone.active] : []) : zone.expanded;
  return (
    <section
      className={`zone zone-${zone.id}`}
      data-zone={zone.id}
      data-axis={zone.id === 'bottom' ? 'row' : 'col'}
    >
      {zone.collapsed.length > 0 && (
        <div className="strip">
          {zone.collapsed.map((id) => (
            <CollapsedIcon key={id} id={id} />
          ))}
        </div>
      )}
      {zone.expanded.length > 0 && (
        <div className="zone-main">
          {zone.tabs && (
            <div className="zone-tabs" role="tablist" aria-label={t('layout.tabs')}>
              {zone.expanded.map((id) => {
                const { Icon } = PANEL_VIEWS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    className={`zone-tab${zone.active === id ? ' active' : ''}`}
                    aria-selected={zone.active === id}
                    onClick={() => dispatchLayout({ type: 'activate', id })}
                  >
                    <Icon />
                    <span>{t(PANELS[id].titleKey)}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="zone-panels">
            {shown.map((id) => (
              <PanelFrame key={id} id={id} variant="docked" />
            ))}
          </div>
        </div>
      )}
      {editing && zone.expanded.length > 0 && (
        <Splitter zone={zone.id} size={zone.size} min={min} max={max} workspace={workspace} />
      )}
    </section>
  );
}

const DOUBLE_TAP_MS = 300;
const TAP_SLOP = 6;
const KEY_STEP = 16;

/**
 * Splitter between a zone and the canvas (Edit layout mode only). 44 px touch area; dragging
 * only updates a CSS variable (the store is written once, on release); double-tap = default size.
 */
function Splitter({
  zone,
  size,
  min,
  max,
  workspace,
}: {
  zone: ZoneId;
  size: number;
  min: number;
  max: number;
  workspace: RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const s = useRef({ id: -1, x: 0, y: 0, start: 0, value: 0, moved: false, lastTap: 0 });
  const side = zone !== 'bottom';
  const cssVar = `--z-${zone}`;

  const valueAt = (clientX: number, clientY: number) => {
    const st = s.current;
    const delta =
      zone === 'left' ? clientX - st.x : zone === 'right' ? st.x - clientX : st.y - clientY;
    return Math.round(Math.max(min, Math.min(max, st.start + delta)));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const grow = zone === 'left' ? 'ArrowRight' : zone === 'right' ? 'ArrowLeft' : 'ArrowUp';
    const shrink = zone === 'left' ? 'ArrowLeft' : zone === 'right' ? 'ArrowRight' : 'ArrowDown';
    if (e.key === grow || e.key === shrink) {
      e.preventDefault();
      const next = size + (e.key === grow ? KEY_STEP : -KEY_STEP);
      dispatchLayout({ type: 'resizeZone', zone, size: Math.max(min, Math.min(max, next)) });
    } else if (e.key === 'Enter' || e.key === 'Home') {
      e.preventDefault();
      dispatchLayout({ type: 'resetZoneSize', zone });
    }
  };

  return (
    <div
      className="splitter"
      role="separator"
      tabIndex={0}
      aria-label={t('layout.resizeArea')}
      aria-orientation={side ? 'vertical' : 'horizontal'}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={max}
      data-splitter={zone}
      onKeyDown={onKey}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const st = s.current;
        st.id = e.pointerId;
        st.x = e.clientX;
        st.y = e.clientY;
        st.start = st.value = size;
        st.moved = false;
      }}
      onPointerMove={(e) => {
        const st = s.current;
        if (st.id !== e.pointerId) return;
        if (!st.moved && Math.abs(e.clientX - st.x) + Math.abs(e.clientY - st.y) < TAP_SLOP) {
          return;
        }
        st.moved = true;
        const v = valueAt(e.clientX, e.clientY);
        if (v !== st.value) {
          st.value = v;
          workspace.current?.style.setProperty(cssVar, `${v}px`);
        }
      }}
      onPointerUp={(e) => {
        const st = s.current;
        if (st.id !== e.pointerId) return;
        st.id = -1;
        if (st.moved) {
          st.lastTap = 0;
          dispatchLayout({ type: 'resizeZone', zone, size: st.value });
          return;
        }
        const now = e.timeStamp;
        if (now - st.lastTap < DOUBLE_TAP_MS) {
          st.lastTap = 0;
          dispatchLayout({ type: 'resetZoneSize', zone });
        } else {
          st.lastTap = now;
        }
      }}
      onPointerCancel={() => {
        const st = s.current;
        if (st.id === -1) return;
        st.id = -1;
        if (st.moved) dispatchLayout({ type: 'resizeZone', zone, size: st.value });
      }}
    />
  );
}
