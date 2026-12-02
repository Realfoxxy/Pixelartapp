import { useEffect, useRef, useState } from 'react';
import {
  PointerController,
  type PointerHost,
  type StrokeVariant,
} from '../input/pointerController';
import {
  deviceScale,
  deviceToSprite,
  fitView,
  GRID_MIN_ZOOM,
  stepZoom,
  zoomAt,
  zoomAtCenter,
} from '../render/viewMath';
import { WebGLViewport } from '../render/webglViewport';
import { useEditor } from '../state/editorStore';
import { useSettings, useT } from '../state/settingsStore';
import { createBrushTool } from '../tools/brushTool';
import { createEyedropperTool } from '../tools/eyedropperTool';
import type { LineInfo, Tool, ToolId } from '../tools/tool';
import { pickColor } from '../core/pick';

/** Duration of the highlight shown when hold-to-straighten snaps. */
const SNAP_FLASH_MS = 350;

const tools: Record<ToolId, Tool> = {
  pencil: createBrushTool('pencil'),
  eraser: createBrushTool('eraser'),
  eyedropper: createEyedropperTool(),
};

export function CanvasView() {
  const t = useT();
  const session = useEditor((s) => s.session);
  const setViewport = useEditor((s) => s.setViewport);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;
    let renderer: WebGLViewport;
    try {
      renderer = new WebGLViewport(canvas);
    } catch {
      setError(t('error.webgl'));
      return;
    }
    const view = session.view;
    const sprite = session.sprite;
    const bindLayers = () => {
      const cel = session.activeCel;
      const layer = sprite.layers.find((l) => l.id === cel.layerId)!;
      renderer.setLayers(sprite.width, sprite.height, [
        { image: cel.image, visible: layer.visible, opacity: layer.opacity },
      ]);
    };
    bindLayers();

    let dpr = window.devicePixelRatio || 1;
    let rectLeft = 0;
    let rectTop = 0;
    let frame = 0;
    let lastZoom = view.zoom;
    let activeTool: Tool | null = null;
    let hoverVisible = false;
    let hoverX = 0;
    let hoverY = 0;
    const sp = { x: 0, y: 0 };
    const line: LineInfo = { x0: 0, y0: 0, x1: 0, y1: 0 };
    let flashUntil = 0;

    /** Fades the snap highlight; it follows the line's end point while it lasts. */
    const updateFlash = () => {
      const hl = renderer.lineHighlight;
      if (!flashUntil) return;
      const left = flashUntil - performance.now();
      if (left > 0 && activeTool?.lineInfo?.(line)) {
        hl.x0 = line.x0;
        hl.y0 = line.y0;
        hl.x1 = line.x1;
        hl.y1 = line.y1;
        hl.strength = left / SNAP_FLASH_MS;
        requestDraw();
      } else {
        flashUntil = 0;
        hl.strength = 0;
      }
    };

    const draw = () => {
      frame = 0;
      const scale = deviceScale(view.zoom, dpr);
      renderer.scale = scale;
      renderer.panX = view.panX;
      renderer.panY = view.panY;
      renderer.grid = useSettings.getState().gridVisible && view.zoom >= GRID_MIN_ZOOM;
      updateFlash();
      // Checker squares are whole sprite pixels (>= 8 CSS px), so they line up with the grid.
      renderer.checkerSize = Math.ceil((8 * dpr) / scale) * scale;
      renderer.draw();
    };
    const requestDraw = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    renderer.onRestored = requestDraw;

    const setView = (zoom: number, panX: number, panY: number) => {
      view.zoom = zoom;
      view.panX = panX;
      view.panY = panY;
      requestDraw();
      if (zoom !== lastZoom) {
        lastZoom = zoom;
        session.emitChange();
      }
    };
    const fit = () => {
      fitView(view, sprite.width, sprite.height, canvas.width, canvas.height, dpr);
      view.initialized = true;
      lastZoom = view.zoom;
      requestDraw();
      session.emitChange();
    };
    const zoomStepAt = (dir: number, ax: number, ay: number) => {
      zoomAt(view, stepZoom(view.zoom, dir), ax, ay, dpr);
      setView(view.zoom, view.panX, view.panY);
    };
    // The pointer controller is created below; setPanKey only runs after this effect.
    let panCtl: PointerController | null = null;
    setViewport({
      fit,
      zoomStep: (dir) => zoomStepAt(dir, canvas.width / 2, canvas.height / 2),
      zoomTo: (zoom) => {
        zoomAtCenter(view, zoom, canvas.width, canvas.height, dpr);
        setView(view.zoom, view.panX, view.panY);
      },
      setPanKey: (down) => {
        if (panCtl) panCtl.spaceDown = down;
      },
    });

    const updateCursor = (devX: number, devY: number) => {
      const st = useEditor.getState();
      deviceToSprite(view, devX, devY, dpr, sp);
      renderer.cursor = tools[st.tool].preview(sp.x, sp.y, st.brushSize, st.brushShape);
      requestDraw();
    };

    const host: PointerHost = {
      get dpr() {
        return dpr;
      },
      clientToDevice(cx, cy, out) {
        out.x = (cx - rectLeft) * dpr;
        out.y = (cy - rectTop) * dpr;
      },
      getView: () => view,
      setView,
      beginStroke(devX, devY, variant: StrokeVariant, shift) {
        const st = useEditor.getState();
        activeTool = variant === 'erase' ? tools.eraser : tools[st.tool];
        deviceToSprite(view, devX, devY, dpr, sp);
        // Shift+click: straight line from the end of this document's previous stroke.
        const lineFrom = shift && activeTool.straighten ? session.lastStrokePoint : null;
        activeTool.down(
          {
            session,
            color: variant === 'secondary' ? st.secondary : st.primary,
            brushSize: st.brushSize,
            brushShape: st.brushShape,
            mask: session.selection.mask,
            lineFrom,
            onPickColor: variant === 'secondary' ? st.setSecondary : st.setPrimary,
          },
          sp.x,
          sp.y,
        );
      },
      moveStroke(devX, devY) {
        deviceToSprite(view, devX, devY, dpr, sp);
        activeTool?.move(sp.x, sp.y);
      },
      endStroke() {
        activeTool?.up();
        activeTool = null;
      },
      cancelStroke() {
        activeTool?.cancel();
        activeTool = null;
      },
      holdDelayMs() {
        const s = useSettings.getState();
        return s.holdToStraighten ? s.holdDelayMs : 0;
      },
      straighten() {
        if (!activeTool?.straighten?.()) return false;
        renderer.lineHighlight.radius = useEditor.getState().brushSize / 2 + 0.25;
        flashUntil = performance.now() + SNAP_FLASH_MS;
        requestDraw();
        try {
          navigator.vibrate?.(12); // short haptic tick on Android
        } catch {
          // vibrate may be blocked by permissions policy; the highlight is enough
        }
        return true;
      },
      hover(devX, devY, visible) {
        hoverVisible = visible;
        hoverX = devX;
        hoverY = devY;
        if (visible) updateCursor(devX, devY);
        else if (renderer.cursor) {
          renderer.cursor = null;
          requestDraw();
        }
      },
      pick(devX, devY) {
        deviceToSprite(view, devX, devY, dpr, sp);
        const c = pickColor(session.sprite, session.activeFrame, sp.x, sp.y);
        if (c !== null) useEditor.getState().setPrimary(c);
      },
      undo: () => session.undo(),
      redo: () => session.redo(),
    };
    const pc = new PointerController(host);
    panCtl = pc;

    const measure = () => {
      dpr = window.devicePixelRatio || 1;
      const r = wrap.getBoundingClientRect();
      rectLeft = r.left;
      rectTop = r.top;
      const oldW = canvas.width;
      const oldH = canvas.height;
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      if (!view.initialized) fit();
      else {
        // Panel resize/move or rotation: keep the sprite point at the canvas centre in place.
        view.panX += Math.round((canvas.width - oldW) / 2);
        view.panY += Math.round((canvas.height - oldH) / 2);
      }
      // Resizing cleared the canvas: redraw now (ResizeObserver runs before paint), not on
      // the next frame, so live panel resizing never flashes an empty canvas.
      if (frame) cancelAnimationFrame(frame);
      draw();
    };
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    measure();

    // Canvas Size (and later layer/frame edits) replace cels: rebuild textures and refit.
    const offStructure = session.onStructure(() => {
      activeTool?.cancel();
      activeTool = null;
      bindLayers();
      fit();
    });
    const offPixels = session.onPixels((image, rect) => {
      renderer.invalidate(image, rect);
      requestDraw();
    });

    const onDown = (e: PointerEvent) => {
      const r = wrap.getBoundingClientRect();
      rectLeft = r.left;
      rectTop = r.top;
      if (pc.down(e)) canvas.setPointerCapture(e.pointerId);
      if (e.pointerType !== 'touch') e.preventDefault();
    };
    const onMove = (e: PointerEvent) => pc.move(e);
    const onUp = (e: PointerEvent) => {
      pc.up(e);
      if (hoverVisible) updateCursor((e.clientX - rectLeft) * dpr, (e.clientY - rectTop) * dpr);
    };
    const onCancel = (e: PointerEvent) => pc.cancel(e);
    const onLeave = () => pc.leave();
    const onContext = (e: Event) => e.preventDefault();
    let wheelAcc = 0;
    let wheelBrush = false;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault(); // never scroll or zoom the page (Ctrl+wheel is browser zoom)
      // Ctrl (Cmd on macOS) + wheel = brush size; plain wheel = zoom. One notch = one step.
      const brush = e.ctrlKey || e.metaKey;
      if (brush !== wheelBrush) {
        wheelBrush = brush;
        wheelAcc = 0;
      }
      wheelAcc += e.deltaMode === 0 ? e.deltaY : e.deltaY * 40;
      if (Math.abs(wheelAcc) < 40) return;
      const dir = wheelAcc < 0 ? 1 : -1;
      wheelAcc = 0;
      if (brush) useEditor.getState().stepBrushSize(dir);
      else zoomStepAt(dir, (e.clientX - rectLeft) * dpr, (e.clientY - rectTop) * dpr);
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('contextmenu', onContext);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    const unsubSettings = useSettings.subscribe((s, prev) => {
      if (s.gridVisible !== prev.gridVisible) requestDraw();
    });
    const unsubTool = useEditor.subscribe((s, prev) => {
      if (
        hoverVisible &&
        (s.tool !== prev.tool || s.brushSize !== prev.brushSize || s.brushShape !== prev.brushShape)
      ) {
        updateCursor(hoverX, hoverY);
      }
    });

    return () => {
      activeTool?.cancel();
      pc.dispose();
      unsubTool();
      unsubSettings();
      setViewport(null);
      offPixels();
      offStructure();
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('contextmenu', onContext);
      canvas.removeEventListener('wheel', onWheel);
      renderer.dispose();
    };
    // t is only used for the error message; re-creating the renderer on language change is not wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, setViewport]);

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} className="canvas" />
      {error && <p className="canvas-error">{error}</p>}
    </div>
  );
}
