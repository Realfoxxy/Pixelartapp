import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

/** Paints exact RGBA bytes into `data` (w × h device pixels; dpr = device px per CSS px). */
export type Painter = (data: Uint8ClampedArray, w: number, h: number, dpr: number) => void;

/**
 * A 2D canvas filling its parent, painted pixel by pixel at device resolution. Used for every
 * UI element that shows a user color: browsers' forced dark mode recolors CSS backgrounds but
 * never canvas content. Repaints only when `token` changes or the device-pixel size changes
 * (ResizeObserver); the ImageData buffer is reused while the size stays the same.
 */
export function PaintCanvas({
  paint,
  token,
  className,
  alpha = false,
}: {
  paint: Painter;
  /** True: pixels with alpha 0 show the (themed) element behind the canvas. */
  alpha?: boolean;
  /** Changes whenever the painted content changes (e.g. the color or hue). */
  token: string | number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const paintRef = useRef(paint);
  const alphaRef = useRef(alpha);
  const st = useRef<{ img: ImageData | null; w: number; h: number }>({ img: null, w: 0, h: 0 });

  const draw = useCallback(() => {
    const canvas = ref.current;
    const s = st.current;
    if (!canvas || s.w <= 0 || s.h <= 0) return;
    const ctx = canvas.getContext('2d', { alpha: alphaRef.current });
    if (!ctx) return;
    if (canvas.width !== s.w || canvas.height !== s.h) {
      canvas.width = s.w;
      canvas.height = s.h;
    }
    if (!s.img || s.img.width !== s.w || s.img.height !== s.h) {
      s.img = ctx.createImageData(s.w, s.h);
    }
    paintRef.current(s.img.data, s.w, s.h, s.w / Math.max(1, canvas.clientWidth));
    ctx.putImageData(s.img, 0, 0);
  }, []);

  useLayoutEffect(() => {
    paintRef.current = paint;
    draw();
    // Repaint on content change only; `paint` is a fresh closure on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    const canvas = ref.current!;
    const s = st.current;
    const measure = (devW?: number, devH?: number) => {
      const dpr = window.devicePixelRatio || 1;
      const w = devW ?? Math.round(canvas.clientWidth * dpr);
      const h = devH ?? Math.round(canvas.clientHeight * dpr);
      if (w === s.w && h === s.h) return;
      s.w = w;
      s.h = h;
      draw();
    };
    measure();
    const ro = new ResizeObserver((entries) => {
      const dev = entries[0]?.devicePixelContentBoxSize?.[0];
      measure(dev?.inlineSize, dev?.blockSize);
    });
    try {
      // Exact device pixels, and fires on devicePixelRatio changes (zoom, moving screens).
      ro.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      ro.observe(canvas);
    }
    return () => ro.disconnect();
  }, [draw]);

  return <canvas ref={ref} className={`paint-canvas${className ? ` ${className}` : ''}`} />;
}
