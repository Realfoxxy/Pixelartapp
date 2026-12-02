import { useId, useState } from 'react';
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
import { useSettings, useT } from '../../state/settingsStore';
import { ChevronDownIcon, SwapIcon } from '../icons';
import { AlphaCanvas, HueCanvas, SvCanvas, SwatchCanvas } from './ColorCanvases';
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
  const pickerOpen = useSettings((s) => s.sections['color.picker']);
  const setSection = useSettings((s) => s.setSection);
  const pickerId = useId();

  const commitHsv = (next: Hsv, a = alpha(color)) => {
    const [r, g, b] = hsvToRgb(next);
    const packed = packRgba(r, g, b, a);
    setHsv(next);
    setColor(packed);
  };

  const [or, og, ob] = hsvToRgb(hsv);

  return (
    <div className="colorpanel">
      <div className="swatches">
        <button
          type="button"
          className={`swatch big${slot === 'primary' ? ' active' : ''}`}
          aria-label={t('color.primary')}
          title={t('color.primary')}
          onClick={() => setSlot('primary')}
        >
          <SwatchCanvas color={primary} />
        </button>
        <button
          type="button"
          className={`swatch${slot === 'secondary' ? ' active' : ''}`}
          aria-label={t('color.secondary')}
          title={t('color.secondary')}
          onClick={() => setSlot('secondary')}
        >
          <SwatchCanvas color={secondary} />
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

      <div className="panel-section">
        <button
          type="button"
          className="section-toggle"
          aria-expanded={pickerOpen}
          aria-controls={pickerId}
          onClick={() => setSection('color.picker', !pickerOpen)}
        >
          <span className={`chevron${pickerOpen ? '' : ' closed'}`}>
            <ChevronDownIcon />
          </span>
          {t('color.picker')}
        </button>
        {pickerOpen && (
          <div className="picker" id={pickerId}>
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
          </div>
        )}
      </div>
    </div>
  );
}
