import { toHex } from '../../core/color';
import { useEditor } from '../../state/editorStore';
import { useSettings, useT } from '../../state/settingsStore';
import { ActionButton } from '../ActionButton';
import { PaletteSection, PaletteSwitcher } from '../palette/PaletteSection';
import { SwatchCanvas } from './ColorCanvases';
import { ColorPicker } from './ColorPicker';
import { ColorSliders } from './ColorSliders';
import { Section } from './Section';

/** Last used colors (one row of touch-sized swatches). */
function RecentColors() {
  const t = useT();
  const recent = useSettings((s) => s.recentColors);
  const setSlotColor = useEditor((s) => s.setSlotColor);
  if (recent.length === 0) return null;
  return (
    <div className="recent" role="group" aria-label={t('color.recent')}>
      {recent.map((c) => (
        <button
          key={c}
          type="button"
          className="swatch"
          title={toHex(c)}
          aria-label={t('color.setFromRecent', { hex: toHex(c) })}
          onClick={() => setSlotColor(c)}
        >
          <SwatchCanvas color={c} />
        </button>
      ))}
    </div>
  );
}

/**
 * Color panel: current colors, then collapsible sections (picker, sliders, palette). With the
 * picker and sliders collapsed, the palette alone is enough to draw (palette-only use).
 */
export function ColorPanel() {
  const t = useT();
  const primary = useEditor((s) => s.primary);
  const secondary = useEditor((s) => s.secondary);
  const slot = useEditor((s) => s.colorSlot);
  const setColorSlot = useEditor((s) => s.setColorSlot);
  const setSlotColor = useEditor((s) => s.setSlotColor);
  const color = slot === 'primary' ? primary : secondary;

  return (
    <div className="colorpanel">
      <div className="swatches">
        <button
          type="button"
          className={`swatch big${slot === 'primary' ? ' active' : ''}`}
          aria-label={t('color.primary')}
          aria-pressed={slot === 'primary'}
          title={t('color.primary')}
          onClick={() => setColorSlot('primary')}
        >
          <SwatchCanvas color={primary} />
        </button>
        <button
          type="button"
          className={`swatch${slot === 'secondary' ? ' active' : ''}`}
          aria-label={t('color.secondary')}
          aria-pressed={slot === 'secondary'}
          title={t('color.secondary')}
          onClick={() => setColorSlot('secondary')}
        >
          <SwatchCanvas color={secondary} />
        </button>
        <ActionButton id="color.swap" />
      </div>
      <div className="color-sections">
        <Section id="color.picker" title="color.picker">
          <ColorPicker color={color} onChange={setSlotColor} />
          <RecentColors />
        </Section>
        <Section id="color.sliders" title="color.sliders">
          <ColorSliders color={color} onChange={setSlotColor} />
        </Section>
        <Section id="color.palette" title="color.palette" extra={<PaletteSwitcher />}>
          <PaletteSection />
        </Section>
      </div>
    </div>
  );
}
