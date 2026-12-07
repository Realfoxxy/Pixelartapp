import { useState } from 'react';
import { MAX_ONION_FRAMES } from '../../core/playback';
import {
  MAX_FRAME_MS,
  MAX_TAG_NAME,
  MAX_TAG_REPEAT,
  MIN_FRAME_MS,
  TAG_DIRECTIONS,
  type TagDirection,
} from '../../core/sprite';
import { TAG_COLORS } from '../../core/timeline';
import { useEditor } from '../../state/editorStore';
import { useT } from '../../state/settingsStore';
import { activeTag, frameRange, setDuration, setOnion, updateTag } from '../../state/timelineOps';
import { SwatchCanvas } from '../color/ColorCanvases';
import { Dialog } from '../Dialog';
import { NumberPicker } from '../optionControls';

const DURATION_PRESETS = [33, 50, 67, 83, 100, 125, 150, 200, 250, 500] as const;

/** Duration (ms) of the selected frames (or the active one): one undo step. */
export function FrameDurationDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const range = frameRange(doc);
  const [ms, setMs] = useState(doc.sprite.frames[range.from]?.duration ?? 100);
  return (
    <Dialog title={t('duration.title')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setDuration(doc, ms, range);
          onClose();
        }}
      >
        <p className="hint">{t('duration.range', { from: range.from + 1, to: range.to + 1 })}</p>
        <NumberPicker
          name="duration"
          label={t('duration.ms')}
          value={ms}
          min={MIN_FRAME_MS}
          max={MAX_FRAME_MS}
          presets={DURATION_PRESETS}
          onChange={setMs}
        />
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn primary">
            {t('duration.apply')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * The tag around the active frame: name (user text: cleaned, length-capped, shown as text only),
 * color, range, direction and repeat count. One undo step on OK.
 */
export function TagDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const [tag] = useState(() => activeTag(doc));
  const [name, setName] = useState(tag?.name ?? '');
  const [color, setColor] = useState(tag?.color ?? TAG_COLORS[0]!);
  const [from, setFrom] = useState((tag?.from ?? 0) + 1);
  const [to, setTo] = useState((tag?.to ?? 0) + 1);
  const [direction, setDirection] = useState<TagDirection>(tag?.direction ?? 'forward');
  const [repeat, setRepeat] = useState(tag?.repeat ?? 0);
  if (!tag) return null;
  const n = doc.sprite.frames.length;
  return (
    <Dialog title={t('tag.title')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          updateTag(doc, tag.id, { name, color, from: from - 1, to: to - 1, direction, repeat });
          onClose();
        }}
      >
        <label className="field">
          <span>{t('tag.name')}</span>
          <input
            value={name}
            maxLength={MAX_TAG_NAME}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="field" role="radiogroup" aria-label={t('tag.color')}>
          <span>{t('tag.color')}</span>
          <span className="tag-colors">
            {TAG_COLORS.map((c, i) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={c === color}
                aria-label={t('tag.colorN', { n: i + 1 })}
                className={`swatch${c === color ? ' active' : ''}`}
                onClick={() => setColor(c)}
              >
                <SwatchCanvas color={c} />
              </button>
            ))}
          </span>
        </div>
        <NumberPicker
          label={t('tag.from')}
          value={from}
          min={1}
          max={n}
          presets={[1, Math.max(1, Math.round(n / 2)), n]}
          onChange={(v) => {
            setFrom(v);
            if (v > to) setTo(v);
          }}
        />
        <NumberPicker
          label={t('tag.to')}
          value={to}
          min={from}
          max={n}
          presets={[from, n]}
          onChange={setTo}
        />
        <label className="field">
          <span>{t('tag.direction')}</span>
          <select value={direction} onChange={(e) => setDirection(e.target.value as TagDirection)}>
            {TAG_DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                {t(`dir.${d}`)}
              </option>
            ))}
          </select>
        </label>
        <NumberPicker
          label={t('tag.repeat')}
          value={repeat}
          min={0}
          max={MAX_TAG_REPEAT}
          presets={[0, 1, 2, 3, 4, 8]}
          onChange={setRepeat}
        />
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn primary">
            {t('common.ok')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Onion skin settings of the document (applied live; saved with the project). */
export function OnionDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const doc = useEditor((s) => s.session);
  const [o, setO] = useState(doc.onion);
  const set = (patch: Partial<typeof o>) => {
    setOnion(doc, patch);
    setO(doc.onion);
  };
  return (
    <Dialog title={t('onion.title')} onClose={onClose}>
      <label className="field toggle">
        <span>{t('onion.enabled')}</span>
        <input
          type="checkbox"
          checked={o.enabled}
          onChange={(e) => set({ enabled: e.target.checked })}
        />
      </label>
      <NumberPicker
        label={t('onion.before')}
        value={o.before}
        min={0}
        max={MAX_ONION_FRAMES}
        presets={[0, 1, 2, 3, 4, 8]}
        onChange={(v) => set({ before: v })}
      />
      <NumberPicker
        label={t('onion.after')}
        value={o.after}
        min={0}
        max={MAX_ONION_FRAMES}
        presets={[0, 1, 2, 3, 4, 8]}
        onChange={(v) => set({ after: v })}
      />
      <NumberPicker
        label={t('onion.opacity')}
        unit="%"
        value={Math.round((o.opacity / 255) * 100)}
        min={0}
        max={100}
        presets={[10, 20, 30, 40, 50, 75, 100]}
        onChange={(v) => set({ opacity: Math.round((v / 100) * 255) })}
      />
      <NumberPicker
        label={t('onion.falloff')}
        unit="%"
        value={Math.round(o.falloff * 100)}
        min={10}
        max={100}
        presets={[25, 50, 60, 75, 100]}
        onChange={(v) => set({ falloff: v / 100 })}
      />
      <label className="field toggle">
        <span>{t('onion.tint')}</span>
        <input type="checkbox" checked={o.tint} onChange={(e) => set({ tint: e.target.checked })} />
      </label>
      <label className="field toggle">
        <span>{t('onion.limit')}</span>
        <input
          type="checkbox"
          checked={o.limitToTag}
          onChange={(e) => set({ limitToTag: e.target.checked })}
        />
      </label>
      <div className="dialog-actions">
        <button type="button" className="btn primary" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Dialog>
  );
}
