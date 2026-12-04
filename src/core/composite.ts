import { blendModeCode, blendPixel } from './blend';
import { bytesOf, createImage, type PixelImage } from './image';
import type { Rect } from './rect';
import { getCel, type ReferenceImage, type Sprite } from './sprite';

/**
 * Compositing plan of one frame: what to blend, in which order, with which opacity and mode.
 * The CPU compositor below and the GPU viewport (render/webglViewport.ts) both execute the SAME
 * plan, so they make identical decisions (which layers count, the copy rule) and match pixel for
 * pixel. Hidden layers, empty cels and zero-opacity layers are left out.
 */
export type PlanItem =
  | {
      kind: 'image';
      image: PixelImage;
      /** Position of the image in sprite space. */
      x: number;
      y: number;
      opacity: number;
      /** blendModeCode */
      mode: number;
      /**
       * First item of its chain at full opacity: its pixels are copied verbatim (even the RGB of
       * fully transparent pixels), so a single layer round-trips exactly.
       */
      copy: boolean;
    }
  | {
      kind: 'group';
      items: PlanItem[];
      opacity: number;
      mode: number;
      copy: boolean;
    }
  | {
      /** Reference layer (top level only; present only when references are included). */
      kind: 'ref';
      ref: ReferenceImage;
      opacity: number;
      layerId: string;
    };

export interface PlanOptions {
  /** Include visible reference layers (view, eyedropper "include reference"). Never in export. */
  includeReference?: boolean;
}

export function compositePlan(sprite: Sprite, frame: number, opts: PlanOptions = {}): PlanItem[] {
  // Children per parent, bottom first.
  const byParent = new Map<string | null, typeof sprite.layers>();
  for (const l of sprite.layers) {
    const list = byParent.get(l.parentId);
    if (list) list.push(l);
    else byParent.set(l.parentId, [l]);
  }
  const build = (parentId: string | null): PlanItem[] => {
    const out: PlanItem[] = [];
    let first = true;
    for (const layer of byParent.get(parentId) ?? []) {
      if (!layer.visible) continue;
      if (layer.type === 'reference') {
        if (opts.includeReference && layer.reference && layer.opacity > 0) {
          out.push({
            kind: 'ref',
            ref: layer.reference,
            opacity: layer.opacity,
            layerId: layer.id,
          });
          first = false;
        }
        continue;
      }
      const bg = layer.type === 'background';
      const opacity = bg ? 255 : layer.opacity;
      if (opacity === 0) continue;
      const mode = bg ? 0 : blendModeCode(layer.blendMode);
      const copy = first && opacity === 255;
      if (layer.type === 'group') {
        const items = build(layer.id);
        if (items.length === 0) continue;
        out.push({ kind: 'group', items, opacity, mode, copy });
      } else {
        const cel = getCel(sprite, layer.id, frame);
        if (!cel) continue;
        out.push({ kind: 'image', image: cel.image, x: cel.x, y: cel.y, opacity, mode, copy });
      }
      first = false;
    }
    return out;
  };
  return build(null);
}

/** Composites the visible layers of `frame` (references excluded unless asked). */
export function compositeFrame(sprite: Sprite, frame: number, opts: PlanOptions = {}): PixelImage {
  return compositeRegion(sprite, frame, { x: 0, y: 0, w: sprite.width, h: sprite.height }, opts);
}

/** Same as compositeFrame for the sprite-space rect `r` only. */
export function compositeRegion(
  sprite: Sprite,
  frame: number,
  r: Rect,
  opts: PlanOptions = {},
): PixelImage {
  const out = createImage(r.w, r.h);
  runPlan(compositePlan(sprite, frame, opts), r, bytesOf(out));
  return out;
}

/** Executes a plan into `dst` (RGBA8 bytes of the r.w x r.h region `r`, starting transparent). */
export function runPlan(items: readonly PlanItem[], r: Rect, dst: Uint8Array): void {
  for (const item of items) {
    if (item.kind === 'group') {
      const tmp = createImage(r.w, r.h);
      runPlan(item.items, r, bytesOf(tmp));
      blendImage(dst, r, tmp, r.x, r.y, item.opacity, item.mode, item.copy);
    } else if (item.kind === 'image') {
      blendImage(dst, r, item.image, item.x, item.y, item.opacity, item.mode, item.copy);
    } else {
      blendReference(dst, r, item.ref, item.opacity);
    }
  }
}

function blendImage(
  dst: Uint8Array,
  r: Rect,
  image: PixelImage,
  ix: number,
  iy: number,
  opacity: number,
  mode: number,
  copy: boolean,
): void {
  const src = bytesOf(image);
  const x0 = Math.max(r.x, ix);
  const y0 = Math.max(r.y, iy);
  const x1 = Math.min(r.x + r.w, ix + image.width);
  const y1 = Math.min(r.y + r.h, iy + image.height);
  const dst32 = new Uint32Array(dst.buffer, dst.byteOffset, dst.byteLength >> 2);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const s = (y - iy) * image.width + (x - ix);
      const d = (y - r.y) * r.w + (x - r.x);
      if (copy) {
        dst32[d] = image.pixels[s]!;
        continue;
      }
      const s4 = s * 4;
      blendPixel(dst, d * 4, src[s4]!, src[s4 + 1]!, src[s4 + 2]!, src[s4 + 3]!, opacity, mode);
    }
  }
}

/** Source pixel index of a reference image under sprite pixel (x, y), or -1 (nearest sampling). */
export function referencePixelAt(ref: ReferenceImage, x: number, y: number): number {
  const u = Math.floor((x + 0.5 - ref.x) / ref.scale);
  const v = Math.floor((y + 0.5 - ref.y) / ref.scale);
  if (u < 0 || v < 0 || u >= ref.image.width || v >= ref.image.height) return -1;
  return v * ref.image.width + u;
}

function blendReference(dst: Uint8Array, r: Rect, ref: ReferenceImage, opacity: number): void {
  const src = bytesOf(ref.image);
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const s = referencePixelAt(ref, x, y);
      if (s < 0) continue;
      const s4 = s * 4;
      const d = ((y - r.y) * r.w + (x - r.x)) * 4;
      blendPixel(dst, d, src[s4]!, src[s4 + 1]!, src[s4 + 2]!, src[s4 + 3]!, opacity, 0);
    }
  }
}
