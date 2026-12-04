/**
 * Wheel input over the canvas (DOM-free, unit-tested).
 *
 * - Plain wheel and Ctrl/Cmd + wheel zoom. Browsers deliver a laptop trackpad pinch as a wheel
 *   event with ctrlKey = true, so Ctrl+wheel must zoom too.
 * - Alt + wheel changes the brush size.
 *
 * A pinch sends many small fractional deltas, a mouse notch one large delta. Deltas are summed
 * and one step is taken each time the sum crosses STEP_PX (zoom stays an integer). A single
 * event gives at most one step, so one mouse notch is always exactly one step.
 */

/** CSS pixels of wheel movement per step. */
export const STEP_PX = 40;
/** WheelEvent.deltaMode 1 (lines): one line = one step, as before. */
const LINE_PX = STEP_PX;
/** WheelEvent.deltaMode 2 (pages): one page is always a full step. */
const PAGE_PX = STEP_PX * 20;

export type WheelAction = 'zoom' | 'brush';

/** The parts of a WheelEvent the accumulator reads. */
export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

export function wheelAction(e: WheelLike): WheelAction {
  return e.altKey ? 'brush' : 'zoom';
}

export class WheelAccumulator {
  private acc = 0;
  private action: WheelAction = 'zoom';

  /**
   * Adds one wheel event. Returns +1 (zoom in / bigger brush), -1 or 0 (threshold not reached).
   * No allocations: runs on every wheel event.
   */
  feed(e: WheelLike): -1 | 0 | 1 {
    const action = wheelAction(e);
    // Some systems turn Alt/Shift + wheel into horizontal scrolling.
    const raw = action === 'brush' && e.deltaY === 0 ? e.deltaX : e.deltaY;
    const px = e.deltaMode === 1 ? raw * LINE_PX : e.deltaMode === 2 ? raw * PAGE_PX : raw;
    if (!Number.isFinite(px) || px === 0) return 0;
    // A new action or a change of direction starts a fresh sum.
    if (action !== this.action || (this.acc !== 0 && Math.sign(px) !== Math.sign(this.acc))) {
      this.action = action;
      this.acc = 0;
    }
    this.acc += px;
    if (Math.abs(this.acc) < STEP_PX) return 0;
    const down = this.acc > 0;
    // Keep the remainder of a pinch; a large single delta (mouse notch) leaves nothing behind.
    this.acc -= down ? STEP_PX : -STEP_PX;
    if (Math.abs(this.acc) >= STEP_PX) this.acc = 0;
    // Wheel up (negative deltaY) = zoom in / bigger brush.
    return down ? -1 : 1;
  }

  reset(): void {
    this.acc = 0;
  }
}
