import { useEditor } from '../../state/editorStore';
import { useT } from '../../state/settingsStore';
import { ActionButton } from '../ActionButton';
import { SwatchCanvas } from '../color/ColorCanvases';

/**
 * Primary / secondary color and Swap: always one tap away (Palette panel header). Tapping a
 * chip chooses which color the picker, sliders and palette taps change.
 */
export function ColorChips() {
  const t = useT();
  const primary = useEditor((s) => s.primary);
  const secondary = useEditor((s) => s.secondary);
  const slot = useEditor((s) => s.colorSlot);
  const setColorSlot = useEditor((s) => s.setColorSlot);
  return (
    <span className="color-chips" role="group" aria-label={t('color.current')}>
      <button
        type="button"
        className={`swatch${slot === 'primary' ? ' active' : ''}`}
        data-chip="primary"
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
        data-chip="secondary"
        aria-label={t('color.secondary')}
        aria-pressed={slot === 'secondary'}
        title={t('color.secondary')}
        onClick={() => setColorSlot('secondary')}
      >
        <SwatchCanvas color={secondary} />
      </button>
      <ActionButton id="color.swap" />
    </span>
  );
}
