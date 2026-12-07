import type { PixelImage } from '../core/image';
import { useEffect, useRef, useState } from 'react';
import {
  PointerController,
  type PointerHost,
  type StrokeVariant,
} from '../input/pointerController';
import { WheelAccumulator, wheelAction } from '../input/wheel';
import {
  deviceScale,
  deviceToSprite,
  fitView,
  GRID_MIN_ZOOM,
  stepZoom,
  zoomAt,
  zoomAtCenter,
} from '../render/viewMath';
import { compositePlan, referenceOverlays } from '../core/composite';
import { onionFrames } from '../core/playback';
import { activeTag } from '../state/timelineOps';
import { isLockedDeep } from '../core/layers';
import type { LayerState } from '../commands/layerCommand';
import { WebGLViewport } from '../render/webglViewport';
import { useEditor } from '../state/editorStore';
import { stepActiveToolSize, toolOptionsOf } from '../state/toolState';
import { useSettings, useT } from '../state/settingsStore';
import { translate } from '../i18n';
import { sampleColor } from '../tools/eyedropperTool';
import { createTools } from '../tools/index';
import {
  clearOverlay,
  createOverlay,
  type LineInfo,
  type PreviewOptions,
  type Tool,
  type ToolContext,
  type ToolId,
  type ViewControl,
} from '../tools/tool';
import { runFill, runSelectMask } from '../workers/paintClient';
import { floatOverlays } from '../state/floating';

/** Marching-ants step interval (ms): slow enough to cost almost nothing. */
const ANT_STEP_MS = 160;

/** Quick mask overlay opacity (0–255): the image stays visible under the red. */
const QUICK_MASK_OPACITY = 120;
import { showToast } from './toastStore';
import { SelectionMiniBar } from './SelectionMiniBar';

/** Duration of the highlight shown when hold-to-straighten snaps. */
const SNAP_FLASH_MS = 350;
/** Grab radius of curve / polygon handles in CSS px (a comfortable touch target). */
const HANDLE_GRAB_CSS_PX = 22;

/** Tools that change pixels of the active layer (refused on locked, hidden, group layers). */
const EDITING_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'pencil',
  'eraser',
  'line',
  'curve',
  'rectangle',
  'ellipse',
  'contour',
  'polygon',
  'bucket',
  'spray',
  'move',
]);

