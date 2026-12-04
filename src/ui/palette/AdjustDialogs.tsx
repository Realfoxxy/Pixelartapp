import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { CURVE_CHANNELS, curveLut, type Adjustment, type CurveChannel } from '../../core/adjust';
import type { Rgba } from '../../core/color';
import { CelPreview } from '../../state/colorOps';
import { useEditor } from '../../state/editorStore';
import { useSettings, useT } from '../../state/settingsStore';
import { ScopeField } from './ScopeField';
import { SwatchCanvas } from '../color/ColorCanvases';
import { HexField } from '../color/ColorPicker';
import { Dialog } from '../Dialog';

export type AdjustKind = 'replace' | 'hsl' | 'brightnessContrast' | 'curve';

/**
 * Live preview on the active cel (selection only, if any): every parameter change recomputes
 * from the original pixels (once per frame); OK records one undo step, Cancel restores.
 */
function usePreview(
  label: string,
  adj: Adjustment,
): { commit: () => void; cancel: () => void; layerCount: number } {
  const doc = useEditor((s) => s.session);
  const scope = useSettings((s) => s.tools.shared.colorScope);
  const [layerCount, setLayerCount] = useState(1);
  const preview = useRef<CelPreview | null>(null);
  const frame = useRef(0);
  const latest = useRef(adj);
  useEffect(() => {
    const p = new CelPreview(doc, label, scope);
    preview.current = p;
    setLayerCount(p.layerCount);
    p.update(latest.current);
    return () => {
      cancelAnimationFrame(frame.current);
      p.cancel(); // no-op after commit
      preview.current = null;
    };
  }, [doc, label, scope]);
  const key = JSON.stringify(adj);
  useEffect(() => {
    latest.current = adj;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => preview.current?.update(latest.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return {
    commit: () => {
      cancelAnimationFrame(frame.current);
      const p = preview.current;
      if (!p) return;
      p.update(latest.current);
      p.commit();
    },
    cancel: () => preview.current?.cancel(),
    layerCount,
  };
}

function RangeField({
  label,
  min,
  max,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="slider-field">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function ColorField({
  label,
  color,
  onChange,
}: {
  label: string;
  color: Rgba;
  onChange: (c: Rgba) => void;
}) {
  const t = useT();
  const primary = useEditor((s) => s.primary);
  const secondary = useEditor((s) => s.secondary);
  return (
    <fieldset className="dialog-stack">
      <legend>{label}</legend>
      <div className="extract-edit">
        <span className="swatch">
          <SwatchCanvas color={color} />
        </span>
        <HexField color={color} onChange={onChange} />
      </div>
      <div className="extract-edit">
        <button type="button" className="btn" onClick={() => onChange(primary)}>
          {t('adjust.usePrimary')}
        </button>
        <button type="button" className="btn" onClick={() => onChange(secondary)}>
          {t('adjust.useSecondary')}
        </button>
      </div>
    </fieldset>
  );
}

/** Editable monotone curve (0–255 both axes). Points are chrome; the dialog shows no user colors. */
function CurveEditor({
  points,
  onChange,
}: {
  points: [number, number][];
  onChange: (p: [number, number][]) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const lastTap = useRef({ i: -1, time: 0 });
  const [active, setActive] = useState(-1);
  const lut = useMemo(() => curveLut(points), [points]);
  const path = useMemo(
    () => Array.from(lut, (v, x) => `${x === 0 ? 'M' : 'L'}${x} ${255 - v}`).join(' '),
    [lut],
  );
  const toCurve = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * 255);
    const y = Math.round((1 - (e.clientY - r.top) / r.height) * 255);
    return [Math.max(0, Math.min(255, x)), Math.max(0, Math.min(255, y))] as [number, number];
  };
  const hit = (x: number, y: number) => {
    const r = ref.current!.getBoundingClientRect();
    const tol = (22 / r.width) * 255;
    let best = -1;
    let bd = tol;
    points.forEach(([px, py], i) => {
      const d = Math.hypot(px - x, py - y);
      if (d <= bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };
  const sorted = (p: [number, number][]) => [...p].sort((a, b) => a[0] - b[0]);
  return (
    <div
      ref={ref}
      className="curve-editor"
      role="application"
      aria-label={t('adjust.curveArea')}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const [x, y] = toCurve(e);
        let i = hit(x, y);
        const now = performance.now();
        if (
          i >= 0 &&
          lastTap.current.i === i &&
          now - lastTap.current.time < 350 &&
          points.length > 2
        ) {
          onChange(points.filter((_, k) => k !== i));
          lastTap.current = { i: -1, time: 0 };
          drag.current = null;
          setActive(-1);
          return;
        }
        if (i < 0) {
          const next = sorted([...points, [x, y]]);
          i = next.findIndex((p) => p[0] === x && p[1] === y);
          onChange(next);
        }
        lastTap.current = { i, time: now };
        drag.current = i;
        setActive(i);
      }}
      onPointerMove={(e) => {
        const i = drag.current;
        if (i === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const [x, y] = toCurve(e);
        // Points keep their order: x stays between the neighbours.
        const lo = i > 0 ? points[i - 1]![0] + 1 : 0;
        const hi = i < points.length - 1 ? points[i + 1]![0] - 1 : 255;
        const next = points.map((p, k) =>
          k === i ? ([Math.max(lo, Math.min(hi, x)), y] as [number, number]) : p,
        );
        onChange(next);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
    >
      <svg viewBox="0 0 255 255" preserveAspectRatio="none" aria-hidden="true">
        <path
          className="curve-grid"
          d="M64 0V255M128 0V255M191 0V255M0 64H255M0 128H255M0 191H255"
          vectorEffect="non-scaling-stroke"
        />
        <path className="curve-line" d={path} vectorEffect="non-scaling-stroke" />
      </svg>
      <svg viewBox="0 0 255 255" preserveAspectRatio="none" aria-hidden="true">
        {points.map(([x, y], i) => (
          <ellipse
            key={i}
            className={`curve-point${i === active ? ' active' : ''}`}
            cx={x}
            cy={255 - y}
            rx={10}
            ry={10}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </div>
  );
}

const TITLES: Record<AdjustKind, Parameters<ReturnType<typeof useT>>[0]> = {
  replace: 'adjust.replace',
  hsl: 'adjust.hsl',
  brightnessContrast: 'adjust.brightnessContrast',
  curve: 'adjust.curve',
};

/** One dialog for every adjustment with parameters. */
export function AdjustDialog({ kind, onClose }: { kind: AdjustKind; onClose: () => void }) {
  const t = useT();
  const primary = useEditor((s) => s.primary);
  const secondary = useEditor((s) => s.secondary);
  const [from, setFrom] = useState<Rgba>(primary);
  const [to, setTo] = useState<Rgba>(secondary);
  const [tolerance, setTolerance] = useState(0);
  const [hue, setHue] = useState(0);
  const [sat, setSat] = useState(0);
  const [light, setLight] = useState(0);
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [channel, setChannel] = useState<CurveChannel>('rgb');
  const [points, setPoints] = useState<[number, number][]>([
    [0, 0],
    [255, 255],
  ]);
  const adj: Adjustment =
    kind === 'replace'
      ? { kind, from, to, tolerance }
      : kind === 'hsl'
        ? { kind, hue, saturation: sat, lightness: light }
        : kind === 'brightnessContrast'
          ? { kind, brightness, contrast }
          : { kind, channel, points };
  const title = t(TITLES[kind]).replace(/…$/, '');
  const { commit, cancel, layerCount } = usePreview(title, adj);
  const ok = () => {
    commit();
    onClose();
  };
  const close = () => {
    cancel();
    onClose();
  };
  return (
    <Dialog title={title} onClose={close} onConfirm={ok}>
      <div className="dialog-stack">
        <p className="hint">{t('adjust.scope')}</p>
        <ScopeField />
        {layerCount === 0 && <p className="hint">{t('scope.locked')}</p>}
        {kind === 'replace' && (
          <>
            <ColorField label={t('adjust.from')} color={from} onChange={setFrom} />
            <ColorField label={t('adjust.to')} color={to} onChange={setTo} />
            <RangeField
              label={t('adjust.tolerance', { value: tolerance })}
              min={0}
              max={255}
              value={tolerance}
              onChange={setTolerance}
            />
          </>
        )}
        {kind === 'hsl' && (
          <>
            <RangeField
              label={t('adjust.hue', { value: hue })}
              min={-180}
              max={180}
              value={hue}
              onChange={setHue}
            />
            <RangeField
              label={t('adjust.saturation', { value: sat })}
              min={-100}
              max={100}
              value={sat}
              onChange={setSat}
            />
            <RangeField
              label={t('adjust.lightness', { value: light })}
              min={-100}
              max={100}
              value={light}
              onChange={setLight}
            />
          </>
        )}
        {kind === 'brightnessContrast' && (
          <>
            <RangeField
              label={t('adjust.brightness', { value: brightness })}
              min={-100}
              max={100}
              value={brightness}
              onChange={setBrightness}
            />
            <RangeField
              label={t('adjust.contrast', { value: contrast })}
              min={-100}
              max={100}
              value={contrast}
              onChange={setContrast}
            />
          </>
        )}
        {kind === 'curve' && (
          <>
            <label className="field">
              <span>{t('adjust.channel')}</span>
              <select value={channel} onChange={(e) => setChannel(e.target.value as CurveChannel)}>
                {CURVE_CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {t(`adjust.channel.${c}`)}
                  </option>
                ))}
              </select>
            </label>
            <CurveEditor points={points} onChange={setPoints} />
            <p className="hint">{t('adjust.curveHint')}</p>
            <div>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  setPoints([
                    [0, 0],
                    [255, 255],
                  ])
                }
              >
                {t('adjust.reset')}
              </button>
            </div>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={ok}>
            {t('common.ok')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
