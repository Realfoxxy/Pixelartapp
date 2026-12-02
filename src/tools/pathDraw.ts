import type { Brush } from '../core/brush';
import type { Painter } from '../core/painter';
import { PathBuffer } from '../core/path';
import { evenStaircase, removeLCorners } from '../core/pixelPerfect';
import type { PixelPerfectTool, ToolOptions } from './toolOptions';

export type PixelPerfectMode = 'off' | 'corners' | 'staircase';

/** Pixel-perfect mode for a tool stroke: only for 1 px brushes, and only if enabled for it. */
export function pixelPerfectMode(
  o: ToolOptions,
  tool: PixelPerfectTool,
  brush: Brush,
): PixelPerfectMode {
  if (!o.pixelPerfect || !o.pixelPerfectTools[tool] || brush.span !== 1) return 'off';
  return o.pixelPerfectStrength;
}

/**
 * Draws a whole pixel path (line, curve) with a brush after the pixel-perfect filters.
 * The scratch path is reused, so redrawing on every move allocates only when a path grows.
 */
export class PathDrawer {
  private readonly tmp = new PathBuffer();

  draw(painter: Painter, path: PathBuffer, brush: Brush, mode: PixelPerfectMode): void {
    let p = path;
    if (mode !== 'off') {
      removeLCorners(path);
      if (mode === 'staircase') {
        evenStaircase(path, this.tmp);
        p = this.tmp;
      }
    }
    for (let i = 0; i < p.n; i++) painter.stamp(p.xs[i]!, p.ys[i]!, brush);
  }
}
