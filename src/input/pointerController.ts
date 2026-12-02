import { clampZoom, deviceScale } from '../render/viewMath';

/** The subset of PointerEvent the controller reads (tests pass plain objects). */
export interface PointerLike {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  button: number;
  buttons: number;
  timeStamp: number;
  shiftKey?: boolean;
  getCoalescedEvents?: () => PointerLike[];
}

export type StrokeVariant = 'primary' | 'secondary' | 'erase';

/** What the controller drives. Implemented by the canvas view. */
export interface PointerHost {
  /** Client (CSS) coordinates to canvas device pixels. */
  readonly dpr: number;
  clientToDevice(clientX: number, clientY: number, out: { x: number; y: number }): void;
  getView(): { zoom: number; panX: number; panY: number };
  setView(zoom: number, panX: number, panY: number): void;
  /** `shift`: Shift held at pointerdown (mouse/pen) = line from the previous stroke's end. */
  beginStroke(devX: number, devY: number, variant: StrokeVariant, shift: boolean): void;
  moveStroke(devX: number, devY: number): void;
  endStroke(): void;
  cancelStroke(): void;
  hover(devX: number, devY: number, visible: boolean): void;
  /** Hold-to-straighten delay in ms for pen/touch strokes; 0 = off. Read at stroke start. */
  holdDelayMs(): number;
  /** Hold-to-straighten fired: turn the current stroke into a straight line. */
  straighten(): boolean;
  /** Eyedropper pick at a device position (long-press). */
  pick(devX: number, devY: number): void;
  /**
   * False while the current tool needs a motionless hold itself (Spray keeps spraying, Hand and
   * Zoom navigate): then a long-press is not the eyedropper. Default: allowed.
   */
  longPressAllowed?(): boolean;
  undo(): void;
  redo(): void;
}

export const TAP_MAX_MS = 300;
export const TAP_MAX_MOVE_PX = 10; // CSS px
/** A one-finger stroke is cancelled (not committed) if a second finger lands within this time. */
export const STROKE_CANCEL_MS = 300;
/** Touch held this long without moving (> TAP_MAX_MOVE_PX) = eyedropper. */
export const LONG_PRESS_MS = 500;
/** Hold-to-straighten arms only after the stroke has moved this far from its start (CSS px). */
export const HOLD_MIN_MOVE_PX = 12;
/** Movement within this radius (CSS px) still counts as holding still. */
export const HOLD_STILL_PX = 6;

interface Touch {
  startX: number;
  startY: number;
  x: number;
  y: number;
}

type Mode = 'idle' | 'draw' | 'pan' | 'pinch' | 'pick' | 'wait-release';

/**
 * Pointer Events router: pen / touch / mouse, palm rejection, gestures.
 * - Pen draws. Once a pen has been seen, touch never draws (palm rejection), it only navigates.
 * - Without a pen: 1 finger draws. A 2nd finger within STROKE_CANCEL_MS cancels that stroke
 *   completely (pixels restored, no undo step); later it commits the stroke first.
 * - 2 fingers: pan + pinch zoom around the fingers. 2-finger tap = undo, 3-finger tap = redo
 *   (only if short and nearly motionless, so a pinch never counts as a tap).
 * - Long-press with one finger (no pen in use) = eyedropper: the started stroke is cancelled and
 *   the color under the finger is picked (keeps picking while the finger moves).
 * - Hold-to-straighten (pen/touch): after a stroke has moved >= HOLD_MIN_MOVE_PX, holding still
 *   (within HOLD_STILL_PX) for the hold delay turns it into a straight line (host.straighten()).
 *   It never fires before the stroke moved, so a motionless long-press stays the eyedropper.
 * - Mouse: left draws, right draws secondary, middle or Space+left pans.
 * No allocations in move handlers (except the browser's coalesced-event array).
 */
export class PointerController {
  penSeen = false;
  spaceDown = false;
  private mode: Mode = 'idle';
  private drawId = -1;
  private drawIsTouch = false;
  private strokeStart = 0;
  private panId = -1;
  private readonly touches = new Map<number, Touch>();
  private readonly pt = { x: 0, y: 0 };
  private readonly mid = { x: 0, y: 0 };
  private midDist = 1;
  // pinch baseline
  private pinchCx = 0;
  private pinchCy = 0;
  private pinchDist = 1;
  private pinchZoom = 1;
  private pinchPanX = 0;
  private pinchPanY = 0;
  private panLastX = 0;
  private panLastY = 0;
  // tap detection
  private tapStart = 0;
  private tapMax = 0;
  private tapValid = false;
  // long-press eyedropper
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressId = -1;
  // hold-to-straighten (client CSS px; times in the event timeStamp clock)
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private holdDelay = 0;
  private holdMoved = false;
  private holdDone = false;
  private holdOriginX = 0;
  private holdOriginY = 0;
  private holdAnchorX = 0;
  private holdAnchorY = 0;
  private holdAnchorTime = 0;

