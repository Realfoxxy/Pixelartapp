import type { PanelId, ZoneId } from './registry';

export type DropTarget = ZoneId | 'float';

/** Distance from a workspace edge (CSS px) that docks a dropped panel to that edge's zone. */
export const DROP_BAND = 96;
/** Movement (CSS px) before a press on a panel header becomes a drag (smaller = a tap). */
export const DRAG_THRESHOLD = 8;
/** The drag preview is at most this big. */
const GHOST_MAX_W = 260;
const GHOST_MAX_H = 180;

/** Where a panel dropped at workspace-relative (x, y) goes. Pure. */
export function dropTargetAt(x: number, y: number, w: number, h: number): DropTarget {
  if (x < DROP_BAND) return 'left';
  if (x > w - DROP_BAND) return 'right';
  if (y > h - DROP_BAND) return 'bottom';
  // A narrower band at the top: the top zone is one bar (only bar panels dock there).
  if (y < DROP_BAND / 2) return 'top';
  return 'float';
}

export interface DragHooks {
  /** Drag started: show the preview and drop targets (one React render). */
  start(id: PanelId, ghostW: number, ghostH: number): void;
  /** Dropped: x/y/w/h are the panel's new workspace-relative rectangle when floating. */
  drop(id: PanelId, target: DropTarget, x: number, y: number, w: number, h: number): void;
  end(): void;
}

/**
 * Moves panels by their header in Edit layout mode. Measures once on press; pointermove only
 * does arithmetic and writes a transform / data attribute (no React state, no layout reads).
 */
export class PanelDragController {
  workspaceEl: HTMLElement | null = null;
  ghostEl: HTMLElement | null = null;
  dropEl: HTMLElement | null = null;

  private id: PanelId | null = null;
  private pointerId = -1;
  private header: HTMLElement | null = null;
  private dragging = false;
  private suppressClick = false;
  private startX = 0;
  private startY = 0;
  private grabX = 0;
  private grabY = 0;
  private panelW = 0;
  private panelH = 0;
  private ghostW = 0;
  private ghostH = 0;
  private wsLeft = 0;
  private wsTop = 0;
  private wsW = 0;
  private wsH = 0;
  private x = 0;
  private y = 0;
  private target: DropTarget = 'float';

  constructor(private readonly hooks: DragHooks) {}

  get active(): boolean {
    return this.id !== null;
  }

  press(id: PanelId, e: PointerEvent, panelEl: HTMLElement, header: HTMLElement): void {
    if (this.id !== null || !this.workspaceEl) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.suppressClick = false;
    this.id = id;
    this.pointerId = e.pointerId;
    this.header = header;
    this.dragging = false;
    this.startX = e.clientX;
    this.startY = e.clientY;
    const ws = this.workspaceEl.getBoundingClientRect();
    const p = panelEl.getBoundingClientRect();
    this.wsLeft = ws.left;
    this.wsTop = ws.top;
    this.wsW = ws.width;
    this.wsH = ws.height;
    this.panelW = p.width;
    this.panelH = p.height;
    this.ghostW = Math.min(p.width, GHOST_MAX_W);
    this.ghostH = Math.min(p.height, GHOST_MAX_H);
    this.grabX = Math.min(e.clientX - p.left, this.ghostW - 8);
    this.grabY = Math.min(e.clientY - p.top, this.ghostH - 8);
  }

  /** Returns true while a drag is in progress (the caller then ignores the event). */
  move(e: PointerEvent): boolean {
    if (this.id === null || e.pointerId !== this.pointerId) return false;
    if (!this.dragging) {
      const dx = e.clientX - this.startX;
      const dy = e.clientY - this.startY;
      if (dx * dx + dy * dy < DRAG_THRESHOLD * DRAG_THRESHOLD) return false;
      this.dragging = true;
      // Capture only now: a plain tap must still reach the header's buttons.
      try {
        this.header?.setPointerCapture(e.pointerId);
      } catch {
        // pointer already gone
      }
      this.target = 'float';
      this.hooks.start(this.id, this.ghostW, this.ghostH);
    }
    this.x = e.clientX - this.wsLeft - this.grabX;
    this.y = e.clientY - this.wsTop - this.grabY;
    const ghost = this.ghostEl;
    if (ghost) ghost.style.transform = `translate(${this.x}px, ${this.y}px)`;
    const target = dropTargetAt(
      e.clientX - this.wsLeft,
      e.clientY - this.wsTop,
      this.wsW,
      this.wsH,
    );
    this.target = target;
    // The drop layer mounts one render after the drag starts: compare with what it shows.
    const drop = this.dropEl;
    if (drop && drop.dataset.target !== target) drop.dataset.target = target;
    return true;
  }

  release(e: PointerEvent): void {
    if (this.id === null || e.pointerId !== this.pointerId) return;
    const id = this.id;
    const dragged = this.dragging;
    this.reset();
    if (!dragged) return;
    this.suppressClick = true;
    this.hooks.drop(id, this.target, this.x, this.y, this.panelW, this.panelH);
    this.hooks.end();
  }

  cancel(): void {
    if (this.id === null) return;
    const dragged = this.dragging;
    this.reset();
    if (dragged) this.hooks.end();
  }

  /** True once after a drag: the click that follows the drop must not press a button. */
  consumeClick(): boolean {
    const s = this.suppressClick;
    this.suppressClick = false;
    return s;
  }

  private reset(): void {
    this.id = null;
    this.pointerId = -1;
    this.header = null;
    this.dragging = false;
    if (this.dropEl) delete this.dropEl.dataset.target;
  }
}
