import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  alpha,
  blue,
  green,
  hsvToRgb,
  packRgba,
  parseHex,
  red,
  rgbToHsv,
  toHex,
  type Hsv,
  type Rgba,
} from '../../core/color';
import { useT } from '../../state/settingsStore';
import { AlphaCanvas, HueCanvas, SvCanvas } from './ColorCanvases';
import { DragArea } from './Slider';

/** Keeps hue/saturation stable while editing (grey and black have no hue of their own). */
export function useHsv(color: Rgba): [Hsv, (hsv: Hsv) => void] {
  const [state, setState] = useState(() => ({
    color,
    hsv: rgbToHsv(red(color), green(color), blue(color)),
  }));
  let hsv = state.hsv;
  if (state.color !== color) {
    // Color changed from outside (swap, hex, eyedropper): re-derive, keep hue if it is undefined.
    const next = rgbToHsv(red(color), green(color), blue(color));
    hsv =
      next.s === 0 || next.v === 0
        ? { ...next, h: state.hsv.h, s: next.v === 0 ? state.hsv.s : next.s }
        : next;
    setState({ color, hsv });
  }
  return [hsv, (h) => setState((s) => ({ ...s, hsv: h }))];
}

/** Hex input that edits a color (accepts #rgb, #rrggbb, #rrggbbaa). */
export function HexField({ color, onChange }: { color: Rgba; onChange: (c: Rgba) => void }) {
  const t = useT();
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  return (
    <label className="hex-field">
      <span>{t('color.hex')}</span>
      <input
        className="mono"
        value={hexDraft ?? toHex(color)}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        maxLength={9}
        onFocus={() => setHexDraft(toHex(color))}
        onChange={(e) => {
          setHexDraft(e.target.value);
          const parsed =
            e.target.value.replace('#', '').length >= 6 ? parseHex(e.target.value) : null;
          if (parsed !== null) onChange(parsed);
        }}
        onBlur={() => setHexDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}

/** HSV square, hue and alpha bars and a hex field for one color. */
export function ColorPicker({
  color,
  onChange,
  extra,
}: {
  color: Rgba;
  onChange: (c: Rgba) => void;
  /** Extra controls at the end of the hex row. */
  extra?: ReactNode;
}) {
  const t = useT();
  const [hsv, setHsv] = useHsv(color);
  const commitHsv = (next: Hsv, a = alpha(color)) => {
    const [r, g, b] = hsvToRgb(next);
    setHsv(next);
    onChange(packRgba(r, g, b, a));
  };
  const [or, og, ob] = hsvToRgb(hsv);
  return (
    <div className="picker">
      <DragArea
        className="sv-area"
        label={t('color.saturationValue')}
        onChange={(x, y) => commitHsv({ h: hsv.h, s: x, v: 1 - y })}
      >
        <SvCanvas hue={hsv.h} />
        <span
          className="sv-thumb"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
        />
      </DragArea>
      <DragArea
        className="bar"
        label={t('color.hue')}
        onChange={(x) => commitHsv({ ...hsv, h: Math.min(359.999, x * 360) })}
      >
        <HueCanvas />
        <span className="bar-thumb" style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </DragArea>
      <DragArea
        className="bar"
        label={t('color.alpha')}
        onChange={(x) => commitHsv(hsv, Math.round(x * 255))}
      >
        <AlphaCanvas r={or} g={og} b={ob} />
        <span className="bar-thumb" style={{ left: `${(alpha(color) / 255) * 100}%` }} />
      </DragArea>
      <div className="color-row">
        <HexField color={color} onChange={onChange} />
        <span className="alpha-value mono" title={t('color.alpha')}>
          α {alpha(color)}
        </span>
        {extra}
      </div>
    </div>
  );
}
