import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getAction, runAction, type ActionId } from '../../actions/registry';
import { BLEND_MODES, type BlendMode } from '../../core/blend';
import type { PixelImage } from '../../core/image';
import { childrenOf, isShown, panelRows } from '../../core/layers';
import { getCel, type Layer } from '../../core/sprite';
import type { DocumentSession } from '../../state/documentSession';
import { useEditor, useSessionRevision } from '../../state/editorStore';
import { applyPatch, moveLayer, setCollapsed, setLayerProps } from '../../state/layerOps';
import { useT } from '../../state/settingsStore';
import { ActionButton } from '../ActionButton';
import { isWideBottom, usePlacement } from '../layout/placement';
import { Popover } from '../Popover';
import { PaintCanvas } from '../color/PaintCanvas';
import { CHECK_DARK, CHECK_LIGHT } from '../color/colorPaint';
import {
  ChevronDownIcon,
  DragHandleIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  MoreIcon,
  UnlockIcon,
} from '../icons';
import { thumbnails } from './thumbnails';
import { CelStrip, CELL_W, FrameHeader, HEAD_H } from './Timeline';
import { FrameControls, PlaybackControls } from './TimelineControls';

const MENU: readonly (ActionId | '-')[] = [
  'layer.properties',
  'layer.newGroup',
  'layer.moveUp',
  'layer.moveDown',
  '-',
  'layer.viaCopy',
  'layer.fromSelection',
  '-',
  'layer.flatten',
  'layer.toBackground',
  'layer.toLayer',
  '-',
  'layer.selectAbove',
  'layer.selectBelow',
];

/** Image a row's thumbnail shows (reference image, or the cel of the active frame). */
function thumbImage(doc: DocumentSession, l: Layer): PixelImage | null {
  if (l.reference) return l.reference.image;
  return getCel(doc.sprite, l.id, doc.activeFrame)?.image ?? null;
}

/** Re-renders when any thumbnail finishes. */
function useThumbnails(): number {
  const [n, setN] = useState(0);
  useEffect(() => thumbnails.subscribe(() => setN((v) => v + 1)), []);
  return n;
}

/**
 * A layer thumbnail over a checkerboard, drawn on canvas (never themed). Rendered lazily in
 * the paint worker (thumbnails.ts).
 */
function LayerThumb({ image }: { image: PixelImage }) {
  const { thumb, version } = thumbnails.get(image);
  return (
    <PaintCanvas
      token={`${version}:${thumb ? 1 : 0}`}
      paint={(d, w, h, dpr) => {
        const cell = Math.max(1, Math.round(4 * dpr));
        const s = thumb ? Math.min(w / thumb.width, h / thumb.height) : 1;
        const ox = thumb ? (w - thumb.width * s) / 2 : 0;
        const oy = thumb ? (h - thumb.height * s) / 2 : 0;
        let i = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++, i += 4) {
            const k =
              ((Math.floor(x / cell) ^ Math.floor(y / cell)) & 1) === 0 ? CHECK_LIGHT : CHECK_DARK;
            let r = k;
            let g = k;
            let b = k;
            if (thumb) {
              const tx = Math.floor((x - ox) / s);
              const ty = Math.floor((y - oy) / s);
              if (tx >= 0 && ty >= 0 && tx < thumb.width && ty < thumb.height) {
                const c = thumb.pixels[ty * thumb.width + tx]!;
                const a = (c >>> 24) / 255;
                r = Math.round((c & 255) * a + k * (1 - a));
                g = Math.round(((c >>> 8) & 255) * a + k * (1 - a));
                b = Math.round(((c >>> 16) & 255) * a + k * (1 - a));
              }
            }
            d[i] = r;
            d[i + 1] = g;
            d[i + 2] = b;
            d[i + 3] = 255;
          }
        }
      }}
    />
  );
}

/** Where a dragged row would land. */
interface DropTarget {
  parentId: string | null;
  belowId: string | null;
  /** Row the indicator is drawn at, and where: line above / below it, or highlight (into). */
  rowId: string;
  where: 'above' | 'below' | 'into';
}

