import type { BlendMode } from '../core/blend';
import type { PixelImage } from '../core/image';
import type { Cel, Frame, Layer, LayerType, ReferenceImage, Sprite, Tag } from '../core/sprite';
import type { Command } from './command';
import { applyPalettes, capturePalettes, type PaletteState } from './paletteCommands';

/** The mutable properties of one layer. */
interface LayerProps {
  name: string;
  type: LayerType;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  parentId: string | null;
  reference: ReferenceImage | undefined;
}

/**
 * Layer structure of a sprite: layer order (the same Layer objects), their properties (except
 * `collapsed`, which is view state and not an undo step), the cel
 * map (Cel objects are never edited by layer operations: they are replaced), the active layer and,
 * for operations that touch it, the palettes.
 */
export interface LayerState {
  order: Layer[];
  props: LayerProps[];
  cels: Map<string, Cel>;
  active: string;
  /** Frames (durations), tags and the active frame: frame/cel/tag operations are layer edits. */
  frames: Frame[];
  tags: Tag[];
  activeFrame: number;
  palettes?: PaletteState;
}

export interface LayerTarget {
  readonly sprite: Sprite;
  activeLayerId: string;
  activeFrame: number;
}

export function captureLayers(t: LayerTarget, withPalettes = false): LayerState {
  const sp = t.sprite;
  return {
    order: sp.layers.slice(),
    props: sp.layers.map((l) => ({
      name: l.name,
      type: l.type,
      visible: l.visible,
      locked: l.locked,
      opacity: l.opacity,
      blendMode: l.blendMode,
      parentId: l.parentId,
      reference: l.reference ? { ...l.reference } : undefined,
    })),
    cels: new Map(sp.cels),
    active: t.activeLayerId,
    frames: sp.frames.map((f) => ({ duration: f.duration })),
    tags: sp.tags.map((x) => ({ ...x })),
    activeFrame: t.activeFrame,
    ...(withPalettes ? { palettes: capturePalettes(sp) } : {}),
  };
}

export function applyLayers(t: LayerTarget, s: LayerState): void {
  const sp = t.sprite;
  sp.layers = s.order.slice();
  s.order.forEach((l, i) => {
    const p = s.props[i]!;
    l.name = p.name;
    l.type = p.type;
    l.visible = p.visible;
    l.locked = p.locked;
    l.opacity = p.opacity;
    l.blendMode = p.blendMode;
    l.parentId = p.parentId;
    if (p.reference) l.reference = { ...p.reference };
    else delete l.reference;
  });
  sp.cels = new Map(s.cels);
  sp.frames = s.frames.map((f) => ({ duration: f.duration }));
  sp.tags = s.tags.map((x) => ({ ...x }));
  t.activeLayerId = s.active;
  t.activeFrame = Math.min(s.activeFrame, sp.frames.length - 1);
  if (s.palettes) applyPalettes(sp, s.palettes);
}

const sameRef = (a: ReferenceImage | undefined, b: ReferenceImage | undefined) =>
  a === b ||
  (!!a &&
    !!b &&
    a.image === b.image &&
    a.x === b.x &&
    a.y === b.y &&
    a.scale === b.scale &&
    a.smooth === b.smooth);

/** True if two states are the same (an operation that changed nothing records no step). */
export function sameLayerState(a: LayerState, b: LayerState): boolean {
  if (a.active !== b.active || a.order.length !== b.order.length) return false;
  if (a.activeFrame !== b.activeFrame || a.frames.length !== b.frames.length) return false;
  for (let i = 0; i < a.frames.length; i++)
    if (a.frames[i]!.duration !== b.frames[i]!.duration) return false;
  if (a.tags.length !== b.tags.length) return false;
  for (let i = 0; i < a.tags.length; i++) {
    const x = a.tags[i]!;
    const y = b.tags[i]!;
    if (
      x.id !== y.id ||
      x.name !== y.name ||
      x.from !== y.from ||
      x.to !== y.to ||
      x.color !== y.color ||
      x.direction !== y.direction ||
      x.repeat !== y.repeat
    )
      return false;
  }
  for (let i = 0; i < a.order.length; i++) {
    if (a.order[i] !== b.order[i]) return false;
    const p = a.props[i]!;
    const q = b.props[i]!;
    if (
      p.name !== q.name ||
      p.type !== q.type ||
      p.visible !== q.visible ||
      p.locked !== q.locked ||
      p.opacity !== q.opacity ||
      p.blendMode !== q.blendMode ||
      p.parentId !== q.parentId ||
      !sameRef(p.reference, q.reference)
    )
      return false;
  }
  if (a.cels.size !== b.cels.size) return false;
  for (const [k, c] of a.cels) if (b.cels.get(k) !== c) return false;
  const pa = a.palettes?.palettes;
  const pb = b.palettes?.palettes;
  if (pa && pb) {
    if (pa.length !== pb.length) return false;
    for (let i = 0; i < pa.length; i++)
      if (pa[i]!.colors.join() !== pb[i]!.colors.join()) return false;
  }
  return true;
}

const imageBytes = (i: PixelImage) => i.pixels.byteLength + (i.indices?.byteLength ?? 0);

/** Images held by `s` (cels and reference images). */
function imagesOf(s: LayerState): Set<PixelImage> {
  const out = new Set<PixelImage>();
  for (const c of s.cels.values()) out.add(c.image);
  for (const p of s.props) if (p.reference) out.add(p.reference.image);
  return out;
}

/**
 * Any change of layers (add, delete, move, properties, merge, ...) as ONE undo step. Stores both
 * states; images present in only one of them count toward the undo memory limit.
 */
export class LayerCommand implements Command {
  readonly byteSize: number;
  readonly layers = true;

  constructor(
    readonly label: string,
    private readonly target: LayerTarget,
    private readonly before: LayerState,
    private readonly after: LayerState,
  ) {
    const a = imagesOf(before);
    const b = imagesOf(after);
    let n = 256 + (before.order.length + after.order.length) * 96;
    for (const i of a) if (!b.has(i)) n += imageBytes(i);
    for (const i of b) if (!a.has(i)) n += imageBytes(i);
    this.byteSize = n;
  }

  do(): void {
    applyLayers(this.target, this.after);
  }

  undo(): void {
    applyLayers(this.target, this.before);
  }
}
