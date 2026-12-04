import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useSettings, useT } from '../../state/settingsStore';
import { PanelDragController } from './dragController';
import { CollapsedIcon, DockZone } from './DockZone';
import {
  canDock,
  resolveLayout,
  STRIP_MAX,
  STRIP_MIN,
  zoneLimits,
  type ResolvedLayout,
} from './layoutModel';
import { dispatchLayout, useLayoutUi, viewportSize } from './layoutStore';
import { DragContext, PanelFrame } from './PanelFrame';
import { PANELS, ZONE_IDS, type PanelId, type ZoneId } from './registry';

const OVERLAY_MIN_W = 220;

/** Where a collapsed panel opens as an overlay: next to its icon, fully inside the workspace. */
function overlayStyle(id: PanelId, r: ResolvedLayout, ws: { w: number; h: number }): CSSProperties {
  const spec = PANELS[id];
  const zone = ZONE_IDS.find((z) => r.zones[z].collapsed.includes(id));
  const f = r.floating.find((x) => x.id === id);
  if (zone === 'top') {
    const w = Math.min(Math.max(spec.defaultW, 480), ws.w);
    return { left: 0, top: r.zones.top.size, width: w, maxHeight: ws.h - r.zones.top.size };
  }
  if (zone === 'bottom') {
    const avail = Math.max(0, ws.w - r.zones.left.size - r.zones.right.size);
    const w = Math.min(Math.max(spec.defaultW, 480), avail || ws.w);
    return {
      left: r.zones.left.size,
      bottom: r.zones.bottom.size,
      width: w,
      maxHeight: ws.h - r.zones.bottom.size,
    };
  }
  const w = Math.min(Math.max(spec.defaultW, OVERLAY_MIN_W), ws.w);
  if (zone === 'left')
    return { left: Math.min(r.zones.left.size, ws.w - w), top: 0, width: w, maxHeight: ws.h };
  if (zone === 'right')
    return { right: Math.min(r.zones.right.size, ws.w - w), top: 0, width: w, maxHeight: ws.h };
  const x = Math.max(0, Math.min(f?.x ?? 0, ws.w - w));
  const y = f?.y ?? 0;
  return { left: x, top: y, width: w, maxHeight: ws.h - y };
}

/**
 * The workspace: dock zones (left, right, bottom) around the canvas, floating panels, overlays
 * of collapsed panels and the drag preview. Every panel is placed here (UI LAYOUT RULE).
 */
