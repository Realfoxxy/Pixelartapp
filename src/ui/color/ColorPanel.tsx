import { toHex } from '../../core/color';
import { useEditor } from '../../state/editorStore';
import { useSettings, useT } from '../../state/settingsStore';
import { SwatchCanvas } from './ColorCanvases';
import { ColorPicker } from './ColorPicker';
import { ColorSliders } from './ColorSliders';
import { SlidersIcon } from '../icons';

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
 * Color panel: picker (always open: the panel itself collapses), recent colors and the
 * sliders (toggled from the hex row, state saved). Current colors and Swap live in the Palette
 * panel header.
 */
export function ColorPanel() {
  const t = useT();
  const slot = useEditor((s) => s.colorSlot);
  const color = useEditor((s) => (s.colorSlot === 'primary' ? s.primary : s.secondary));
  const setSlotColor = useEditor((s) => s.setSlotColor);
  const sliders = useSettings((s) => s.sections['color.sliders']);
  const setSection = useSettings((s) => s.setSection);
  const toggle = (
    <button
      type="button"
      className={`btn icon${sliders ? ' active' : ''}`}
      aria-expanded={sliders}
      aria-label={t('color.sliders')}
      title={t('color.sliders')}
      onClick={() => setSection('color.sliders', !sliders)}
    >
      <SlidersIcon />
    </button>
  );
  return (
    <div className="colorpanel" data-slot={slot}>
      <ColorPicker color={color} onChange={setSlotColor} extra={toggle} />
      <RecentColors />
      {sliders && <ColorSliders color={color} onChange={setSlotColor} />}
    </div>
  );
}
