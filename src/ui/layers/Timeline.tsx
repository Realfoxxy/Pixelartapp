import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { PixelImage } from '../../core/image';
import { hasCels } from '../../core/layers';
import { getCel, type Layer, type Sprite } from '../../core/sprite';
import type { DocumentSession } from '../../state/documentSession';
import { useT } from '../../state/settingsStore';
import { moveCel, selectCel, setActiveFrame } from '../../state/timelineOps';
import { usePlayback } from '../../state/playbackController';
import { useAppUi } from '../appUiStore';
import { CHECK_DARK, CHECK_LIGHT } from '../color/colorPaint';
import { Popover } from '../Popover';
import { thumbnails } from './thumbnails';

/** One frame column (a 44 px touch target). */
export const CELL_W = 44;
/** Layer row height (left column and cel strip). */
export const ROW_H = 48;
/** Frame header: tag band + frame numbers and durations. */
export const HEAD_H = 44;
const TAG_BAND = 14;
const LONG_PRESS_MS = 450;
const SLOP = 8;
const DOUBLE_TAP_MS = 320;

/** Theme token (CSS variable) of an element, for chrome drawn on canvas. */
function token(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

/** Small canvases of thumbnail images (drawn scaled, nearest, onto cel strips). */
const thumbCache = new WeakMap<PixelImage, HTMLCanvasElement>();
function thumbCanvas(thumb: PixelImage): HTMLCanvasElement {
  let c = thumbCache.get(thumb);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = thumb.width;
  c.height = thumb.height;
  const ctx = c.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(thumb.width, thumb.height);
    img.data.set(
      new Uint8Array(thumb.pixels.buffer, thumb.pixels.byteOffset, thumb.pixels.byteLength),
    );
    ctx.putImageData(img, 0, 0);
  }
  thumbCache.set(thumb, c);
  return c;
}

/**
 * A 2D canvas filling its box at device resolution, redrawn when `token` or the size changes.
 * Only the visible window of a long timeline is drawn (the canvas never gets huge).
 */
function Canvas2D({
  draw,
  token: tok,
  className,
  children,
  ...rest
}: {
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number, el: HTMLCanvasElement) => void;
  token: string;
  className?: string;
  children?: ReactNode;
} & React.HTMLAttributes<HTMLCanvasElement>) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  const [size, setSize] = useState({ w: 0, h: 0, dpr: 1 });
  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() =>
      setSize({ w: el.clientWidth, h: el.clientHeight, dpr: window.devicePixelRatio || 1 }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    drawRef.current = draw;
    const el = ref.current;
    if (!el || size.w <= 0 || size.h <= 0) return;
    const W = Math.round(size.w * size.dpr);
    const H = Math.round(size.h * size.dpr);
    if (el.width !== W || el.height !== H) {
      el.width = W;
      el.height = H;
    }
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size.w, size.h);
    drawRef.current(ctx, size.w, size.h, el);
    // Redraw on content (token) or size changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tok, size]);
  return (
    <canvas ref={ref} className={className} {...rest}>
      {children}
    </canvas>
  );
}

/** First visible frame and pixel offset for a horizontal scroll position. */
const windowOf = (scrollX: number) => ({
  first: Math.floor(scrollX / CELL_W),
  offset: -(scrollX % CELL_W),
});

/** Packed RGBA (tag colors) as CSS. */
const css = (c: number) => `rgb(${c & 255} ${(c >>> 8) & 255} ${(c >>> 16) & 255})`;

/**
 * Frame header: tags (colored bands with their names) above the frame numbers and durations.
 * One finger swipes through the frames (scrub); a tap selects a frame; a long-press then drag
 * selects a range (Shift+click on desktop); a double tap opens the frame duration.
 */
