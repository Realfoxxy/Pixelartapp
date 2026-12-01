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
import { useEditor } from '../../state/editorStore';
import { useT } from '../../state/settingsStore';
import { SwapIcon } from '../icons';
import { cssColor } from './cssColor';
import { DragArea } from './Slider';

/** Keeps hue/saturation stable while editing (grey and black have no hue of their own). */
function useHsv(color: Rgba): [Hsv, (hsv: Hsv) => void] {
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

export function ColorPanel() {
  const t = useT();
  const primary = useEditor((s) => s.primary);
  const secondary = useEditor((s) => s.secondary);
  const setPrimary = useEditor((s) => s.setPrimary);
  const setSecondary = useEditor((s) => s.setSecondary);
  const swap = useEditor((s) => s.swapColors);
  const [slot, setSlot] = useState<'primary' | 'secondary'>('primary');
  const color = slot === 'primary' ? primary : secondary;
  const setColor = slot === 'primary' ? setPrimary : setSecondary;
  const [hsv, setHsv] = useHsv(color);
  const [hexDraft, setHexDraft] = useState<string | null>(null);

  const commitHsv = (next: Hsv, a = alpha(color)) => {
    const [r, g, b] = hsvToRgb(next);
    const packed = packRgba(r, g, b, a);
    setHsv(next);
    setColor(packed);
  };

  const hueColor = (() => {
    const [r, g, b] = hsvToRgb({ h: hsv.h, s: 1, v: 1 });
    return `rgb(${r}, ${g}, ${b})`;
  })();
  const opaque = (() => {
    const [r, g, b] = hsvToRgb(hsv);
    return `rgb(${r}, ${g}, ${b})`;
  })();

  return (
    <aside className="colorpanel" aria-label={t('color.title')}>
      <div className="swatches">
        <button
          type="button"
          className={`swatch big checker${slot === 'primary' ? ' active' : ''}`}
          aria-label={t('color.primary')}
          title={t('color.primary')}
          onClick={() => setSlot('primary')}
        >
          <span style={{ background: cssColor(primary) }} />
        </button>
        <button
          type="button"
          className={`swatch checker${slot === 'secondary' ? ' active' : ''}`}
          aria-label={t('color.secondary')}
          title={t('color.secondary')}
          onClick={() => setSlot('secondary')}
        >
          <span style={{ background: cssColor(secondary) }} />
        </button>
        <button
          type="button"
          className="btn icon"
          aria-label={t('color.swap')}
          title={t('color.swap')}
          onClick={swap}
        >
          <SwapIcon />
        </button>
      </div>

      <DragArea
        className="sv-area"
        label={t('color.saturationValue')}
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hueColor})`,
        }}
        onChange={(x, y) => commitHsv({ h: hsv.h, s: x, v: 1 - y })}
      >
        <span
          className="sv-thumb"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: opaque }}
        />
      </DragArea>

      <DragArea
        className="bar hue-bar"
        label={t('color.hue')}
        onChange={(x) => commitHsv({ ...hsv, h: Math.min(359.999, x * 360) })}
      >
        <span className="bar-thumb" style={{ left: `${(hsv.h / 360) * 100}%` }} />
      </DragArea>

      <DragArea
        className="bar checker"
        label={t('color.alpha')}
        onChange={(x) => commitHsv(hsv, Math.round(x * 255))}
      >
        <span
          className="bar-fill"
          style={{ background: `linear-gradient(to right, transparent, ${opaque})` }}
        />
        <span className="bar-thumb" style={{ left: `${(alpha(color) / 255) * 100}%` }} />
      </DragArea>

      <div className="color-row">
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
              if (parsed !== null) setColor(parsed);
            }}
            onBlur={() => setHexDraft(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
        <span className="alpha-value mono" title={t('color.alpha')}>
          α {alpha(color)}
        </span>
      </div>
    </aside>
  );
}