  /** `now` must use the same clock as PointerEvent.timeStamp (performance.now()). */
  constructor(
    private readonly host: PointerHost,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Returns true if the pointer should be captured by the canvas. */
  down(e: PointerLike): boolean {
    if (e.pointerType === 'touch') return this.touchDown(e);
    if (e.pointerType === 'pen') {
      this.penSeen = true;
      this.clearLongPress();
      if (this.mode === 'draw' && this.drawIsTouch) this.cancelDraw();
    }
    if (this.mode !== 'idle') return false;
    const panButton = e.button === 1 || (e.button === 0 && this.spaceDown);
    if (panButton) {
      this.startMousePan(e);
      return true;
    }
    let variant: StrokeVariant;
    if (e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0)) variant = 'erase';
    else if (e.button === 2 || (e.pointerType === 'pen' && (e.buttons & 2) !== 0))
      variant = 'secondary';
    else if (e.button === 0) variant = 'primary';
    else return false;
    this.host.hover(0, 0, false);
    this.startDraw(e, variant, false, e.shiftKey === true);
    return true;
  }

  move(e: PointerLike): void {
    if (e.pointerType === 'touch') {
      this.touchMove(e);
      return;
    }
    if (this.mode === 'draw' && e.pointerId === this.drawId) {
      this.feedStroke(e);
    } else if (this.mode === 'pan' && e.pointerId === this.panId) {
      this.host.clientToDevice(e.clientX, e.clientY, this.pt);
      const v = this.host.getView();
      this.host.setView(
        v.zoom,
        v.panX + this.pt.x - this.panLastX,
        v.panY + this.pt.y - this.panLastY,
      );
      this.panLastX = this.pt.x;
      this.panLastY = this.pt.y;
    } else if (this.mode === 'idle' && e.buttons === 0) {
      this.host.clientToDevice(e.clientX, e.clientY, this.pt);
      this.host.hover(this.pt.x, this.pt.y, true);
    }
  }

  up(e: PointerLike): void {
    if (e.pointerType === 'touch') {
      this.touchUp(e, false);
      return;
    }
    if (this.mode === 'draw' && e.pointerId === this.drawId) {
      this.feedStroke(e);
      this.clearHold();
      this.host.endStroke();
      this.mode = 'idle';
      this.drawId = -1;
    } else if (this.mode === 'pan' && e.pointerId === this.panId) {
      this.mode = 'idle';
      this.panId = -1;
    }
  }

  cancel(e: PointerLike): void {
    if (e.pointerType === 'touch') {
      this.touchUp(e, true);
      return;
    }
    // Pen/mouse cancel (e.g. the OS took the pointer): keep the work, end the stroke.
    this.up(e);
  }

  /** Stops pending timers (call when the view unmounts). */
  dispose(): void {
    this.clearLongPress();
    this.clearHold();
  }

  leave(): void {
    if (this.mode === 'idle') this.host.hover(0, 0, false);
  }

  // ---- touch ----

  private touchDown(e: PointerLike): boolean {
    const first = this.touches.size === 0;
    this.touches.set(e.pointerId, {
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
    });
    const n = this.touches.size;

    if (first) {
      this.tapStart = e.timeStamp;
      this.tapMax = 1;
      this.tapValid = true;
    } else {
      this.tapMax = Math.max(this.tapMax, n);
      if (e.timeStamp - this.tapStart > TAP_MAX_MS) this.tapValid = false;
    }

    if (this.mode === 'wait-release') return true;
    if (n === 1) {
      if (this.mode !== 'idle') return true; // pen or mouse busy
      if (this.penSeen) {
        this.mode = 'pan';
        this.panId = e.pointerId;
        this.host.clientToDevice(e.clientX, e.clientY, this.pt);
        this.panLastX = this.pt.x;
        this.panLastY = this.pt.y;
      } else {
        this.startDraw(e, 'primary', true, false);
        if (this.host.longPressAllowed?.() ?? true) this.armLongPress(e.pointerId);
      }
      return true;
    }
    // Second or third finger.
    this.clearLongPress();
    if (this.drawIsTouch) this.clearHold();
    if (this.mode === 'draw') {
      if (!this.drawIsTouch) return true; // pen is drawing: touches are ignored
      if (e.timeStamp - this.strokeStart <= STROKE_CANCEL_MS) this.cancelDraw();
      else {
        this.host.endStroke();
        this.mode = 'idle';
        this.drawId = -1;
        this.tapValid = false;
      }
    }
    if (this.mode === 'idle' || this.mode === 'pan' || this.mode === 'pinch') this.startPinch();
    return true;
  }

