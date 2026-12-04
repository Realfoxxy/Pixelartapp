import type { Rgba } from '../../core/color';
import { paintStrip } from '../color/colorPaint';
import { PaintCanvas } from '../color/PaintCanvas';

/** A row of palette colors (preview strip; drawn on canvas, never themed). */
export function Strip({ colors, tall = false }: { colors: readonly Rgba[]; tall?: boolean }) {
  return (
    <span className={`swatch-strip${tall ? ' tall' : ''}`} aria-hidden="true">
      <PaintCanvas
        token={colors.join(',')}
        paint={(d, w, h, dpr) => paintStrip(d, w, h, colors, 6 * dpr)}
      />
    </span>
  );
}