export function FrameHeader({
  doc,
  scrollX,
  revision,
  onScrollBy,
}: {
  doc: DocumentSession;
  scrollX: number;
  revision: number;
  onScrollBy: (dx: number) => void;
}) {
  const t = useT();
  const sp = doc.sprite;
  const g = useRef({
    id: -1,
    x: 0,
    y: 0,
    anchor: 0,
    range: false,
    moved: false,
    timer: 0 as unknown as ReturnType<typeof setTimeout>,
    lastTap: 0,
    lastFrame: -1,
  });
  const frameAt = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.floor((e.clientX - r.left + scrollX) / CELL_W);
    return Math.max(0, Math.min(sp.frames.length - 1, f));
  };
  const sel = doc.frameSelection;
  const label = t('frame.header', {
    n: doc.activeFrame + 1,
    ms: sp.frames[doc.activeFrame]?.duration ?? 0,
  });
  return (
    <Canvas2D
      className="tl-head-canvas"
      role="slider"
      tabIndex={-1}
      aria-label={t('timeline.frames')}
      aria-valuemin={1}
      aria-valuemax={sp.frames.length}
      aria-valuenow={doc.activeFrame + 1}
      aria-valuetext={label}
      data-testid="frame-header"
      token={`${revision}:${scrollX}:${sel?.from}:${sel?.to}:${doc.activeFrame}`}
      draw={(ctx, w, h, el) => drawHeader(ctx, w, h, el, sp, doc, scrollX)}
      onPointerDown={(e) => {
        const s = g.current;
        if (s.id !== -1) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        s.id = e.pointerId;
        s.x = e.clientX;
        s.y = e.clientY;
        s.moved = false;
        s.range = false;
        const f = frameAt(e);
        s.anchor = f;
        usePlayback.getState().stop();
        if (e.shiftKey) {
          // Desktop: extend a range from the active frame.
          doc.frameSelection = { from: doc.activeFrame, to: f };
          s.range = true;
          doc.emitLayers();
          return;
        }
        clearTimeout(s.timer);
        s.timer = setTimeout(() => {
          // Long-press: range selection starts here.
          if (g.current.id === -1 || g.current.moved) return;
          s.range = true;
          doc.frameSelection = { from: s.anchor, to: s.anchor };
          setActiveFrame(doc, s.anchor);
          doc.emitLayers();
        }, LONG_PRESS_MS);
      }}
      onPointerMove={(e) => {
        const s = g.current;
        if (e.pointerId !== s.id) return;
        if (!s.moved && Math.abs(e.clientX - s.x) + Math.abs(e.clientY - s.y) < SLOP) return;
        s.moved = true;
        const f = frameAt(e);
        if (s.range) {
          doc.frameSelection = { from: s.anchor, to: f };
          doc.emitLayers();
          return;
        }
        clearTimeout(s.timer);
        // Scrub: the frame under the finger becomes the shown frame.
        doc.frameSelection = null;
        setActiveFrame(doc, f);
      }}
      onPointerUp={(e) => {
        const s = g.current;
        if (e.pointerId !== s.id) return;
        s.id = -1;
        clearTimeout(s.timer);
        if (s.moved || s.range) return;
        const f = frameAt(e);
        const now = e.timeStamp;
        const dt = now - s.lastTap;
        const double = dt > 0 && dt < DOUBLE_TAP_MS && s.lastFrame === f;
        s.lastTap = now;
        s.lastFrame = f;
        if (doc.frameSelection) {
          doc.frameSelection = null;
          doc.emitLayers();
        }
        setActiveFrame(doc, f);
        if (double) useAppUi.getState().openDialog('frameDuration');
      }}
      onPointerCancel={() => {
        g.current.id = -1;
        clearTimeout(g.current.timer);
      }}
      onWheel={(e) => onScrollBy(e.deltaX || e.deltaY)}
    />
  );
}

function drawHeader(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  el: Element,
  sp: Sprite,
  doc: DocumentSession,
  scrollX: number,
): void {
  const text = token(el, '--text', '#000');
  const dim = token(el, '--text-dim', '#666');
  const border = token(el, '--border', '#888');
  const accent = token(el, '--accent', '#08f');
  const { first, offset } = windowOf(scrollX);
  const sel = doc.frameSelection;
  const lo = sel ? Math.min(sel.from, sel.to) : -1;
  const hi = sel ? Math.max(sel.from, sel.to) : -1;
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; ; i++) {
    const f = first + i;
    const x = offset + i * CELL_W;
    if (f >= sp.frames.length || x > w) break;
    if (f >= lo && f <= hi) {
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = accent;
      ctx.fillRect(x, TAG_BAND, CELL_W, h - TAG_BAND);
      ctx.globalAlpha = 1;
    }
    if (f === doc.activeFrame) {
      ctx.fillStyle = accent;
      ctx.fillRect(x + 2, h - 4, CELL_W - 4, 3);
    }
    ctx.fillStyle = f === doc.activeFrame ? text : dim;
    ctx.font = `${f === doc.activeFrame ? '600 ' : ''}12px system-ui, sans-serif`;
    ctx.fillText(String(f + 1), x + CELL_W / 2, TAG_BAND + 9);
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillStyle = dim;
    ctx.fillText(`${sp.frames[f]!.duration}`, x + CELL_W / 2, TAG_BAND + 22);
    ctx.fillStyle = border;
    ctx.fillRect(x + CELL_W - 1, TAG_BAND, 1, h - TAG_BAND);
  }
  // Tags: colored bands (user colors, never themed) with their names.
  ctx.font = '600 10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  for (const tag of sp.tags) {
    const x0 = offset + (tag.from - first) * CELL_W;
    const x1 = offset + (tag.to + 1 - first) * CELL_W;
    if (x1 < 0 || x0 > w) continue;
    ctx.fillStyle = css(tag.color);
    ctx.fillRect(x0 + 1, 1, x1 - x0 - 2, TAG_BAND - 2);
    const lum =
      (tag.color & 255) * 0.3 +
      ((tag.color >>> 8) & 255) * 0.59 +
      ((tag.color >>> 16) & 255) * 0.11;
    ctx.fillStyle = lum > 140 ? '#000' : '#fff';
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 1, 0, x1 - x0 - 2, TAG_BAND);
    ctx.clip();
    ctx.fillText(tag.name, Math.max(x0 + 4, 4), TAG_BAND / 2);
    ctx.restore();
  }
}

