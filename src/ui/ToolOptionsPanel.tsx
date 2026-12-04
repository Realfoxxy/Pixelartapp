import { useState, type ReactNode } from 'react';
import { MAX_BRUSH_SIZE, MIN_BRUSH_SIZE } from '../core/brush';
import { toHex } from '../core/color';
import { INK_MODES, MAX_RAMP, type InkMode } from '../core/ink';
import type { StringKey } from '../i18n';
import { useEditor, useSessionRevision } from '../state/editorStore';
import { useSettings, useT } from '../state/settingsStore';
import { createTools } from '../tools/index';
import type { ToolOptionsSchema } from '../tools/tool';
import { SPRAY_RADIUS_MAX, type ToolOptions } from '../tools/toolOptions';
import type { PerToolOptions, SharedToolOptions } from '../tools/toolSettings';
import { useActiveToolOptions } from '../state/toolState';

const SHARED_KEYS = new Set<string>([
  'colorScope',
  'shadeRamp',
  'shadeUsePalette',
  'shadePaletteFrom',
  'shadePaletteTo',
]);

/** Applies an options patch: shared keys (shading ramp, scope) to all tools, the rest per tool. */
function setOptions(patch: Partial<ToolOptions>): void {
  const st = useSettings.getState();
  const shared: Partial<SharedToolOptions> = {};
  const own: Partial<PerToolOptions> = {};
  for (const [k, v] of Object.entries(patch)) {
    (SHARED_KEYS.has(k) ? (shared as Record<string, unknown>) : (own as Record<string, unknown>))[
      k
    ] = v;
  }
  if (Object.keys(shared).length) st.setSharedToolOptions(shared);
  if (Object.keys(own).length) st.setToolOptions(useEditor.getState().tool, own);
}
import { ActionButton } from './ActionButton';
import { shadeRampOf } from '../tools/stroke';
import { paletteOwner, usePaletteUi } from './palette/paletteUiStore';
import { SwatchCanvas } from './color/ColorCanvases';
import { PlusIcon, SettingsIcon } from './icons';

/** Which option groups each tool shows (from the tools' own schemas). */
const SCHEMAS: Record<string, ToolOptionsSchema> = Object.fromEntries(
  Object.values(createTools()).map((t) => [t.id, t.options]),
);

const HINTS: Partial<Record<string, StringKey>> = {
  curve: 'curve.hint',
  polygon: 'polygon.hint',
  zoom: 'zoom.hint',
  rectSelect: 'select.hint',
};

function Group({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="opt-group" role="group" aria-label={label}>
      {label && <span className="panel-label">{label}</span>}
      {children}
    </div>
  );
}

/** A two-state (or n-state) segmented control: one pressed button per value. */
function Segmented<T extends string | number | boolean>({
  value,
  items,
  onChange,
}: {
  value: T;
  items: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <span className="segmented">
      {items.map((it) => (
        <button
          key={String(it.value)}
          type="button"
          className={`btn${value === it.value ? ' active' : ''}`}
          aria-pressed={value === it.value}
          onClick={() => onChange(it.value)}
        >
          {it.label}
        </button>
      ))}
    </span>
  );
}

function Toggle({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      className={`btn opt-toggle${on ? ' active' : ''}`}
      aria-pressed={on}
      onClick={() => onChange(!on)}
    >
      {label}
    </button>
  );
}

/** Slider + number field (touch-sized), clamped. */
function Range({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const set = (v: number) => {
    if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, Math.round(v))));
  };
  return (
    <Group label={label}>
      <input
        type="range"
        className="opt-range"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => set(Number(e.target.value))}
      />
      <input
        className="size-input mono"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => set(Number(e.target.value))}
      />
    </Group>
  );
}

