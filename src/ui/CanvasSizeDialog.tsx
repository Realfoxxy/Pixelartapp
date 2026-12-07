import { ActionButton } from './ActionButton';
import { useState } from 'react';
import { estimateResizedBytes, type Anchor } from '../core/canvasSize';
import { MAX_SPRITE_SIZE, MEMORY_WARNING_BYTES, parseDimension } from '../core/limits';
import { useEditor } from '../state/editorStore';
import { useT } from '../state/settingsStore';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';

const ANCHORS: Anchor[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const ARROWS = ['↖', '↑', '↗', '←', '■', '→', '↙', '↓', '↘'];
/** Cell label: the anchor is a square; its neighbours point away from it (where the canvas grows). */
function cellGlyph(cell: Anchor, anchor: Anchor): string {
  const dc = (cell % 3) - (anchor % 3);
  const dr = Math.floor(cell / 3) - Math.floor(anchor / 3);
  return Math.abs(dc) <= 1 && Math.abs(dr) <= 1 ? ARROWS[(dr + 1) * 3 + (dc + 1)]! : '';
}
const MB = 1024 * 1024;

export function CanvasSizeDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const session = useEditor((s) => s.session);
  const { width: oldW, height: oldH } = session.sprite;
  const [w, setW] = useState(String(oldW));
  const [h, setH] = useState(String(oldH));
  const [keepRatio, setKeepRatio] = useState(false);
  const [anchor, setAnchor] = useState<Anchor>(4);
  const [confirmMemory, setConfirmMemory] = useState(false);
  const width = parseDimension(w);
  const height = parseDimension(h);
  const valid = width !== null && height !== null;

  const clampDim = (n: number) => String(Math.min(MAX_SPRITE_SIZE, Math.max(1, Math.round(n))));
  const onWidth = (v: string) => {
    setW(v);
    const n = parseDimension(v);
    if (keepRatio && n !== null) setH(clampDim((n * oldH) / oldW));
  };
  const onHeight = (v: string) => {
    setH(v);
    const n = parseDimension(v);
    if (keepRatio && n !== null) setW(clampDim((n * oldW) / oldH));
  };

  const apply = () => {
    session.resizeCanvas(width!, height!, anchor);
    onClose();
  };
  const submit = () => {
    if (!valid) return;
    if (estimateResizedBytes(session.sprite, width, height) > MEMORY_WARNING_BYTES) {
      setConfirmMemory(true);
    } else apply();
  };

  return (
    <Dialog title={t('canvasSize.title')} onClose={onClose}>
      <p className="field">
        <span>{t('canvasSize.current')}</span>
        <span className="mono">
          {oldW}×{oldH}
        </span>
      </p>
      <form
        className="size-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="field">
          <span>{t('newSprite.width')}</span>
          <input
            className="mono"
            inputMode="numeric"
            value={w}
            aria-invalid={width === null}
            onChange={(e) => onWidth(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t('newSprite.height')}</span>
          <input
            className="mono"
            inputMode="numeric"
            value={h}
            aria-invalid={height === null}
            onChange={(e) => onHeight(e.target.value)}
          />
        </label>
        <label className="field toggle">
          <span>{t('canvasSize.keepRatio')}</span>
          <input
            type="checkbox"
            checked={keepRatio}
            onChange={(e) => setKeepRatio(e.target.checked)}
          />
        </label>
        <div className="field">
          <span>{t('canvasSize.anchor')}</span>
          <div className="anchor-grid" role="radiogroup" aria-label={t('canvasSize.anchor')}>
            {ANCHORS.map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={anchor === a}
                aria-label={t('canvasSize.anchorCell', { pos: t(`anchor.${a}`) })}
                className={`btn anchor-cell${anchor === a ? ' active' : ''}`}
                onClick={() => setAnchor(a)}
              >
                {cellGlyph(a, anchor)}
              </button>
            ))}
          </div>
        </div>
        {!valid && <p className="hint error">{t('newSprite.invalid', { max: MAX_SPRITE_SIZE })}</p>}
        <p className="hint">{t('canvasSize.hint')}</p>
        {/* Whole-canvas flips, turns, crop and trim (one undo step each); they close the dialog. */}
        <div className="canvas-ops" onClick={(e) => e.target !== e.currentTarget && onClose()}>
          <ActionButton id="canvas.flipH" />
          <ActionButton id="canvas.flipV" />
          <ActionButton id="canvas.rotateCcw" />
          <ActionButton id="canvas.rotateCw" />
          <ActionButton id="canvas.rotate180" />
          <ActionButton id="canvas.crop" />
          <ActionButton id="canvas.trim" />
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn primary" disabled={!valid}>
            {t('common.apply')}
          </button>
        </div>
      </form>
      {confirmMemory && valid && (
        <ConfirmDialog
          title={t('canvasSize.memoryTitle')}
          message={t('canvasSize.memoryBody', {
            mb: Math.round(estimateResizedBytes(session.sprite, width, height) / MB),
            limit: MEMORY_WARNING_BYTES / MB,
          })}
          confirmLabel={t('common.continue')}
          onConfirm={apply}
          onClose={() => setConfirmMemory(false)}
        />
      )}
    </Dialog>
  );
}