export function DockLayout({ children }: { children: ReactNode }) {
  const t = useT();
  const wsRef = useRef<HTMLElement>(null);
  const editing = useLayoutUi((s) => s.editing);
  const overlay = useLayoutUi((s) => s.overlay);
  const setOverlay = useLayoutUi((s) => s.setOverlay);
  const ws = useLayoutUi((s) => s.workspace);
  const orientation = useLayoutUi((s) => s.orientation);
  const minCanvas = useLayoutUi((s) => s.minCanvas);
  const layout = useSettings((s) => s.layouts[orientation]);
  const r = useMemo(() => resolveLayout(layout, ws, minCanvas), [layout, ws, minCanvas]);
  const [dragging, setDragging] = useState<{ w: number; h: number } | null>(null);

  const drag = useMemo(
    () =>
      new PanelDragController({
        start: (_id, w, h) => setDragging({ w, h }),
        drop: (id, target, x, y) => {
          if (target === 'float' || !canDock(id, target))
            dispatchLayout({ type: 'float', id, x, y });
          else dispatchLayout({ type: 'dock', id, zone: target });
        },
        end: () => setDragging(null),
      }),
    [],
  );

  useLayoutEffect(() => {
    const el = wsRef.current!;
    drag.workspaceEl = el;
    // The workspace's own box (inside the safe-area insets and below the top bars) and the
    // visible viewport; browser toolbars showing/hiding resize the visual viewport.
    const measure = () =>
      useLayoutUi.getState().setMetrics({ w: el.clientWidth, h: el.clientHeight }, viewportSize());
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      drag.workspaceEl = null;
    };
  }, [drag]);

  // Leaving Edit layout mode ends any drag in progress.
  useEffect(() => {
    if (!editing) drag.cancel();
  }, [editing, drag]);

  // An overlay closes when its panel is no longer collapsed (expanded, or space came back).
  useEffect(() => {
    if (overlay && !r.isCollapsed(overlay)) setOverlay(null);
  }, [overlay, r, setOverlay]);

  // Esc closes the overlay: action 'dialog.close' in the action registry.

  const limits = (z: ZoneId) => {
    // A side zone with only collapsed panels is an edge strip: its own width range.
    const strip = (z === 'left' || z === 'right') && r.zones[z].expanded.length === 0;
    const lim = strip ? { min: STRIP_MIN, max: STRIP_MAX } : zoneLimits(z, r.zones[z].expanded);
    const room =
      z === 'bottom'
        ? ws.h - minCanvas - r.zones.top.size
        : z === 'top'
          ? lim.max
          : ws.w - minCanvas - r.zones[z === 'left' ? 'right' : 'left'].size;
    return { min: lim.min, max: Math.max(lim.min, Math.min(lim.max, room)) };
  };

  const style = {
    '--z-left': `${r.zones.left.size}px`,
    '--z-right': `${r.zones.right.size}px`,
    '--z-bottom': `${r.zones.bottom.size}px`,
    '--z-top': `${r.zones.top.size}px`,
  } as CSSProperties;

  return (
    <DragContext.Provider value={drag}>
      <main ref={wsRef} className={`workspace${editing ? ' editing' : ''}`} style={style}>
        {ZONE_IDS.map((z) => {
          const zone = r.zones[z];
          if (zone.expanded.length + zone.collapsed.length === 0) return null;
          const lim = limits(z);
          return <DockZone key={z} zone={zone} min={lim.min} max={lim.max} workspace={wsRef} />;
        })}
        {children}
        {editing && (
          <div className="edit-hint" role="status">
            {t('layout.editHint')}
          </div>
        )}
        {r.floating.map((f) =>
          r.isCollapsed(f.id) ? (
            <CollapsedIcon
              key={f.id}
              id={f.id}
              style={{ position: 'absolute', left: f.x, top: f.y }}
            />
          ) : (
            <PanelFrame
              key={f.id}
              id={f.id}
              variant="floating"
              style={{ left: f.x, top: f.y, width: f.w, height: f.h }}
            />
          ),
        )}
        {overlay && (
          <>
            {/*
              Catches every tap outside the overlay: it only closes the overlay and never
              reaches the canvas (closing on release, so the whole gesture lands here).
            */}
            <div
              className="overlay-backdrop"
              data-testid="overlay-backdrop"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerUp={() => setOverlay(null)}
              onPointerCancel={() => setOverlay(null)}
              onContextMenu={(e) => e.preventDefault()}
            />
            <PanelFrame
              id={overlay}
              variant="overlay"
              autoCollapsed={r.autoCollapsed.includes(overlay)}
              style={overlayStyle(overlay, r, ws)}
            />
          </>
        )}
        {dragging && (
          <div className="drop-layer" aria-hidden="true" ref={(el) => void (drag.dropEl = el)}>
            <div className="drop-zone drop-left">{t('layout.left')}</div>
            <div className="drop-zone drop-right">{t('layout.right')}</div>
            <div className="drop-zone drop-bottom">{t('layout.bottom')}</div>
            <div className="drop-zone drop-top">{t('layout.top')}</div>
            <div
              className="drag-ghost"
              ref={(el) => void (drag.ghostEl = el)}
              style={{ width: dragging.w, height: dragging.h }}
            />
          </div>
        )}
      </main>
    </DragContext.Provider>
  );
}
