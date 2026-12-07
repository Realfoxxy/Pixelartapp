import { useEffect, useRef, useState } from 'react';
import { compositeFrame } from '../../core/composite';
import { useEditor } from '../../state/editorStore';
import { useT } from '../../state/settingsStore';
import { PlaybackControls } from './TimelineControls';

/**
 * Animation preview: the exported image of the shown frame (reference layers excluded), at the
 * largest integer zoom that fits, nearest neighbour. Follows playback and the active frame;
 * repaints at most once per animation frame. A 2D canvas is only written to (never read back).
 */
export function PreviewPanel() {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let raf = 0;
    const paint = () => {
      raf = 0;
      const c = canvas.current;
      if (!c) return;
      const sp = doc.sprite;
      const img = compositeFrame(sp, doc.activeFrame);
      if (c.width !== sp.width || c.height !== sp.height) {
        c.width = sp.width;
        c.height = sp.height;
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const data = ctx.createImageData(sp.width, sp.height);
      data.data.set(new Uint8Array(img.pixels.buffer));
      ctx.putImageData(data, 0, 0);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(paint);
    };
    paint();
    const offs = [doc.onPixels(schedule), doc.onLayers(schedule), doc.onStructure(schedule)];
    return () => {
      if (raf) cancelAnimationFrame(raf);
      for (const off of offs) off();
    };
  }, [doc]);

  const sp = doc.sprite;
  const zoom = Math.max(1, Math.floor(Math.min(size.w / sp.width, size.h / sp.height)) || 1);
  return (
    <div className="preview-panel">
      <div className="preview-box" ref={box}>
        <canvas
          ref={canvas}
          className="preview-canvas"
          aria-label={t('panel.preview')}
          style={{ width: sp.width * zoom, height: sp.height * zoom }}
        />
      </div>
      <PlaybackControls />
    </div>
  );
}