/** Shading ramp taken from a range of the active palette's swatches ("Use palette ramp"). */
function PaletteRamp({ o, set }: { o: ToolOptions; set: (p: Partial<ToolOptions>) => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const pal = doc.palette;
  const n = pal.colors.length;
  const ramp = shadeRampOf(doc, o);
  const sel = usePaletteUi((s) => (s.owner === paletteOwner(doc) ? s.selected : null)) ?? [];
  const swatchSelect = (
    value: number,
    key: 'shadePaletteFrom' | 'shadePaletteTo',
    label: string,
  ) => (
    <label className="opt-group">
      <span className="opt-hint">{label}</span>
      <select
        value={Math.min(value, Math.max(0, n - 1))}
        onChange={(e) => set({ [key]: Number(e.target.value) })}
      >
        {pal.colors.map((c, i) => (
          <option key={i} value={i}>
            {i}: {toHex(c)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Group label={t('shade.ramp')}>
      <Toggle on label={t('shade.usePalette')} onChange={() => set({ shadeUsePalette: false })} />
      {n > 0 && swatchSelect(o.shadePaletteFrom, 'shadePaletteFrom', t('shade.paletteFrom'))}
      {n > 0 && swatchSelect(o.shadePaletteTo, 'shadePaletteTo', t('shade.paletteTo'))}
      {sel.length >= 2 && (
        <button
          type="button"
          className="btn"
          onClick={() => set({ shadePaletteFrom: sel[0]!, shadePaletteTo: sel[sel.length - 1]! })}
        >
          {t('shade.fromSelection')}
        </button>
      )}
      {ramp.map((c, i) => (
        <span key={`${i}-${c}`} className="swatch-mini" title={toHex(c)}>
          <SwatchCanvas color={c} />
        </span>
      ))}
      <span className="opt-hint">
        {t('shade.paletteRange', {
          from: Math.min(o.shadePaletteFrom, Math.max(0, n - 1)),
          to: Math.min(o.shadePaletteTo, Math.max(0, n - 1)),
          name: pal.name,
        })}
      </span>
    </Group>
  );
}

function ShadeRamp({ o, set }: { o: ToolOptions; set: (p: Partial<ToolOptions>) => void }) {
  const t = useT();
  const primary = useEditor((s) => s.primary);
  const ramp = o.shadeRamp;
  if (o.shadeUsePalette) return <PaletteRamp o={o} set={set} />;
  return (
    <Group label={t('shade.ramp')}>
      <Toggle
        on={false}
        label={t('shade.usePalette')}
        onChange={() => set({ shadeUsePalette: true })}
      />
      {ramp.length === 0 && <span className="opt-hint">{t('shade.empty')}</span>}
      {ramp.map((c, i) => (
        <button
          key={`${i}-${c}`}
          type="button"
          className="btn icon ramp-swatch"
          aria-label={t('shade.remove', { color: toHex(c) })}
          title={t('shade.remove', { color: toHex(c) })}
          onClick={() => set({ shadeRamp: ramp.filter((_, j) => j !== i) })}
        >
          <span className="swatch-mini">
            <SwatchCanvas color={c} />
          </span>
        </button>
      ))}
      <button
        type="button"
        className="btn icon"
        aria-label={t('shade.add')}
        title={t('shade.add')}
        disabled={ramp.length >= MAX_RAMP}
        onClick={() => set({ shadeRamp: [...ramp, primary] })}
      >
        <PlusIcon />
      </button>
      {ramp.length > 0 && (
        <button type="button" className="btn" onClick={() => set({ shadeRamp: [] })}>
          {t('shade.clear')}
        </button>
      )}
    </Group>
  );
}

/**
 * Context toolbar: the options of the current tool. Wraps to several rows on narrow panels;
 * every control is a 44 px touch target.
 */
export function ToolOptionsPanel() {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const session = useEditor((s) => s.session);
  useSessionRevision(session);
  const o = useActiveToolOptions();
  const size = o.brushSize;
  const shape = o.brushShape;
  const setSize = (v: number) => useSettings.getState().setToolSize(tool, v);
  const set = setOptions;
  const [ppMore, setPpMore] = useState(false);
  const schema = SCHEMAS[tool] ?? {};
  const hint = HINTS[tool];
  const pending = session.pendingEdit !== null;

  return (
    <div className="tool-options">
      {schema.brushSize && (
        <Group label={t('brush.size')}>
          <ActionButton id="brush.smaller" disabled={size <= MIN_BRUSH_SIZE} />
          <input
            className="size-input mono"
            type="number"
            inputMode="numeric"
            min={MIN_BRUSH_SIZE}
            max={MAX_BRUSH_SIZE}
            value={size}
            aria-label={t('brush.size')}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v > 0) setSize(v);
            }}
          />
          <ActionButton id="brush.bigger" disabled={size >= MAX_BRUSH_SIZE} />
        </Group>
      )}
      {schema.brushShape && (
        <Group>
          <ActionButton id="brush.square" active={shape === 'square'} />
          <ActionButton id="brush.circle" active={shape === 'circle'} />
          <ActionButton id="brush.line" active={shape === 'line'} />
          {shape === 'line' && (
            <input
              className="size-input mono"
              type="number"
              inputMode="numeric"
              min={0}
              max={179}
              value={o.brushAngle}
              aria-label={t('brush.angle')}
              title={t('brush.angle')}
              onChange={(e) => set({ brushAngle: Number(e.target.value) })}
            />
          )}
        </Group>
      )}
      {schema.pixelPerfect && (
        <Group>
          <ActionButton id="tool.pixelPerfect" active={o.pixelPerfect} />
          <button
            type="button"
            className={`btn icon${ppMore ? ' active' : ''}`}
            aria-label={t('pp.settings')}
            title={t('pp.settings')}
            aria-expanded={ppMore}
            onClick={() => setPpMore(!ppMore)}
          >
            <SettingsIcon />
          </button>
        </Group>
      )}
      {schema.pixelPerfect && ppMore && (
        <Group label={t('pp.strength')}>
          <Segmented
            value={o.pixelPerfectStrength}
            items={[
              { value: 'corners', label: t('pp.corners') },
              { value: 'staircase', label: t('pp.staircase') },
            ]}
            onChange={(v) => set({ pixelPerfectStrength: v })}
          />
          <span className="opt-hint">{t('pp.hint')}</span>
        </Group>
      )}
      {schema.lineSnap && (
        <Toggle on={o.lineSnap} label={t('line.snap')} onChange={(v) => set({ lineSnap: v })} />
      )}
      {schema.fill && (
        <Segmented
          value={o.shapeFilled}
          items={[
            { value: false, label: t('shape.outline') },
            { value: true, label: t('shape.filled') },
          ]}
          onChange={(v) => set({ shapeFilled: v })}
        />
      )}
      {schema.shape && (
        <Group>
          <Toggle
            on={o.shapeFromCenter}
            label={t('shape.fromCenter')}
            onChange={(v) => set({ shapeFromCenter: v })}
          />
          <Toggle
            on={o.shapeSquare}
            label={t('shape.square')}
            onChange={(v) => set({ shapeSquare: v })}
          />
        </Group>
      )}
      {schema.bucket && (
        <>
          <Segmented
            value={o.bucketContiguous}
            items={[
              { value: true, label: t('bucket.contiguous') },
              { value: false, label: t('bucket.global') },
            ]}
            onChange={(v) => set({ bucketContiguous: v })}
          />
          <Range
            label={t('bucket.tolerance')}
            value={o.bucketTolerance}
            min={0}
            max={255}
            onChange={(v) => set({ bucketTolerance: v })}
          />
          <Group label={t('bucket.connectivity')}>
            <Segmented
              value={o.bucketConnectivity}
              items={[
                { value: 4, label: t('bucket.conn4') },
                { value: 8, label: t('bucket.conn8') },
              ]}
              onChange={(v) => set({ bucketConnectivity: v })}
            />
          </Group>
          <Toggle
            on={o.bucketSampleAll}
            label={t('bucket.sampleAll')}
            onChange={(v) => set({ bucketSampleAll: v })}
          />
        </>
      )}
      {schema.spray && (
        <>
          <Range
            label={t('spray.radius')}
            value={o.sprayRadius}
            min={1}
            max={SPRAY_RADIUS_MAX}
            onChange={(v) => set({ sprayRadius: v })}
          />
          <Range
            label={t('spray.density')}
            value={o.sprayDensity}
            min={1}
            max={100}
            onChange={(v) => set({ sprayDensity: v })}
          />
        </>
      )}
      {schema.sample && (
        <Group label={t('sample.title')}>
          <Segmented
            value={o.eyedropperSample}
            items={[
              { value: 'layer', label: t('sample.layer') },
              { value: 'merged', label: t('sample.merged') },
              { value: 'reference', label: t('sample.reference') },
            ]}
            onChange={(v) => set({ eyedropperSample: v })}
          />
        </Group>
      )}
      {schema.zoom && (
        <Toggle on={o.zoomOut} label={t('zoom.out')} onChange={(v) => set({ zoomOut: v })} />
      )}
      {tool === 'rectSelect' && (
        <Group>
          <ActionButton id="select.all" />
          <ActionButton id="select.none" />
        </Group>
      )}
      {schema.ink && (
        <Group label={t('ink.title')}>
          <select
            value={o.ink}
            aria-label={t('ink.title')}
            onChange={(e) => set({ ink: e.target.value as InkMode })}
          >
            {INK_MODES.map((m) => (
              <option key={m} value={m}>
                {t(`ink.${m}`)}
              </option>
            ))}
          </select>
        </Group>
      )}
      {schema.ink && o.ink === 'shading' && <ShadeRamp o={o} set={set} />}
      {pending && (
        <Group>
          <ActionButton id="shape.commit" className="btn icon primary" />
          <ActionButton id="shape.cancel" />
        </Group>
      )}
      {hint && <span className="opt-hint">{t(hint)}</span>}
      <ActionButton id="tool.resetOptions" />
    </div>
  );
}
