import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Rgba } from '../../core/color';
import { dropIndexAt, paintSwatchGrid, swatchAt, type SwatchGridLayout } from '../color/colorPaint';

const GAP_CSS = 2;
const LONG_PRESS_MS = 400;
const MOVE_SLOP_CSS = 8;
const DOUBLE_TAP_MS = 350;

export interface SwatchGridProps {
  colors: readonly Rgba[];
  selected: readonly number[];
  /** Swatch to mark (the current color), -1 = none. */
  marked: number;
  /** CSS px per swatch (44 = touch size). */
  cellCss: number;
  label: string;
  /** Short tap / click / Enter. `secondary`: right click. */
  onPick(index: number, secondary: boolean): void;
  /** New selection (long-press, Ctrl/Shift+click, keyboard). */
  onSelect(indices: number[]): void;
  /** Drag of the selection ended before swatch `target` (0..count). */
  onMove(target: number): void;
  /** Double tap / double click. */
  onEdit(index: number): void;
}

interface Gesture {
  id: number;
  type: string;
  x: number;
  y: number;
  index: number;
  long: boolean;
  /** Was selected before the long-press (lifting without a drag deselects it). */
  wasSelected: boolean;
  dragging: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * Palette swatches drawn on ONE canvas (user colors are never themed; hundreds of swatches stay
 * cheap). Touch: tap = use color, long-press = select / deselect, long-press + drag = move the
 * selection. Mouse/pen: click, Ctrl/Shift+click to select, drag to move, right click =
 * secondary color. Keyboard: arrows move, Enter uses the color, Shift+arrows extend.
 */
export function SwatchGrid(p: SwatchGridProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [drop, setDrop] = useState(-1);
  const [focus, setFocus] = useState(-1);
  const g = useRef<Gesture | null>(null);
  const lastTap = useRef({ index: -1, time: 0 });
  const props = useRef(p);
  useEffect(() => {
    props.current = p;
  });

  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const layout = (): SwatchGridLayout => {
    // cellCss is the minimum cell: as many columns as fit, then the cells grow to fill the
    // whole width (no ragged empty band on the right).
    const min = Math.round(p.cellCss * dpr);
    const gap = Math.round(GAP_CSS * dpr);
    const w = Math.round(width * dpr);
    const cols = Math.max(1, Math.floor((w + gap) / (min + gap)));
    const cell = Math.max(min, Math.floor((w + gap) / cols) - gap);
    return { cell, gap, cols };
  };
  const l = layout();
  const rows = Math.max(1, Math.ceil(p.colors.length / l.cols));
  const heightCss = (rows * (l.cell + l.gap) - l.gap) / dpr;

  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    // While dragging swatches on touch, the panel must not scroll.
    const onTouchMove = (e: TouchEvent) => {
      if (g.current?.dragging || g.current?.long) e.preventDefault();
    };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    // A double tap needs two taps on the grid in a row: anything pressed elsewhere breaks it.
    const onAnyDown = (e: PointerEvent) => {
      if (e.target !== el) lastTap.current = { index: -1, time: 0 };
    };
    window.addEventListener('pointerdown', onAnyDown, true);
    return () => {
      ro.disconnect();
      el.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointerdown', onAnyDown, true);
    };
  }, []);

  const selKey = p.selected.join(',');
  const colorsKey = p.colors.join(',');
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || width <= 0) return;
    const w = Math.round(width * dpr);
    const h = Math.max(1, Math.round(heightCss * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    const sel = new Uint8Array(p.colors.length);
    for (const i of p.selected) if (i < sel.length) sel[i] = 1;
    paintSwatchGrid(img.data, w, h, l, p.colors, sel, p.marked, drop, 6 * dpr);
    ctx.putImageData(img, 0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, dpr, colorsKey, selKey, p.marked, drop, p.cellCss, heightCss]);

  const devicePos = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) * dpr, y: (e.clientY - r.top) * dpr };
  };

  const endGesture = () => {
    const cur = g.current;
    if (cur?.timer) clearTimeout(cur.timer);
    g.current = null;
    setDrop(-1);
  };

  return (
    <canvas
      ref={ref}
      className="swatch-grid"
      style={{ height: `${heightCss}px` }}
      role="listbox"
      aria-label={p.label}
      aria-multiselectable="true"
      tabIndex={0}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        const pos = devicePos(e);
        const index = swatchAt(l, p.colors.length, pos.x, pos.y);
        if (index < 0) return;
        if (e.button === 2) {
          p.onPick(index, true);
          return;
        }
        if (e.button !== 0) return;
        if (e.ctrlKey || e.metaKey) {
          p.onSelect(
            p.selected.includes(index)
              ? p.selected.filter((i) => i !== index)
              : [...p.selected, index],
          );
          return;
        }
        if (e.shiftKey && p.selected.length) {
          const a = p.selected[0]!;
          const [lo, hi] = a < index ? [a, index] : [index, a];
          p.onSelect(Array.from({ length: hi - lo + 1 }, (_, k) => lo + k));
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        const gesture: Gesture = {
          id: e.pointerId,
          type: e.pointerType,
          x: pos.x,
          y: pos.y,
          index,
          long: false,
          wasSelected: p.selected.includes(index),
          dragging: false,
          timer: null,
        };
        if (e.pointerType !== 'mouse') {
          gesture.timer = setTimeout(() => {
            const cur = g.current;
            if (!cur || cur.dragging) return;
            cur.long = true;
            const sel = props.current.selected;
            if (!sel.includes(cur.index)) props.current.onSelect([...sel, cur.index]);
            try {
              navigator.vibrate?.(10);
            } catch {
              // vibration may be blocked; selection is visible anyway
            }
          }, LONG_PRESS_MS);
        }
        g.current = gesture;
      }}
      onPointerMove={(e) => {
        const cur = g.current;
        if (!cur || cur.id !== e.pointerId) return;
        const pos = devicePos(e);
        const moved = Math.hypot(pos.x - cur.x, pos.y - cur.y) > MOVE_SLOP_CSS * dpr;
        if (!cur.dragging && moved) {
          if (cur.type === 'mouse' || cur.long) {
            cur.dragging = true;
            if (cur.timer) clearTimeout(cur.timer);
            if (!p.selected.includes(cur.index)) p.onSelect([cur.index]);
          } else {
            // A touch that moves before the long-press is a scroll, not a tap.
            endGesture();
            return;
          }
        }
        if (cur.dragging) setDrop(dropIndexAt(l, p.colors.length, pos.x, pos.y));
      }}
      onPointerUp={(e) => {
        const cur = g.current;
        if (!cur || cur.id !== e.pointerId) return;
        const pos = devicePos(e);
        if (cur.dragging) {
          p.onMove(dropIndexAt(l, p.colors.length, pos.x, pos.y));
        } else if (cur.long) {
          if (cur.wasSelected) p.onSelect(p.selected.filter((i) => i !== cur.index));
        } else {
          const now = performance.now();
          const dbl =
            lastTap.current.index === cur.index && now - lastTap.current.time < DOUBLE_TAP_MS;
          lastTap.current = dbl ? { index: -1, time: 0 } : { index: cur.index, time: now };
          p.onPick(cur.index, false);
          p.onSelect([cur.index]);
          setFocus(cur.index);
          if (dbl) p.onEdit(cur.index);
        }
        endGesture();
      }}
      onPointerCancel={endGesture}
      onKeyDown={(e: KeyboardEvent<HTMLCanvasElement>) => {
        const n = p.colors.length;
        if (n === 0) return;
        const cur = focus >= 0 && focus < n ? focus : (p.selected[0] ?? 0);
        const step: Record<string, number> = {
          ArrowLeft: -1,
          ArrowRight: 1,
          ArrowUp: -l.cols,
          ArrowDown: l.cols,
        };
        if (e.key in step) {
          const next = Math.max(0, Math.min(n - 1, cur + step[e.key]!));
          setFocus(next);
          p.onSelect(e.shiftKey ? [...p.selected, next] : [next]);
          e.preventDefault();
          e.stopPropagation();
        } else if (e.key === 'Enter' || e.key === ' ') {
          p.onPick(cur, false);
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    />
  );
}
