import { alpha, blue, green, red, type Rgba } from '../../core/color';
import { paintHue, paintOverChecker, paintSv } from './colorPaint';
import { PaintCanvas } from './PaintCanvas';

/** Checker square size in CSS px for swatches and the alpha bar. */
const CHECK_CSS = 6;

/** A user color over a checkerboard (exact when opaque). */
export function SwatchCanvas({ color }: { color: Rgba }) {
  return (
    <PaintCanvas
      token={color}
      paint={(d, w, h, dpr) =>
        paintOverChecker(
          d,
          w,
          h,
          red(color),
          green(color),
          blue(color),
          alpha(color),
          CHECK_CSS * dpr,
        )
      }
    />
  );
}

/** Saturation/value square for one hue. */
export function SvCanvas({ hue }: { hue: number }) {
  return <PaintCanvas token={hue} paint={(d, w, h) => paintSv(d, w, h, hue)} />;
}

/** Hue strip (repaints only on resize). */
export function HueCanvas() {
  return <PaintCanvas token={0} paint={paintHue} />;
}

/** Transparent → opaque ramp of an RGB color over a checkerboard. */
export function AlphaCanvas({ r, g, b }: { r: number; g: number; b: number }) {
  return (
    <PaintCanvas
      token={`${r},${g},${b}`}
      paint={(d, w, h, dpr) => paintOverChecker(d, w, h, r, g, b, -1, CHECK_CSS * dpr)}
    />
  );
}
