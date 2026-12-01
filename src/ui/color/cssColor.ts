import { alpha, blue, green, red, type Rgba } from '../../core/color';

/** CSS rgba() string for a straight-alpha color (display only). */
export const cssColor = (c: Rgba): string =>
  `rgba(${red(c)}, ${green(c)}, ${blue(c)}, ${alpha(c) / 255})`;