/** Cels of one layer as a strip of thumbnails; empty cels are dots, linked cels are joined. */
export function CelStrip({
  doc,
  layer,
  scrollX,
  revision,
  thumbs,
}: {
  doc: DocumentSession;
  layer: Layer;
  scrollX: number;
  revision: number;
  thumbs: number;
}) {
  const t = useT();
  const sp = doc.sprite;
  const ref = useRef<HTMLDivElement>(null);
  const [drop, setDrop] = useState<{ frame: number; layerId: string; from: number } | null>(null);
  const dropAnchor = useRef<HTMLSpanElement>(null);
  const [dropPos, setDropPos] = useState({ x: 0, y: 0 });
  const g = useRef({
    id: -1,
    x: 0,
    y: 0,
    timer: 0 as unknown as ReturnType<typeof setTimeout>,
    drag: false,
    from: 0,
  });
  const cells = hasCels(layer);

  // While dragging a cel the strip must not scroll.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onMove = (e: TouchEvent) => {
      if (g.current.drag) e.preventDefault();
    };
    el.addEventListener('touchmove', onMove, { passive: false });
    return () => el.removeEventListener('touchmove', onMove);
  }, []);

  const frameAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(sp.frames.length - 1, Math.floor((clientX - r.left + scrollX) / CELL_W)),
    );
  };
  /** Layer row under a point (cels can be dropped on another layer). */
  const layerAt = (clientX: number, clientY: number): string | null => {
    const el = document.elementFromPoint(clientX, clientY)?.closest('[data-cel-strip]');
    return el?.getAttribute('data-cel-strip') ?? null;
  };

  return (
    <div className="tl-cells" ref={ref} data-cel-strip={layer.id}>
      <Canvas2D
        className="tl-cells-canvas"
        aria-label={t('timeline.cells', { name: layer.name })}
        token={`${revision}:${scrollX}:${thumbs}:${doc.activeFrame}:${doc.activeLayerId}`}
        draw={(ctx, w, h, el) => drawCels(ctx, w, h, el, sp, doc, layer, scrollX)}
        onPointerDown={(e) => {
          const s = g.current;
          if (s.id !== -1 || !cells) return;
          s.id = e.pointerId;
          s.x = e.clientX;
          s.y = e.clientY;
          s.drag = false;
          s.from = frameAt(e.clientX);
          clearTimeout(s.timer);
          const target = e.currentTarget;
          const pid = e.pointerId;
          if (!getCel(sp, layer.id, s.from)) return;
          s.timer = setTimeout(() => {
            // Long-press on a cel: drag it to another cell (move or copy).
            if (g.current.id !== pid) return;
            s.drag = true;
            try {
              target.setPointerCapture(pid);
            } catch {
              // pointer already gone
            }
            selectCel(doc, layer.id, s.from);
            navigator.vibrate?.(10);
          }, LONG_PRESS_MS);
        }}
        onPointerMove={(e) => {
          const s = g.current;
          if (e.pointerId !== s.id) return;
          if (!s.drag && Math.abs(e.clientX - s.x) + Math.abs(e.clientY - s.y) > SLOP) {
            // A pan of the strip (native scroll), not a tap.
            clearTimeout(s.timer);
            s.id = -1;
          }
        }}
        onPointerUp={(e) => {
          const s = g.current;
          if (e.pointerId !== s.id) return;
          s.id = -1;
          clearTimeout(s.timer);
          if (s.drag) {
            s.drag = false;
            const f = frameAt(e.clientX);
            const lid = layerAt(e.clientX, e.clientY) ?? layer.id;
            if (f === s.from && lid === layer.id) return;
            if (e.altKey || e.ctrlKey || e.metaKey) {
              moveCel(
                doc,
                { layerId: layer.id, frame: s.from },
                { layerId: lid, frame: f },
                e.altKey,
              );
              return;
            }
            // Touch: ask Move or Copy at the drop point.
            setDropPos({ x: e.clientX, y: e.clientY });
            setDrop({ frame: f, layerId: lid, from: s.from });
            return;
          }
          if (cells || layer.type === 'group') selectCel(doc, layer.id, frameAt(e.clientX));
        }}
        onPointerCancel={() => {
          g.current.id = -1;
          g.current.drag = false;
          clearTimeout(g.current.timer);
        }}
      />
      {drop && (
        <>
          <span
            ref={dropAnchor}
            className="tl-drop-anchor"
            style={{ position: 'fixed', left: dropPos.x, top: dropPos.y }}
          />
          <Popover
            anchor={dropAnchor}
            label={t('timeline.dropTitle')}
            onClose={() => setDrop(null)}
          >
            <button
              type="button"
              className="btn menu-item"
              onClick={() => {
                moveCel(
                  doc,
                  { layerId: layer.id, frame: drop.from },
                  { layerId: drop.layerId, frame: drop.frame },
                  false,
                );
                setDrop(null);
              }}
            >
              {t('timeline.moveHere')}
            </button>
            <button
              type="button"
              className="btn menu-item"
              onClick={() => {
                moveCel(
                  doc,
                  { layerId: layer.id, frame: drop.from },
                  { layerId: drop.layerId, frame: drop.frame },
                  true,
                );
                setDrop(null);
              }}
            >
              {t('timeline.copyHere')}
            </button>
            <button type="button" className="btn menu-item" onClick={() => setDrop(null)}>
              {t('common.cancel')}
            </button>
          </Popover>
        </>
      )}
    </div>
  );
}