  private touchMove(e: PointerLike): void {
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    t.x = e.clientX;
    t.y = e.clientY;
    const moved = Math.hypot(t.x - t.startX, t.y - t.startY) > TAP_MAX_MOVE_PX;
    if (moved) {
      this.tapValid = false;
      if (e.pointerId === this.longPressId) this.clearLongPress();
    }
    if (this.mode === 'pick' && e.pointerId === this.drawId) {
      this.host.clientToDevice(e.clientX, e.clientY, this.pt);
      this.host.pick(this.pt.x, this.pt.y);
    } else if (this.mode === 'draw' && e.pointerId === this.drawId) this.feedStroke(e);
    else if (this.mode === 'pinch') this.updatePinch();
    else if (this.mode === 'pan' && e.pointerId === this.panId) {
      this.host.clientToDevice(e.clientX, e.clientY, this.pt);
      const v = this.host.getView();
      this.host.setView(
        v.zoom,
        v.panX + this.pt.x - this.panLastX,
        v.panY + this.pt.y - this.panLastY,
      );
      this.panLastX = this.pt.x;
      this.panLastY = this.pt.y;
    }
  }

  private touchUp(e: PointerLike, cancelled: boolean): void {
    if (!this.touches.has(e.pointerId)) return;
    this.touches.delete(e.pointerId);
    if (e.pointerId === this.longPressId) this.clearLongPress();
    if (this.mode === 'pick' && e.pointerId === this.drawId) {
      this.mode = this.touches.size > 0 ? 'wait-release' : 'idle';
      this.drawId = -1;
    } else if (this.mode === 'draw' && e.pointerId === this.drawId) {
      if (cancelled) this.cancelDraw();
      else {
        this.feedStroke(e);
        this.clearHold();
        this.host.endStroke();
        this.mode = 'idle';
        this.drawId = -1;
      }
    } else if (this.mode === 'pinch') {
      // Lifting fingers ends navigation; nothing draws until every finger is up.
      this.mode = this.touches.size > 0 ? 'wait-release' : 'idle';
    } else if (this.mode === 'pan' && e.pointerId === this.panId) {
      this.mode = this.touches.size > 0 ? 'wait-release' : 'idle';
      this.panId = -1;
    }

    if (this.touches.size === 0) {
      if (this.mode === 'wait-release') this.mode = 'idle';
      const quick = e.timeStamp - this.tapStart <= TAP_MAX_MS;
      if (this.tapValid && quick && !cancelled) {
        if (this.tapMax === 2) this.host.undo();
        else if (this.tapMax === 3) this.host.redo();
      }
      this.tapValid = false;
    }
  }

  private startPinch(): void {
    this.mode = 'pinch';
    this.panId = -1;
    this.measureTouches();
    const v = this.host.getView();
    this.pinchZoom = v.zoom;
    this.pinchPanX = v.panX;
    this.pinchPanY = v.panY;
    this.pinchCx = this.mid.x;
    this.pinchCy = this.mid.y;
    this.pinchDist = Math.max(1, this.midDist);
  }

  /** Centroid (device px) of the first two touches into `mid`, their distance into `midDist`. */
  private measureTouches(): void {
    let i = 0;
    let ax = 0,
      ay = 0,
      bx = 0,
      by = 0;
    for (const t of this.touches.values()) {
      if (i === 0) {
        ax = t.x;
        ay = t.y;
      } else if (i === 1) {
        bx = t.x;
        by = t.y;
      } else break;
      i++;
    }
    if (i < 2) {
      bx = ax;
      by = ay;
    }
    const dpr = this.host.dpr;
    this.midDist = Math.hypot(bx - ax, by - ay) * dpr;
    this.host.clientToDevice((ax + bx) / 2, (ay + by) / 2, this.mid);
  }

