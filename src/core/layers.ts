import type { Layer } from './sprite';

/**
 * Layer tree helpers. `Sprite.layers` is a flat array, bottom first. A group's descendants are
 * the contiguous run directly below the group (lower indices); each layer's `parentId` names its
 * group. A background layer (at most one) is always at index 0, top level. Reference layers are
 * always top level.
 */

export const layerIndex = (layers: readonly Layer[], id: string): number =>
  layers.findIndex((l) => l.id === id);

export const findLayer = (layers: readonly Layer[], id: string | null): Layer | undefined =>
  id === null ? undefined : layers.find((l) => l.id === id);

/** Index of the first descendant of layers[i] (i itself if it has none). */
export function subtreeStart(layers: readonly Layer[], i: number): number {
  const id = layers[i]!.id;
  let start = i;
  while (start > 0 && isAncestor(layers, id, layers[start - 1]!)) start--;
  return start;
}

/** True if `ancestorId` is a (direct or indirect) parent of `layer`. */
export function isAncestor(layers: readonly Layer[], ancestorId: string, layer: Layer): boolean {
  let p = layer.parentId;
  for (let guard = 0; p !== null && guard < layers.length; guard++) {
    if (p === ancestorId) return true;
    p = findLayer(layers, p)?.parentId ?? null;
  }
  return false;
}

/** Number of groups above the layer (0 = top level). */
export function depthOf(layers: readonly Layer[], layer: Layer): number {
  let d = 0;
  let p = layer.parentId;
  for (; p !== null && d < layers.length; d++) p = findLayer(layers, p)?.parentId ?? null;
  return d;
}

/** Direct children of `parentId` (null = top level), bottom first. */
export const childrenOf = (layers: readonly Layer[], parentId: string | null): Layer[] =>
  layers.filter((l) => l.parentId === parentId);

/** True if the layer and all its groups are visible. */
export function isShown(layers: readonly Layer[], layer: Layer): boolean {
  for (let l: Layer | undefined = layer, g = 0; l && g <= layers.length; g++) {
    if (!l.visible) return false;
    l = findLayer(layers, l.parentId);
  }
  return true;
}

/** True if the layer or one of its groups is locked. */
export function isLockedDeep(layers: readonly Layer[], layer: Layer): boolean {
  for (let l: Layer | undefined = layer, g = 0; l && g <= layers.length; g++) {
    if (l.locked) return true;
    l = findLayer(layers, l.parentId);
  }
  return false;
}

/** True if a layer holds pixels in cels (normal and background layers). */
export const hasCels = (l: Layer): boolean => l.type === 'normal' || l.type === 'background';

/**
 * Rows of the Layers panel, top first: every layer whose groups are all expanded, with its depth.
 */
export function panelRows(layers: readonly Layer[]): { layer: Layer; depth: number }[] {
  const out: { layer: Layer; depth: number }[] = [];
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i]!;
    let hidden = false;
    for (let p = findLayer(layers, layer.parentId), g = 0; p && g < layers.length; g++) {
      if (p.collapsed) hidden = true;
      p = findLayer(layers, p.parentId);
    }
    if (!hidden) out.push({ layer, depth: depthOf(layers, layer) });
  }
  return out;
}

/**
 * Checks the structural invariants (used on loaded files and in tests): unique ids, parents are
 * groups, each group's descendants contiguous right below it, background at index 0 only,
 * references top level, no cycles.
 */
export function layersValid(layers: readonly Layer[]): boolean {
  const ids = new Set<string>();
  for (const l of layers) {
    if (ids.has(l.id)) return false;
    ids.add(l.id);
  }
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]!;
    if (l.type === 'background' && (i !== 0 || l.parentId !== null)) return false;
    if (l.type === 'reference' && l.parentId !== null) return false;
    if (l.parentId !== null) {
      const p = findLayer(layers, l.parentId);
      if (!p || p.type !== 'group') return false;
      if (isAncestor(layers, l.id, l)) return false; // cycle
      // The parent must sit above l, and everything between them must be inside the parent.
      const pi = layerIndex(layers, p.id);
      if (pi <= i) return false;
      for (let k = i + 1; k < pi; k++) if (!isAncestor(layers, p.id, layers[k]!)) return false;
    }
  }
  // Each group's subtree is contiguous: walk down from it while layers are descendants.
  for (let i = 0; i < layers.length; i++) {
    if (layers[i]!.type !== 'group') continue;
    const start = subtreeStart(layers, i);
    for (let k = 0; k < start; k++) if (isAncestor(layers, layers[i]!.id, layers[k]!)) return false;
  }
  return true;
}

/**
 * Moves layer `id` (with its subtree) so that it ends up directly above `belowId` (null = at the
 * bottom of its new parent) inside `parentId`. Returns the new order (same layer objects; the
 * moved layer's parentId must then be set to `parentId` by the caller), or null if the move is
 * not allowed (into itself, a background or reference into a group, anything below the
 * background, moving the background).
 */
export function moveLayerTo(
  layers: readonly Layer[],
  id: string,
  parentId: string | null,
  belowId: string | null,
): Layer[] | null {
  const i = layerIndex(layers, id);
  if (i < 0) return null;
  const layer = layers[i]!;
  if (layer.type === 'background') return null;
  if (parentId !== null) {
    const p = findLayer(layers, parentId);
    if (!p || p.type !== 'group' || p.id === id || isAncestor(layers, id, p)) return null;
    if (layer.type === 'reference') return null;
  }
  if (belowId !== null) {
    const b = findLayer(layers, belowId);
    if (!b || b.parentId !== parentId || b.id === id) return null;
  }
  const start = subtreeStart(layers, i);
  const block = layers.slice(start, i + 1);
  const rest = [...layers.slice(0, start), ...layers.slice(i + 1)];
  let at: number;
  if (belowId !== null) {
    at = layerIndex(rest, belowId) + 1;
  } else if (parentId !== null) {
    // Bottom of the group = start of the group's subtree.
    at = subtreeStart(rest, layerIndex(rest, parentId));
  } else {
    at = 0;
  }
  if (at === 0 && rest[0]?.type === 'background') at = 1;
  const out = [...rest.slice(0, at), ...block, ...rest.slice(at)];
  // Layer objects keep their identity; the caller sets the new parentId (see LayerOrderCommand).
  const oldParent = layer.parentId;
  layer.parentId = parentId;
  try {
    return layersValid(out) ? out : null;
  } finally {
    layer.parentId = oldParent;
  }
}