/** Drop position for pointer `y` over the rows (top first). */
function dropTarget(
  layers: readonly Layer[],
  rows: { layer: Layer; depth: number }[],
  rects: DOMRect[],
  y: number,
  draggedId: string,
): DropTarget | null {
  let k = rects.findIndex((r) => y < r.bottom);
  if (k < 0) k = rects.length - 1;
  const row = rows[k];
  const rect = rects[k];
  if (!row || !rect) return null;
  const l = row.layer;
  if (l.id === draggedId) return null;
  const frac = (y - rect.top) / Math.max(1, rect.height);
  /** Into a group at its top = directly above its current top child (none: empty group). */
  const topChild = (g: Layer) => {
    const kids = childrenOf(layers, g.id).filter((c) => c.id !== draggedId);
    return kids[kids.length - 1]?.id ?? null;
  };
  if (l.type === 'group' && frac > 0.25 && frac < 0.75) {
    // Into the group, at its top.
    return { parentId: l.id, belowId: topChild(l), rowId: l.id, where: 'into' };
  }
  if (frac < 0.5) return { parentId: l.parentId, belowId: l.id, rowId: l.id, where: 'above' };
  if (l.type === 'group' && !l.collapsed && childrenOf(layers, l.id).length > 0) {
    return { parentId: l.id, belowId: topChild(l), rowId: l.id, where: 'into' };
  }
  const sibs = childrenOf(layers, l.parentId).filter((c) => c.id !== draggedId);
  const below = sibs[sibs.indexOf(l) - 1];
  return { parentId: l.parentId, belowId: below?.id ?? null, rowId: l.id, where: 'below' };
}

/** Opacity (0–100 %) of the active layer: live while dragging, ONE undo step on release. */
function OpacityField({ doc, layer }: { doc: DocumentSession; layer: Layer }) {
  const t = useT();
  const ref = useRef<HTMLInputElement>(null);
  const before = useRef<ReturnType<DocumentSession['captureLayers']> | null>(null);
  useEffect(() => {
    const el = ref.current!;
    const commit = () => {
      if (!before.current) return;
      doc.commitLayers('Layer opacity', before.current);
      before.current = null;
    };
    el.addEventListener('change', commit);
    return () => {
      el.removeEventListener('change', commit);
      commit();
    };
  }, [doc, layer]);
  const pct = Math.round((layer.opacity / 255) * 100);
  const disabled = layer.type === 'background';
  return (
    <label className="slider-field layer-opacity">
      <span>{t('layer.opacityValue', { value: pct })}</span>
      <input
        ref={ref}
        type="range"
        min={0}
        max={100}
        value={pct}
        disabled={disabled}
        aria-label={t('layer.opacity')}
        onChange={(e) => {
          if (doc.recorder.active) return;
          before.current ??= doc.captureLayers();
          applyPatch(layer, { opacity: Math.round((Number(e.target.value) / 100) * 255) });
          doc.emitLayers();
        }}
      />
    </label>
  );
}

