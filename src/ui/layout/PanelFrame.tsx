import { createContext, useContext, useMemo, useRef, type CSSProperties } from 'react';
import { useT } from '../../state/settingsStore';
import { ChevronDownIcon, CloseIcon, ResizeCornerIcon } from '../icons';
import type { PanelDragController } from './dragController';
import { dispatchLayout, useLayoutUi } from './layoutStore';
import { MoveMenu } from './MoveMenu';
import { PanelBoundary } from './PanelBoundary';
import { PlacementContext } from './placement';
import { PANEL_VIEWS } from './panels';
import { PANELS, type PanelId, type ZoneId } from './registry';

export const DragContext = createContext<PanelDragController | null>(null);

export type PanelVariant = 'docked' | 'floating' | 'overlay';

/**
 * Frame around every panel: header (title, Move to…, collapse) and body. In Edit layout mode
 * the header is the drag handle; outside it, the header never moves anything.
 */
export function PanelFrame({
  id,
  variant,
  style,
  autoCollapsed = false,
  zone,
  alone = false,
}: {
  id: PanelId;
  variant: PanelVariant;
  style?: CSSProperties;
  /** Zone of a docked panel. */
  zone?: ZoneId;
  /** The only panel shown in its zone. */
  alone?: boolean;
  /** Overlay of a panel collapsed only for lack of space (it cannot be pinned open). */
  autoCollapsed?: boolean;
}) {
  const t = useT();
  const editing = useLayoutUi((s) => s.editing);
  const setOverlay = useLayoutUi((s) => s.setOverlay);
  const drag = useContext(DragContext);
  const ref = useRef<HTMLElement>(null);
  const { Content, Icon, Header } = PANEL_VIEWS[id];
  const title = t(PANELS[id].titleKey);
  const movable = editing && variant !== 'overlay' && drag !== null;
  // Bars without a title row: the tools column/row and anything in the top bar zone. Their
  // handle (collapse; in Edit layout: drag + Move to) sits at the end of the bar.
  const bare = variant === 'docked' && (zone === 'top' || id === 'tools');
  const placement = useMemo(() => ({ variant, zone: zone ?? null, alone }), [variant, zone, alone]);

  const dragHandlers = movable
    ? {
        onPointerDown: (e: React.PointerEvent<HTMLElement>) =>
          drag.press(id, e.nativeEvent, ref.current!, e.currentTarget),
        onPointerMove: (e: React.PointerEvent<HTMLElement>) => drag.move(e.nativeEvent),
        onPointerUp: (e: React.PointerEvent<HTMLElement>) => drag.release(e.nativeEvent),
        onPointerCancel: () => drag.cancel(),
      }
    : {};
  const swallowDragClick = (e: React.MouseEvent) => {
    if (drag?.consumeClick()) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  if (bare) {
    const axis = zone === 'left' || zone === 'right' ? 'col' : 'row';
    return (
      <section
        ref={ref}
        className={`panel panel-docked panel-bare panel-bare-${axis}`}
        data-panel={id}
        aria-label={title}
        style={style}
      >
        <div className="panel-body">
          <PanelBoundary message={t('panel.error', { panel: title })} retry={t('panel.retry')}>
            <PlacementContext.Provider value={placement}>
              <Content />
            </PlacementContext.Provider>
          </PanelBoundary>
        </div>
        <div
          className={`panel-handle${movable ? ' movable' : ''}`}
          {...dragHandlers}
          onClickCapture={swallowDragClick}
        >
          {editing ? (
            <>
              <span className="panel-grip-bare" title={title} aria-hidden="true">
                <Icon />
              </span>
              <MoveMenu id={id} title={title} />
            </>
          ) : (
            <button
              type="button"
              className="btn icon panel-collapse"
              title={t('layout.collapse', { panel: title })}
              aria-label={t('layout.collapse', { panel: title })}
              aria-expanded="true"
              onClick={() => dispatchLayout({ type: 'collapse', id, collapsed: true })}
            >
              <ChevronDownIcon />
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      ref={ref}
      className={`panel panel-${variant}`}
      data-panel={id}
      aria-label={title}
      role={variant === 'overlay' ? 'dialog' : undefined}
      style={style}
    >
      <div
        className={`panel-header${movable ? ' movable' : ''}`}
        onPointerDown={
          movable ? (e) => drag.press(id, e.nativeEvent, ref.current!, e.currentTarget) : undefined
        }
        onPointerMove={movable ? (e) => drag.move(e.nativeEvent) : undefined}
        onPointerUp={movable ? (e) => drag.release(e.nativeEvent) : undefined}
        onPointerCancel={movable ? () => drag.cancel() : undefined}
        onClickCapture={(e) => {
          if (drag?.consumeClick()) {
            e.stopPropagation();
            e.preventDefault();
          }
        }}
      >
        <span className="panel-grip">
          <Icon />
          <span className="panel-title">{title}</span>
        </span>
        {Header && (
          <span className="panel-header-extra">
            <PlacementContext.Provider value={placement}>
              <Header />
            </PlacementContext.Provider>
          </span>
        )}
        {editing && <MoveMenu id={id} title={title} />}
        {variant === 'overlay' ? (
          <>
            {!autoCollapsed && (
              <button
                type="button"
                className="btn icon"
                title={t('layout.keepOpen', { panel: title })}
                aria-label={t('layout.keepOpen', { panel: title })}
                onClick={() => {
                  setOverlay(null);
                  dispatchLayout({ type: 'collapse', id, collapsed: false });
                }}
              >
                <ChevronDownIcon />
              </button>
            )}
            <button
              type="button"
              className="btn icon"
              title={t('common.close')}
              aria-label={t('common.close')}
              onClick={() => setOverlay(null)}
            >
              <CloseIcon />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn icon panel-collapse"
            title={t('layout.collapse', { panel: title })}
            aria-label={t('layout.collapse', { panel: title })}
            aria-expanded="true"
            onClick={() => dispatchLayout({ type: 'collapse', id, collapsed: true })}
          >
            <ChevronDownIcon />
          </button>
        )}
      </div>
      <div className="panel-body">
        <PanelBoundary message={t('panel.error', { panel: title })} retry={t('panel.retry')}>
          <PlacementContext.Provider value={placement}>
            <Content />
          </PlacementContext.Provider>
        </PanelBoundary>
      </div>
      {variant === 'floating' && editing && <FloatResizeHandle id={id} title={title} panel={ref} />}
    </section>
  );
}

/** Bottom-right handle of a floating panel (Edit layout mode). */
function FloatResizeHandle({
  id,
  title,
  panel,
}: {
  id: PanelId;
  title: string;
  panel: React.RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const s = useRef({ id: -1, x: 0, y: 0, w: 0, h: 0, maxW: 0, maxH: 0, nw: 0, nh: 0 });
  const spec = PANELS[id];
  return (
    <div
      className="float-resize"
      role="button"
      aria-label={t('layout.resizePanel', { panel: title })}
      onPointerDown={(e) => {
        const el = panel.current;
        const ws = el?.offsetParent as HTMLElement | null;
        if (!el || !ws) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        const st = s.current;
        st.id = e.pointerId;
        st.x = e.clientX;
        st.y = e.clientY;
        st.w = st.nw = el.offsetWidth;
        st.h = st.nh = el.offsetHeight;
        st.maxW = Math.min(spec.maxW, ws.clientWidth - el.offsetLeft);
        st.maxH = ws.clientHeight - el.offsetTop;
      }}
      onPointerMove={(e) => {
        const st = s.current;
        const el = panel.current;
        if (st.id !== e.pointerId || !el) return;
        st.nw = Math.round(Math.max(spec.minW, Math.min(st.maxW, st.w + e.clientX - st.x)));
        st.nh = Math.round(Math.max(88, Math.min(st.maxH, st.h + e.clientY - st.y)));
        el.style.width = `${st.nw}px`;
        el.style.height = `${st.nh}px`;
      }}
      onPointerUp={(e) => {
        const st = s.current;
        if (st.id !== e.pointerId) return;
        st.id = -1;
        dispatchLayout({ type: 'resizeFloat', id, w: st.nw, h: st.nh });
      }}
      onPointerCancel={() => {
        s.current.id = -1;
        dispatchLayout({ type: 'resizeFloat', id, w: s.current.nw, h: s.current.nh });
      }}
    >
      <ResizeCornerIcon />
    </div>
  );
}
