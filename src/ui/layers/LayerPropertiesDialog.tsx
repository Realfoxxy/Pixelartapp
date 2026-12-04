import { useState } from 'react';
import { BLEND_MODES, type BlendMode } from '../../core/blend';
import { cleanLayerName, MAX_LAYER_NAME } from '../../core/sprite';
import { useEditor } from '../../state/editorStore';
import { applyPatch } from '../../state/layerOps';
import { MAX_REF_SCALE, MIN_REF_SCALE } from '../../storage/projectFormat';
import { useT } from '../../state/settingsStore';
import { Dialog } from '../Dialog';

/** Reference scale slider: log scale, 1 step = 1/16 of a doubling. */
const toSlider = (scale: number) => Math.round(Math.log2(scale) * 16);
const fromSlider = (v: number) =>
  Math.min(MAX_REF_SCALE, Math.max(MIN_REF_SCALE, Math.round(2 ** (v / 16) * 10000) / 10000));

/**
 * Name, opacity and blend mode of the active layer; for reference layers also scale and smooth
 * display (view only). OK applies everything as ONE undo step. The name is user text: cleaned
 * (control characters, max length) and only ever rendered as text.
 */
export function LayerPropertiesDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const layer = doc.activeLayer;
  const ref = layer.reference;
  const [name, setName] = useState(layer.name);
  const [opacity, setOpacity] = useState(Math.round((layer.opacity / 255) * 100));
  const [blend, setBlend] = useState<BlendMode>(layer.blendMode);
  const [scale, setScale] = useState(ref?.scale ?? 1);
  const [smooth, setSmooth] = useState(ref?.smooth ?? true);
  const fitScale = ref
    ? Math.min(doc.sprite.width / ref.image.width, doc.sprite.height / ref.image.height)
    : 1;
  const bg = layer.type === 'background';

  const ok = () => {
    doc.layerEdit('Layer properties', () => {
      layer.name = cleanLayerName(name, layer.name);
      applyPatch(layer, { opacity: (opacity / 100) * 255, blendMode: blend });
      if (layer.reference) {
        const r = layer.reference;
        // Keep the image centre in place when the scale changes.
        const cx = r.x + (r.image.width * r.scale) / 2;
        const cy = r.y + (r.image.height * r.scale) / 2;
        layer.reference = {
          ...r,
          scale,
          smooth,
          x: cx - (r.image.width * scale) / 2,
          y: cy - (r.image.height * scale) / 2,
        };
      }
    });
    onClose();
  };

  return (
    <Dialog title={t('layer.properties')} onClose={onClose} onConfirm={ok}>
      <div className="dialog-stack">
        <label className="field">
          <span>{t('layer.name')}</span>
          <input
            type="text"
            value={name}
            maxLength={MAX_LAYER_NAME}
            autoFocus
            spellCheck={false}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {bg ? (
          <p className="hint">{t('layer.backgroundHint')}</p>
        ) : (
          <>
            <label className="slider-field">
              <span>{t('layer.opacityValue', { value: opacity })}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
              />
            </label>
            {!ref && (
              <label className="field">
                <span>{t('layer.blendMode')}</span>
                <select value={blend} onChange={(e) => setBlend(e.target.value as BlendMode)}>
                  {BLEND_MODES.map((m) => (
                    <option key={m} value={m}>
                      {t(`blend.${m}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {ref && (
          <>
            <p className="hint">{t('layer.refHint')}</p>
            <label className="slider-field">
              <span>{t('layer.refScale', { value: Math.round(scale * 1000) / 10 })}</span>
              <input
                type="range"
                min={toSlider(MIN_REF_SCALE)}
                max={toSlider(MAX_REF_SCALE)}
                value={toSlider(scale)}
                onChange={(e) => setScale(fromSlider(Number(e.target.value)))}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={smooth}
                onChange={(e) => setSmooth(e.target.checked)}
              />
              {t('layer.refSmooth')}
            </label>
            <button type="button" className="btn" onClick={() => setScale(fitScale)}>
              {t('layer.refFit')}
            </button>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={ok}>
            {t('layer.save')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