function drawCels(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  el: Element,
  sp: Sprite,
  doc: DocumentSession,
  layer: Layer,
  scrollX: number,
): void {
  const accent = token(el, '--accent', '#08f');
  const border = token(el, '--border', '#888');
  const dim = token(el, '--text-dim', '#666');
  const { first, offset } = windowOf(scrollX);
  const sel = doc.frameSelection;
  const lo = sel ? Math.min(sel.from, sel.to) : -1;
  const hi = sel ? Math.max(sel.from, sel.to) : -1;
  const active = layer.id === doc.activeLayerId;
  // Images shared by several cels (linked), anywhere in the layer.
  const uses = new Map<PixelImage, number>();
  for (let f = 0; f < sp.frames.length; f++) {
    const c = getCel(sp, layer.id, f);
    if (c) uses.set(c.image, (uses.get(c.image) ?? 0) + 1);
  }
  const pad = 4;
  const box = Math.min(CELL_W, h) - pad * 2;
  for (let i = 0; ; i++) {
    const f = first + i;
    const x = offset + i * CELL_W;
    if (f >= sp.frames.length || x > w) break;
    if (active && f >= lo && f <= hi) {
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = accent;
      ctx.fillRect(x, 0, CELL_W, h);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = border;
    ctx.fillRect(x + CELL_W - 1, 0, 1, h);
    if (!hasCels(layer)) continue;
    const cel = getCel(sp, layer.id, f);
    const bx = x + (CELL_W - box) / 2;
    const by = (h - box) / 2;
    if (!cel) {
      // Empty cel: a small hollow dot (nothing stored).
      ctx.strokeStyle = dim;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x + CELL_W / 2, h / 2, 3, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Thumbnail over a checkerboard (user pixels: never themed).
      const k = 4;
      for (let yy = 0; yy < box; yy += k) {
        for (let xx = 0; xx < box; xx += k) {
          const v = ((xx / k) ^ (yy / k)) & 1 ? CHECK_DARK : CHECK_LIGHT;
          ctx.fillStyle = `rgb(${v} ${v} ${v})`;
          ctx.fillRect(bx + xx, by + yy, Math.min(k, box - xx), Math.min(k, box - yy));
        }
      }
      const { thumb } = thumbnails.get(cel.image);
      if (thumb) {
        const s = Math.min(box / thumb.width, box / thumb.height);
        const tw = thumb.width * s;
        const th = thumb.height * s;
        ctx.drawImage(thumbCanvas(thumb), bx + (box - tw) / 2, by + (box - th) / 2, tw, th);
      }
      // Linked: a bar under cels that share one image, joined across neighbours.
      if ((uses.get(cel.image) ?? 0) > 1) {
        const next = getCel(sp, layer.id, f + 1);
        const prev = getCel(sp, layer.id, f - 1);
        ctx.fillStyle = accent;
        const x0 = prev?.image === cel.image ? x : bx;
        const x1 = next?.image === cel.image ? x + CELL_W : bx + box;
        ctx.fillRect(x0, h - 5, x1 - x0, 3);
        ctx.beginPath();
        ctx.arc(bx + box - 3, by + 3, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (active && f === doc.activeFrame) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, 1, CELL_W - 3, h - 2);
    }
  }
}