/** Tools whose color counts as "used" (recent colors). */
const PAINTING_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'pencil',
  'line',
  'curve',
  'rectangle',
  'ellipse',
  'contour',
  'polygon',
  'bucket',
  'spray',
]);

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
    const tools = createTools(() => session);
    const overlay = createOverlay();
    /** The tool holding an uncommitted shape (Curve, Polygon), if any. */
    const pendingTool = (): Tool | null => {
      for (const t of Object.values(tools)) if (t.pending?.()) return t;
      return null;
    };
    let shownSelection = session.selection;
    /** Mask the renderer shows: a tool's live selection shape, or the selection. */
    let shownMask: Uint8Array | null = null;
    let shownSerial = -1;
    const bindLayers = () => {
      // The composite is exactly the export; reference layers are view-only overlays. Onion
      // skin: neighbouring frames composited on their own, drawn faded under the current one.
      const frame = session.activeFrame;
      const plan = compositePlan(sprite, frame, floatOverlays(session));
      const o = session.onion;
      const onion = session.playing
        ? []
        : onionFrames(sprite, frame, o, activeTag(session)).map((f) => ({
            plan: compositePlan(sprite, f.frame),
            opacity: f.opacity,
            tint: o.tint ? (f.distance < 0 ? ('past' as const) : ('future' as const)) : null,
          }));
      // Every cel image stays on the GPU (playback and frame switches never re-upload).
      const retain = new Set<PixelImage>();
      for (const c of sprite.cels.values()) retain.add(c.image);
      // Quick mask: the painted mask as a half-transparent red overlay (drawn by the renderer).
      const refs = referenceOverlays(sprite);
      const q = session.quickMask;
      if (q) {
        refs.push({
          ref: { image: q.image, x: 0, y: 0, scale: 1, smooth: false },
          opacity: QUICK_MASK_OPACITY,
          layerId: '',
          below: false,
        });
      }
      renderer.setScene(sprite.width, sprite.height, plan, refs, onion, retain);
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
    /** Dragging a reference layer (editing tools move it instead of drawing). */
    let refDrag: { before: LayerState; sx: number; sy: number; x0: number; y0: number } | null =
      null;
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
      clearOverlay(overlay);
      (activeTool ?? pendingTool())?.overlay?.(overlay);
      renderer.overlay = overlay;
      const wantMask = overlay.selPreview ?? (session.quickMask ? null : shownSelection.mask);
      const serial = overlay.selPreview ? overlay.selPreviewSerial : -1;
      if (wantMask !== shownMask || serial !== shownSerial) {
        shownMask = wantMask;
        shownSerial = serial;
        renderer.setSelection(wantMask);
      }
      renderer.px = dpr;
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
      readComposite: () => renderer.readComposite(),
      compositePasses: () => renderer.compositePasses,
    });

    const previewOpts: PreviewOptions = {
      brushSize: 1,
      brushShape: 'square',
      brushAngle: 0,
      sprayRadius: 1,
    };
    const updateCursor = (devX: number, devY: number) => {
      const st = useEditor.getState();
      const o = toolOptionsOf(st.tool);
      deviceToSprite(view, devX, devY, dpr, sp);
      previewOpts.brushSize = o.brushSize;
      previewOpts.brushShape = o.brushShape;
      previewOpts.brushAngle = o.brushAngle;
      previewOpts.sprayRadius = o.sprayRadius;
      renderer.cursor = tools[st.tool].preview(sp.x, sp.y, previewOpts);
      requestDraw();
    };

    const viewControl: ViewControl = {
      get dpr() {
        return dpr;
      },
      getView: () => view,
      setView: (zoom, panX, panY) => setView(zoom, panX, panY),
      zoomAt: (zoom, ax, ay) => {
        zoomAt(view, zoom, ax, ay, dpr);
        setView(view.zoom, view.panX, view.panY);
      },
    };

    // Spray keeps painting while the pointer holds still: tick the active tool every frame.
    let tickFrame = 0;
    let tickLast = 0;
    const tickLoop = (now: number) => {
      tickFrame = 0;
      if (!activeTool?.tick) return;
      activeTool.tick(Math.max(0, now - tickLast));
      tickLast = now;
      tickFrame = requestAnimationFrame(tickLoop);
    };
    const stopTicks = () => {
      if (tickFrame) cancelAnimationFrame(tickFrame);
      tickFrame = 0;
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
        const tool = variant === 'erase' ? tools.eraser : tools[st.tool];
        if (EDITING_TOOLS.has(tool.id)) {
          const block = session.drawBlock;
          const layer = session.activeLayer;
          if (block === 'reference' && layer.reference && !isLockedDeep(sprite.layers, layer)) {
            // Editing tools move a reference layer (it is never drawn on).
            deviceToSprite(view, devX, devY, dpr, sp);
            refDrag = {
              before: session.captureLayers(),
              sx: sp.x,
              sy: sp.y,
              x0: layer.reference.x,
              y0: layer.reference.y,
            };
            return;
          }
          if (block) {
            const lang = useSettings.getState().uiLanguage;
            showToast(translate(lang, `layer.block.${block === 'reference' ? 'locked' : block}`));
            return;
          }
        }
        // Another tool's pending shape (e.g. pen eraser button during a curve) is committed.
        const pending = pendingTool();
        if (pending && pending !== tool) pending.commit?.();
        activeTool = tool;
        deviceToSprite(view, devX, devY, dpr, sp);
        // Shift+click: straight line from the end of this document's previous stroke.
        const lineFrom = shift && tool.straighten ? session.lastStrokePoint : null;
        const ctx: ToolContext = {
          session,
          color: variant === 'secondary' ? st.secondary : st.primary,
          variant: variant === 'secondary' ? 'secondary' : 'primary',
          brushSize: toolOptionsOf(st.tool).brushSize,
          brushShape: toolOptionsOf(st.tool).brushShape,
          options: toolOptionsOf(st.tool),
          mask: session.quickMask ? null : session.selection.mask,
          lineFrom,
          onPickColor: variant === 'secondary' ? st.setSecondary : st.setPrimary,
          backgroundColor: st.secondary,
          handleRadius: (HANDLE_GRAB_CSS_PX * dpr) / deviceScale(view.zoom, dpr),
          view: viewControl,
          runFill,
          runSelectMask,
          batchMoves: true,
        };
        tool.down(ctx, sp.x, sp.y, devX, devY);
        if (variant !== 'erase' && PAINTING_TOOLS.has(tool.id)) {
          useSettings.getState().addRecentColor(session.constrainColor(ctx.color));
        }
        if (tool.tick) {
          tickLast = performance.now();
          if (!tickFrame) tickFrame = requestAnimationFrame(tickLoop);
        }
        requestDraw();
      },
      moveStroke(devX, devY) {
        deviceToSprite(view, devX, devY, dpr, sp);
        const ref = refDrag && session.activeLayer.reference;
        if (refDrag && ref) {
          ref.x = refDrag.x0 + sp.x - refDrag.sx;
          ref.y = refDrag.y0 + sp.y - refDrag.sy;
          session.emitLayers();
          return;
        }
        activeTool?.move(sp.x, sp.y, devX, devY);
        if (activeTool?.overlay) requestDraw();
      },
      endStroke() {
        stopTicks();
        if (refDrag) {
          session.commitLayers('Move reference', refDrag.before);
          refDrag = null;
        }
        activeTool?.up();
        activeTool = null;
        requestDraw();
      },
      cancelStroke() {
        stopTicks();
        if (refDrag) {
          // Back to where it was; no undo step.
          const ref = session.activeLayer.reference;
          if (ref) {
            ref.x = refDrag.x0;
            ref.y = refDrag.y0;
            session.emitLayers();
          }
          refDrag = null;
        }
        activeTool?.cancel();
        activeTool = null;
        requestDraw();
      },
      holdDelayMs() {
        const s = useSettings.getState();
        return s.holdToStraighten ? s.holdDelayMs : 0;
      },
      straighten() {
        if (!activeTool?.straighten?.()) return false;
        renderer.lineHighlight.radius = toolOptionsOf().brushSize / 2 + 0.25;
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
        const mode = toolOptionsOf('eyedropper').eyedropperSample;
        const c = sampleColor(session, sp.x, sp.y, mode);
        if (c !== null) useEditor.getState().setPrimary(c);
      },
      longPressAllowed: () => {
        const id = useEditor.getState().tool;
        return id !== 'spray' && id !== 'hand' && id !== 'zoom';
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

    // Canvas Size, color modes and palette edits replace or re-render cels: rebuild textures;
    // refit only when the size changed.
    let shownW = sprite.width;
    let shownH = sprite.height;
    const offStructure = session.onStructure(() => {
      activeTool?.cancel();
      activeTool = null;
      bindLayers();
      renderer.invalidateAll();
      shownSelection = session.selection;
      shownMask = null;
      shownSerial = -2; // re-upload (the sprite size may have changed)
      if (sprite.width !== shownW || sprite.height !== shownH) {
        shownW = sprite.width;
        shownH = sprite.height;
        fit();
      } else requestDraw();
    });
    // Layer changes (order, properties, cels): new scene, textures kept per image.
    const offLayers = session.onLayers(() => {
      bindLayers();
      requestDraw();
    });
    // Marching ants: the outline's dashes advance a little ~6 times a second while a selection
    // exists; paused while drawing, playing or when the page is hidden (battery).
    let antTimer = 0;
    const tickAnts = () => {
      if (document.hidden || session.playing || activeTool) return;
      renderer.antPhase = (renderer.antPhase + 1) % 8;
      requestDraw();
    };
    const updateAnts = () => {
      const want = shownSelection.mask !== null && !session.quickMask;
      if (want && !antTimer) antTimer = window.setInterval(tickAnts, ANT_STEP_MS);
      else if (!want && antTimer) {
        window.clearInterval(antTimer);
        antTimer = 0;
      }
    };
    // Selection changes (select tool, undo/redo, select all) update the outline.
    const offChange = session.onChange(() => {
      shownSelection = session.selection;
      updateAnts();
      requestDraw(); // pending shapes committed or cancelled: handles change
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
    const onMove = (e: PointerEvent) => {
      pc.move(e);
      // Shape tools redraw once per event, not once per coalesced sample.
      activeTool?.flush?.();
    };
    const onUp = (e: PointerEvent) => {
      pc.up(e);
      if (hoverVisible) updateCursor((e.clientX - rectLeft) * dpr, (e.clientY - rectTop) * dpr);
    };
    const onCancel = (e: PointerEvent) => pc.cancel(e);
    const onLeave = () => pc.leave();
    const onContext = (e: Event) => e.preventDefault();
    const wheel = new WheelAccumulator();
    // Alt+wheel used: the Alt release must not focus the browser menu bar (Windows/Firefox).
    let altUpArmed = false;
    const onAltUp = (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return;
      e.preventDefault();
      disarmAltUp();
    };
    const disarmAltUp = () => {
      if (!altUpArmed) return;
      altUpArmed = false;
      window.removeEventListener('keyup', onAltUp, true);
      window.removeEventListener('blur', disarmAltUp);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault(); // never scroll, zoom or navigate the page
      // Plain and Ctrl/Cmd wheel (= trackpad pinch) zoom; Alt+wheel changes the active tool's
      // size. Holding Alt shows the temporary eyedropper: the tool active before Alt gets the
      // new size (sizeTool), and a wheel never picks a color.
      const dir = wheel.feed(e);
      if (e.altKey && !altUpArmed) {
        altUpArmed = true;
        window.addEventListener('keyup', onAltUp, true);
        window.addEventListener('blur', disarmAltUp);
      }
      if (dir === 0) return;
      if (wheelAction(e) === 'brush') stepActiveToolSize(dir, e.altKey);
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
      // Switching tools commits a pending Curve / Polygon (like finishing it).
      if (s.tool !== prev.tool) pendingTool()?.commit?.();
      // Leaving the Transform tool applies an open transform (never loses the work).
      if (prev.tool === 'transform' && s.tool !== 'transform' && session.floating) {
        session.pendingEdit?.commit();
      }
      if (hoverVisible && s.tool !== prev.tool) updateCursor(hoverX, hoverY);
    });
    const unsubOptions = useSettings.subscribe((s, prev) => {
      if (hoverVisible && s.tools !== prev.tools) updateCursor(hoverX, hoverY);
    });

    updateAnts();
    return () => {
      if (antTimer) window.clearInterval(antTimer);
      stopTicks();
      activeTool?.cancel();
      // Leaving the document (tab switch, close) finishes a pending shape.
      pendingTool()?.commit?.();
      pc.dispose();
      unsubTool();
      unsubOptions();
      offChange();
      unsubSettings();
      setViewport(null);
      offPixels();
      offStructure();
      offLayers();
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('contextmenu', onContext);
      canvas.removeEventListener('wheel', onWheel);
      disarmAltUp();
      renderer.dispose();
    };
    // t is only used for the error message; re-creating the renderer on language change is not wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, setViewport]);

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} className="canvas" />
      {!error && <SelectionMiniBar />}
      {error && <p className="canvas-error">{error}</p>}
    </div>
  );
}