function BlendField({ doc, layer }: { doc: DocumentSession; layer: Layer }) {
  const t = useT();
  const disabled = layer.type === 'background' || layer.type === 'reference';
  return (
    <label className="layer-blend">
      <select
        aria-label={t('layer.blendMode')}
        title={t('layer.blendMode')}
        value={layer.blendMode}
        disabled={disabled}
        onChange={(e) => setLayerProps(doc, layer.id, { blendMode: e.target.value as BlendMode })}
      >
        {BLEND_MODES.map((m) => (
          <option key={m} value={m}>
            {t(`blend.${m}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Layer toolbar: new, duplicate, delete, merge down and the layer menu. */
function LayerTools() {
  const t = useT();
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const [menu, setMenu] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <div className="palette-tools layer-tools">
        <ActionButton id="layer.new" />
        <ActionButton id="layer.duplicate" />
        <ActionButton id="layer.delete" />
        <ActionButton id="layer.mergeDown" />
        <button
          ref={moreRef}
          type="button"
          className={`btn icon${menu ? ' active' : ''}`}
          aria-expanded={menu}
          aria-haspopup="dialog"
          aria-label={t('layer.more')}
          title={t('layer.more')}
          onClick={() => setMenu(!menu)}
        >
          <MoreIcon />
        </button>
      </div>
      {menu && (
        <Popover anchor={moreRef} label={t('layer.more')} onClose={() => setMenu(false)}>
          <div className="palette-menu" role="menu" onClick={() => setMenu(false)}>
            {MENU.map((id, i) =>
              id === '-' ? (
                <hr key={`sep${i}`} />
              ) : (
                <ActionButton key={id} id={id} className="menu-item">
                  <span className="menu-label">{t(getAction(id).label)}</span>
                </ActionButton>
              ),
            )}
          </div>
        </Popover>
      )}
    </>
  );
}

/** Opacity and blend mode of the active layer. */
function LayerProps({ only }: { only?: 'opacity' | 'blend' }) {
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const active = doc.activeLayer;
  return (
    <div className="layer-props">
      {only !== 'blend' && <OpacityField doc={doc} layer={active} />}
      {only !== 'opacity' && <BlendField doc={doc} layer={active} />}
    </div>
  );
}

/**
 * Panel header extra in the bottom dock: playback, frame controls and the layer opacity (the
 * layer tools and blend mode sit in the timeline's top-left corner).
 */
export function LayersHeader() {
  if (!isWideBottom(usePlacement())) return null;
  return (
    <span className="layer-controls tl-header-controls">
      <PlaybackControls />
      <FrameControls />
      <LayerProps only="opacity" />
    </span>
  );
}

/**
 * Layers panel: toolbar, the active layer's opacity and blend mode, and the layer list (top
 * first). Every row is finger-sized: tap selects, the eye and lock buttons toggle, the handle
 * drags to reorder (onto the middle of a group row = into the group). Every change is one undo
 * step. Layer names are user text: rendered as text only.
 */
export function LayersPanel() {
  const t = useT();
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const docs = useEditor((s) => s.docs);
  useSyncExternalStore(
    (cb) => docs.onChange(cb),
    () => docs.revision,
  );
  const bar = isWideBottom(usePlacement());
  const thumbVersion = useThumbnails();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollX, setScrollX] = useState(0);
  const [viewW, setViewW] = useState(0);
  useEffect(() => {
    const el = scrollRef.current!;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  // Left column (layer names, eye, lock): wide in the bottom dock, about half of a narrow panel.
  const leftW = bar ? 400 : Math.max(150, Math.min(300, Math.round(viewW * 0.5)));
  // Keep the active frame in view (scrub, playback, next/previous frame).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const visible = el.clientWidth - leftW;
    const x = doc.activeFrame * CELL_W;
    if (x < el.scrollLeft) el.scrollLeft = x;
    else if (x + CELL_W > el.scrollLeft + visible) el.scrollLeft = x + CELL_W - visible;
  }, [doc.activeFrame, leftW, doc]);
  const [drag, setDrag] = useState<{ id: string; target: DropTarget | null } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const offPixels = doc.onPixels((image) => thumbnails.invalidate(image));
    const all = () => {
      for (const c of doc.sprite.cels.values()) thumbnails.invalidate(c.image);
    };
    const offStructure = doc.onStructure(all);
    return () => {
      offPixels();
      offStructure();
    };
  }, [doc]);

  const layers = doc.sprite.layers;
  const rows = panelRows(layers);
  const active = doc.activeLayer;

  const select = (l: Layer) => {
    if (doc.activeLayerId === l.id) return;
    doc.pendingEdit?.commit();
    doc.activeLayerId = l.id;
    doc.emitChange();
  };

  const rowRects = () =>
    [...(listRef.current?.querySelectorAll<HTMLElement>('[data-layer-row]') ?? [])].map((el) =>
      el.getBoundingClientRect(),
    );

  const startDrag = (e: React.PointerEvent, l: Layer) => {
    if (l.type === 'background') return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    select(l);
    setDrag({ id: l.id, target: null });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    const target = dropTarget(layers, rows, rowRects(), e.clientY, drag.id);
    setDrag({ id: drag.id, target });
  };
  const endDrag = () => {
    if (!drag) return;
    const tg = drag.target;
    setDrag(null);
    if (tg) moveLayer(doc, drag.id, tg.parentId, tg.belowId);
  };

  const frames = doc.sprite.frames.length;
  const contentW = leftW + frames * CELL_W;
  const cellsW = Math.max(0, viewW - leftW);

  return (
    <div className={`layers-panel timeline-panel${bar ? ' bar' : ''}`}>
      {!bar && (
        <div className="tl-toolbar layer-controls">
          <PlaybackControls />
          <FrameControls />
          <LayerTools />
          <LayerProps />
        </div>
      )}
      <div
        ref={scrollRef}
        className="timeline"
        style={{ '--tl-left': `${leftW}px` } as React.CSSProperties}
        onScroll={(e) => {
          const x = e.currentTarget.scrollLeft;
          if (x !== scrollX) setScrollX(x);
        }}
      >
        <div className="tl-headrow" style={{ width: Math.max(contentW, viewW), height: HEAD_H }}>
          <div className="tl-corner">
            {bar && (
              <span className="layer-controls">
                <LayerTools />
                <LayerProps only="blend" />
              </span>
            )}
          </div>
          <div className="tl-head" style={{ width: cellsW }}>
            <FrameHeader
              doc={doc}
              scrollX={scrollX}
              revision={doc.revision}
              onScrollBy={(dx) => scrollRef.current?.scrollBy({ left: dx })}
            />
          </div>
        </div>
        <div
          ref={listRef}
          className={`layer-list${drag ? ' dragging' : ''}`}
          role="listbox"
          aria-label={t('panel.layers')}
        >
          {rows.map(({ layer: l, depth }) => {
            const image = thumbImage(doc, l);
            const tg = drag?.target?.rowId === l.id ? drag.target.where : null;
            const dim = !isShown(layers, l);
            return (
              <div key={l.id} className="tl-row" style={{ width: Math.max(contentW, viewW) }}>
                <div
                  data-layer-row
                  role="option"
                  aria-selected={l.id === active.id}
                  className={`layer-row${l.id === active.id ? ' active' : ''}${tg ? ` drop-${tg}` : ''}${
                    drag?.id === l.id ? ' dragged' : ''
                  }`}
                  style={{ paddingInlineStart: 2 + depth * 12 }}
                  onClick={() => select(l)}
                  onDoubleClick={() => {
                    select(l);
                    runAction('layer.properties');
                  }}
                >
                  <span
                    className={`layer-handle${l.type === 'background' ? ' disabled' : ''}`}
                    role="button"
                    tabIndex={-1}
                    aria-label={t('layer.drag', { name: l.name })}
                    onPointerDown={(e) => startDrag(e, l)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={() => setDrag(null)}
                  >
                    <DragHandleIcon />
                    {l.type !== 'group' && (
                      <span className="layer-thumb">
                        {image ? <LayerThumb image={image} /> : null}
                      </span>
                    )}
                  </span>
                  {l.type === 'group' ? (
                    <button
                      type="button"
                      className={`btn icon layer-chevron${l.collapsed ? ' collapsed' : ''}`}
                      aria-label={t(l.collapsed ? 'layer.expand' : 'layer.collapse', {
                        name: l.name,
                      })}
                      aria-expanded={!l.collapsed}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollapsed(doc, l.id, !l.collapsed);
                      }}
                    >
                      <ChevronDownIcon />
                    </button>
                  ) : null}
                  <span className={`layer-name${dim ? ' dim' : ''}`}>
                    <span className="layer-title">{l.name}</span>
                    {l.type !== 'normal' && (
                      <span className="layer-type">
                        {t(
                          l.type === 'group'
                            ? 'layer.typeGroup'
                            : l.type === 'reference'
                              ? 'layer.typeReference'
                              : 'layer.typeBackground',
                        )}
                        {l.type !== 'background' && l.opacity < 255
                          ? ` · ${Math.round((l.opacity / 255) * 100)}%`
                          : ''}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className={`btn icon${l.visible ? '' : ' off'}`}
                    aria-pressed={!l.visible}
                    aria-label={t(l.visible ? 'layer.hide' : 'layer.show', { name: l.name })}
                    title={t(l.visible ? 'layer.hide' : 'layer.show', { name: l.name })}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLayerProps(doc, l.id, { visible: !l.visible });
                    }}
                  >
                    {l.visible ? <EyeIcon /> : <EyeOffIcon />}
                  </button>
                  <button
                    type="button"
                    className={`btn icon${l.locked ? ' active' : ''}`}
                    aria-pressed={l.locked}
                    aria-label={t(l.locked ? 'layer.unlock' : 'layer.lock', { name: l.name })}
                    title={t(l.locked ? 'layer.unlock' : 'layer.lock', { name: l.name })}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLayerProps(doc, l.id, { locked: !l.locked });
                    }}
                  >
                    {l.locked ? <LockIcon /> : <UnlockIcon />}
                  </button>
                </div>
                <div className="tl-strip" style={{ width: cellsW }}>
                  <CelStrip
                    doc={doc}
                    layer={l}
                    scrollX={scrollX}
                    revision={doc.revision}
                    thumbs={thumbVersion}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
