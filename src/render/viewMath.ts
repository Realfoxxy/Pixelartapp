/**
 * View maths. Zoom is an integer 1–64 ("sprite pixel = zoom CSS pixels"). On screen each sprite
 * pixel is drawn as an INTEGER number of device pixels (round(zoom * dpr)), so pixels are always
 * equal-sized and sharp, even on Android's fractional devicePixelRatio. Pan is in device pixels.
 */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 64;
export const GRID_MIN_ZOOM = 8;
/** Steps used by zoom buttons and the mouse wheel. Pinch can reach any integer zoom. */
export const ZOOM_STEPS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64] as const;

export interface View {
  zoom: number;
  panX: number;
  panY: number;
}

export const clampZoom = (z: number): number =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z)));

/** Device pixels per sprite pixel. */
export const deviceScale = (zoom: number, dpr: number): number =>
  Math.max(1, Math.round(zoom * dpr));

/** Next zoom step up (dir > 0) or down (dir < 0). */
export function stepZoom(zoom: number, dir: number): number {
  if (dir > 0) return ZOOM_STEPS.find((z) => z > zoom) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom) ?? MIN_ZOOM;
}

/**
 * New pan so that the sprite point under device anchor (ax, ay) stays under it after zooming
 * (used by wheel zoom and buttons). Mutates and returns `view`.
 */
export function zoomAt(view: View, zoom: number, ax: number, ay: number, dpr: number): View {
  const s0 = deviceScale(view.zoom, dpr);
  const z = clampZoom(zoom);
  const s1 = deviceScale(z, dpr);
  view.panX = Math.round(ax - ((ax - view.panX) / s0) * s1);
  view.panY = Math.round(ay - ((ay - view.panY) / s0) * s1);
  view.zoom = z;
  return view;
}

/** Zooms around the centre of a canvasW x canvasH (device px) view: the centre point stays put. */
export function zoomAtCenter(
  view: View,
  zoom: number,
  canvasW: number,
  canvasH: number,
  dpr: number,
): View {
  return zoomAt(view, zoom, canvasW / 2, canvasH / 2, dpr);
}

/** Largest zoom at which the whole sprite fits (with a margin), centred. Mutates `view`. */
export function fitView(
  view: View,
  spriteW: number,
  spriteH: number,
  canvasW: number,
  canvasH: number,
  dpr: number,
): View {
  const margin = 0.92;
  const fit = Math.min((canvasW * margin) / spriteW, (canvasH * margin) / spriteH) / dpr;
  view.zoom = clampZoom(Math.max(MIN_ZOOM, Math.floor(fit)));
  const s = deviceScale(view.zoom, dpr);
  view.panX = Math.round((canvasW - spriteW * s) / 2);
  view.panY = Math.round((canvasH - spriteH * s) / 2);
  return view;
}

/** Sprite pixel under a device-pixel position (floored; may be outside the sprite). */
export function deviceToSprite(
  view: View,
  dx: number,
  dy: number,
  dpr: number,
  out: { x: number; y: number },
): void {
  const s = deviceScale(view.zoom, dpr);
  out.x = Math.floor((dx - view.panX) / s);
  out.y = Math.floor((dy - view.panY) / s);
}