  private updatePinch(): void {
    this.measureTouches();
    const cx = this.mid.x;
    const cy = this.mid.y;
    const dpr = this.host.dpr;
    const zoom =
      this.touches.size >= 2
        ? clampZoom((this.pinchZoom * this.midDist) / this.pinchDist)
        : this.pinchZoom;
    const s0 = deviceScale(this.pinchZoom, dpr);
    const s1 = deviceScale(zoom, dpr);
    const panX = Math.round(cx - ((this.pinchCx - this.pinchPanX) / s0) * s1);
    const panY = Math.round(cy - ((this.pinchCy - this.pinchPanY) / s0) * s1);
    this.host.setView(zoom, panX, panY);
  }

  // ---- drawing ----

  private startDraw(
    e: PointerLike,
    variant: StrokeVariant,
    isTouch: boolean,
    shift: boolean,
  ): void {
    this.mode = 'draw';
    this.drawId = e.pointerId;
    this.drawIsTouch = isTouch;
    this.strokeStart = e.timeStamp;
    this.host.clientToDevice(e.clientX, e.clientY, this.pt);
    this.host.beginStroke(this.pt.x, this.pt.y, variant, shift);
    this.clearHold();
    this.holdDelay = isTouch || e.pointerType === 'pen' ? this.host.holdDelayMs() : 0;
    this.holdMoved = false;
    this.holdDone = shift; // a Shift line is already straight
    this.holdOriginX = this.holdAnchorX = e.clientX;
    this.holdOriginY = this.holdAnchorY = e.clientY;
    this.holdAnchorTime = e.timeStamp;
  }

  private feedStroke(e: PointerLike): void {
    const list = e.getCoalescedEvents?.();
    if (list && list.length > 0) {
      for (const c of list) {
        this.host.clientToDevice(c.clientX, c.clientY, this.pt);
        this.host.moveStroke(this.pt.x, this.pt.y);
      }
    } else {
      this.host.clientToDevice(e.clientX, e.clientY, this.pt);
      this.host.moveStroke(this.pt.x, this.pt.y);
    }
    this.trackHold(e);
  }

  /** Restarts the stillness window whenever the pointer leaves it. Allocates nothing per move. */
  private trackHold(e: PointerLike): void {
    if (this.holdDelay <= 0 || this.holdDone) return;
    const x = e.clientX;
    const y = e.clientY;
    if (!this.holdMoved) {
      if (Math.hypot(x - this.holdOriginX, y - this.holdOriginY) < HOLD_MIN_MOVE_PX) return;
      this.holdMoved = true;
    } else if (Math.hypot(x - this.holdAnchorX, y - this.holdAnchorY) <= HOLD_STILL_PX) return;
    this.holdAnchorX = x;
    this.holdAnchorY = y;
    this.holdAnchorTime = e.timeStamp;
    // One pending timer at a time: when it fires early it re-arms for the remaining time.
    if (this.holdTimer === null) this.armHold(this.holdDelay);
  }

  private armHold(ms: number): void {
    this.holdTimer = setTimeout(this.fireHold, ms);
  }

  private readonly fireHold = (): void => {
    this.holdTimer = null;
    if (this.mode !== 'draw' || this.holdDone || !this.holdMoved) return;
    const remaining = this.holdAnchorTime + this.holdDelay - this.now();
    if (remaining > 1) {
      this.armHold(remaining);
      return;
    }
    this.holdDone = true;
    this.host.straighten();
  };

  private clearHold(): void {
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.holdDone = true;
  }

  private cancelDraw(): void {
    this.clearHold();
    this.host.cancelStroke();
    this.mode = 'idle';
    this.drawId = -1;
  }

  private armLongPress(id: number): void {
    this.clearLongPress();
    this.longPressId = id;
    this.longPressTimer = setTimeout(() => this.fireLongPress(), LONG_PRESS_MS);
  }

  private clearLongPress(): void {
    if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
    this.longPressId = -1;
  }

  private fireLongPress(): void {
    const id = this.longPressId;
    this.longPressTimer = null;
    this.longPressId = -1;
    const t = this.touches.get(id);
    if (!t || this.mode !== 'draw' || !this.drawIsTouch || this.drawId !== id) return;
    if (this.touches.size !== 1 || this.penSeen) return;
    this.clearHold();
    this.host.cancelStroke(); // the dot drawn at touch-down is removed, no undo step
    this.mode = 'pick';
    this.tapValid = false;
    this.host.clientToDevice(t.x, t.y, this.pt);
    this.host.pick(this.pt.x, this.pt.y);
  }

  private startMousePan(e: PointerLike): void {
    this.mode = 'pan';
    this.panId = e.pointerId;
    this.host.clientToDevice(e.clientX, e.clientY, this.pt);
    this.panLastX = this.pt.x;
    this.panLastY = this.pt.y;
  }
}
