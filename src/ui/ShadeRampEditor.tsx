import { toHex } from '../core/color';
import { MAX_RAMP } from '../core/ink';
import { useEditor, useSessionRevision } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import { shadeRampOf } from '../tools/stroke';
import type { ToolOptions } from '../tools/toolOptions';
import { SwatchCanvas } from './color/ColorCanvases';
import { PlusIcon } from './icons';
import { paletteOwner, usePaletteUi } from './palette/paletteUiStore';
import { Group, Toggle } from './optionControls';

/** Shading ink ramp editor (one ramp shared by all tools: it belongs to the palette). */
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

export function ShadeRamp({ o, set }: { o: ToolOptions; set: (p: Partial<ToolOptions>) => void }) {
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
