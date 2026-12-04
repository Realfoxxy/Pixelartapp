import type { KeyboardEvent } from 'react';
import { alpha, blue, green, hslToRgb, packRgba, red, rgbToHsl, type Rgba } from '../../core/color';
import type { StringKey } from '../../i18n';
import { useT } from '../../state/settingsStore';
import { paintGradient } from './colorPaint';
import { PaintCanvas } from './PaintCanvas';
import { DragArea } from './Slider';

const CHECK_CSS = 6;

interface Channel {
  key: string;
  label: StringKey;
  short: string;
  max: number;
  value: number;
  /** Color with this channel set to v. */
  with: (v: number) => Rgba;
}

/** One labelled slider: gradient bar (canvas, shows user colors) + numeric field. */
function ChannelSlider({ ch, onChange }: { ch: Channel; onChange: (c: Rgba) => void }) {
  const t = useT();
  const set = (v: number) => onChange(ch.with(Math.max(0, Math.min(ch.max, Math.round(v)))));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') set(ch.value + step);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') set(ch.value - step);
    else return;
    e.preventDefault();
  };
  return (
    <div className="channel">
      <span className="channel-label mono" aria-hidden="true">
        {ch.short}
      </span>
      <DragArea
        className="bar slim"
        label={t(ch.label)}
        onChange={(x) => set(x * ch.max)}
        onKey={onKey}
      >
        <PaintCanvas
          token={`${ch.key}:${ch.with(0)}:${ch.with(ch.max)}`}
          paint={(d, w, h, dpr) =>
            paintGradient(d, w, h, (u) => ch.with(Math.round(u * ch.max)), CHECK_CSS * dpr)
          }
        />
        <span className="bar-thumb" style={{ left: `${(ch.value / ch.max) * 100}%` }} />
      </DragArea>
      <input
        className="channel-value mono"
        type="number"
        inputMode="numeric"
        min={0}
        max={ch.max}
        value={Math.round(ch.value)}
        aria-label={t(ch.label)}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) set(v);
        }}
      />
    </div>
  );
}

/** RGB, HSL and alpha sliders for one color. */
export function ColorSliders({ color, onChange }: { color: Rgba; onChange: (c: Rgba) => void }) {
  const r = red(color),
    g = green(color),
    b = blue(color),
    a = alpha(color);
  const hsl = rgbToHsl(r, g, b);
  const fromHsl = (h: number, s: number, l: number) => {
    const [nr, ng, nb] = hslToRgb({ h, s, l });
    return packRgba(nr, ng, nb, a);
  };
  const channels: Channel[] = [
    {
      key: 'r',
      label: 'color.red',
      short: 'R',
      max: 255,
      value: r,
      with: (v) => packRgba(v, g, b, a),
    },
    {
      key: 'g',
      label: 'color.green',
      short: 'G',
      max: 255,
      value: g,
      with: (v) => packRgba(r, v, b, a),
    },
    {
      key: 'b',
      label: 'color.blue',
      short: 'B',
      max: 255,
      value: b,
      with: (v) => packRgba(r, g, v, a),
    },
    {
      key: 'h',
      label: 'color.hue',
      short: 'H',
      max: 360,
      value: hsl.h,
      with: (v) => fromHsl(v % 360, hsl.s || 1, hsl.l),
    },
    {
      key: 's',
      label: 'color.saturation',
      short: 'S',
      max: 100,
      value: hsl.s * 100,
      with: (v) => fromHsl(hsl.h, v / 100, hsl.l),
    },
    {
      key: 'l',
      label: 'color.lightness',
      short: 'L',
      max: 100,
      value: hsl.l * 100,
      with: (v) => fromHsl(hsl.h, hsl.s, v / 100),
    },
    {
      key: 'a',
      label: 'color.alpha',
      short: 'A',
      max: 255,
      value: a,
      with: (v) => packRgba(r, g, b, v),
    },
  ];
  return (
    <div className="sliders">
      {channels.map((ch) => (
        <ChannelSlider key={ch.key} ch={ch} onChange={onChange} />
      ))}
    </div>
  );
}
