import { useCallback, useEffect, useRef, useState } from 'react';
import type { Rgba } from '../../core/color';
import { MAX_IMPORT_FILE_BYTES } from '../../core/limits';
import {
  DEFAULT_EXTRACT,
  MAX_EXTRACT,
  MIN_EXTRACT,
  type ExtractMethod,
  type ExtractOptions,
  type ExtractSort,
} from '../../core/quantize';
import { FileError } from '../../io/errors';
import { ioWorker } from '../../io/ioClient';
import { useT } from '../../state/settingsStore';
import { browserFileExchange as files } from '../../storage/fileExchange';
import { SwatchCanvas } from '../color/ColorCanvases';
import { HexField } from '../color/ColorPicker';
import { PaintCanvas } from '../color/PaintCanvas';
import { Dialog } from '../Dialog';
import { fileErrorMessage } from '../fileErrorMessage';
import { TrashIcon } from '../icons';
import { OPEN_IMAGE_ACCEPT } from '../useOpenFiles';
import { applyPaletteColors } from './paletteActions';
import { useEditor } from '../../state/editorStore';
import { addReferenceLayer } from '../../state/layerOps';
import { warnIfLargeMemory } from '../memoryWarning';

interface RefImage {
  width: number;
  height: number;
  pixels: Uint32Array;
  uniqueCount: number;
  full: { width: number; height: number; pixels: Uint32Array };
  name: string;
}

/** The reference image fitted into the box (nearest neighbour, over a checkerboard). */
function paintRef(d: Uint8ClampedArray, w: number, h: number, img: RefImage, cell: number) {
  const s = Math.min(w / img.width, h / img.height);
  const dw = img.width * s;
  const dh = img.height * s;
  const ox = (w - dw) / 2;
  const oy = (h - dh) / 2;
  const c = Math.max(1, Math.round(cell));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const k = ((Math.floor(x / c) ^ Math.floor(y / c)) & 1) === 0 ? 0xd6 : 0xa8;
      const sx = Math.floor((x - ox) / s);
      const sy = Math.floor((y - oy) / s);
      let col = 0;
      if (sx >= 0 && sy >= 0 && sx < img.width && sy < img.height)
        col = img.pixels[sy * img.width + sx]!;
      const a = (col >>> 24) / 255;
      d[i] = Math.round((col & 255) * a + k * (1 - a));
      d[i + 1] = Math.round(((col >>> 8) & 255) * a + k * (1 - a));
      d[i + 2] = Math.round(((col >>> 16) & 255) * a + k * (1 - a));
      d[i + 3] = 255;
    }
  }
}

/** Extract a palette from a reference image (decode + extraction run in the IO worker). */
export function ExtractDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [ref, setRef] = useState<RefImage | null>(null);
  const [refId, setRefId] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState<ExtractOptions>({
    method: 'kmeans',
    count: DEFAULT_EXTRACT,
    ignoreTransparent: true,
    mergeDeltaE: 0,
    sort: 'none',
  });
  const [colors, setColors] = useState<Rgba[]>([]);
  const [sel, setSel] = useState(-1);
  const [name, setName] = useState(() => t('extract.defaultName'));
  const [keepRef, setKeepRef] = useState(false);
  const doc = useEditor((s) => s.session);
  const run = useRef(0);

  const load = useCallback(
    async (file: File) => {
      setError(null);
      try {
        if (file.size > MAX_IMPORT_FILE_BYTES) throw new FileError('too-large-file');
        const bytes = new Uint8Array(await file.arrayBuffer());
        setBusy(true);
        const r = await ioWorker.call('decodeReference', { bytes }, [bytes.buffer]);
        setRef({ ...r, name: file.name.replace(/\.[^.]*$/, '') });
        setRefId((n) => n + 1);
        // Pixel art (<= 256 colors) keeps its exact colors by default.
        setOpts((o) => ({ ...o, method: r.uniqueCount <= 256 ? 'exact' : 'kmeans' }));
      } catch (e) {
        console.error(e);
        setError(fileErrorMessage(t, e, 'image'));
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  // Paste an image (Ctrl+V / long-press paste) while the dialog is open.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith('image/'));
      if (!f) return;
      e.preventDefault();
      void load(f);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [load]);

  // Live extraction in the worker whenever the image or an option changes (latest wins).
  useEffect(() => {
    if (!ref) return;
    const id = ++run.current;
    const timer = setTimeout(() => {
      setBusy(true);
      const pixels = ref.pixels.slice();
      ioWorker
        .call('extractPalette', { pixels, opts }, [pixels.buffer])
        .then((r) => {
          if (id !== run.current) return;
          setColors(r.colors);
          setSel(-1);
        })
        .catch((e) => {
          console.error(e);
          if (id === run.current) setError(fileErrorMessage(t, e, 'image'));
        })
        .finally(() => id === run.current && setBusy(false));
    }, 120);
    return () => clearTimeout(timer);
  }, [ref, opts, t]);

  const pick = async () => {
    const [f] = await files.pickFiles(OPEN_IMAGE_ACCEPT, false);
    if (f) await load(f);
  };
  const use = (mode: 'add' | 'replace') => {
    if (!colors.length || !applyPaletteColors(mode, name, colors, { source: t('extract.title') }))
      return;
    // The photo stays as a reference layer (view and eyedropper only, never exported).
    if (keepRef && ref) {
      addReferenceLayer(doc, { ...ref.full }, ref.name || t('layer.typeReference'));
      warnIfLargeMemory(doc);
    }
    onClose();
  };
  const set = (patch: Partial<ExtractOptions>) => setOpts((o) => ({ ...o, ...patch }));

  return (
    <Dialog title={t('extract.title')} onClose={onClose} wide>
      <div className="dialog-stack">
        <div className="search-row">
          <button type="button" className="btn" onClick={() => void pick()}>
            {t('extract.pick')}
          </button>
          <span className="hint">{t('extract.pasteHint')}</span>
        </div>
        {error && <p className="hint error">{error}</p>}
        <div className="extract-layout">
          {ref ? (
            <div className="ref-image" aria-label={t('extract.image')} role="img">
              <PaintCanvas
                token={refId}
                paint={(d, w, h, dpr) => paintRef(d, w, h, ref, 6 * dpr)}
              />
            </div>
          ) : (
            <div className="ref-image empty">{t('extract.empty')}</div>
          )}
          <div className="dialog-stack">
            {ref && (
              <p className="hint">
                {ref.uniqueCount > 256
                  ? t('extract.uniqueMany')
                  : t('extract.unique', { count: ref.uniqueCount })}
              </p>
            )}
            <label className="field">
              <span>{t('extract.method')}</span>
              <select
                value={opts.method}
                onChange={(e) => set({ method: e.target.value as ExtractMethod })}
              >
                <option value="exact">{t('extract.exact')}</option>
                <option value="medianCut">{t('extract.medianCut')}</option>
                <option value="kmeans">{t('extract.kmeans')}</option>
              </select>
            </label>
            {opts.method !== 'exact' && (
              <label className="slider-field">
                <span>{t('extract.count', { count: opts.count })}</span>
                <input
                  type="range"
                  min={MIN_EXTRACT}
                  max={MAX_EXTRACT}
                  value={opts.count}
                  onChange={(e) => set({ count: Number(e.target.value) })}
                />
              </label>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={opts.ignoreTransparent}
                onChange={(e) => set({ ignoreTransparent: e.target.checked })}
              />
              {t('extract.ignoreTransparent')}
            </label>
            <label className="slider-field">
              <span>
                {opts.mergeDeltaE > 0
                  ? t('extract.merge', { value: opts.mergeDeltaE })
                  : t('extract.mergeOff')}
              </span>
              <input
                type="range"
                min={0}
                max={20}
                value={opts.mergeDeltaE}
                onChange={(e) => set({ mergeDeltaE: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              <span>{t('extract.sort')}</span>
              <select
                value={opts.sort}
                onChange={(e) => set({ sort: e.target.value as ExtractSort })}
              >
                <option value="none">{t('extract.sortNone')}</option>
                <option value="hue">{t('extract.sortHue')}</option>
                <option value="ramps">{t('extract.sortRamps')}</option>
              </select>
            </label>
          </div>
        </div>
        {busy && <p className="hint">{t('extract.working')}</p>}
        {colors.length > 0 && (
          <>
            <p className="hint">
              {t('extract.result')} · {t('palette.info', { count: colors.length })}
            </p>
            <div className="extract-swatches" role="listbox" aria-label={t('extract.result')}>
              {colors.map((c, i) => (
                <button
                  key={`${i}:${c}`}
                  type="button"
                  role="option"
                  aria-selected={sel === i}
                  className={`swatch${sel === i ? ' active' : ''}`}
                  onClick={() => setSel(sel === i ? -1 : i)}
                >
                  <SwatchCanvas color={c} />
                </button>
              ))}
            </div>
            {sel >= 0 && sel < colors.length && (
              <div className="extract-edit">
                <HexField
                  color={colors[sel]!}
                  onChange={(c) => setColors(colors.map((x, i) => (i === sel ? c : x)))}
                />
                <button
                  type="button"
                  className="btn icon"
                  aria-label={t('extract.deleteColor')}
                  title={t('extract.deleteColor')}
                  onClick={() => {
                    setColors(colors.filter((_, i) => i !== sel));
                    setSel(-1);
                  }}
                >
                  <TrashIcon />
                </button>
              </div>
            )}
            <label className="field">
              <span>{t('palette.name')}</span>
              <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={keepRef}
                onChange={(e) => setKeepRef(e.target.checked)}
              />
              {t('extract.keepReference')}
            </label>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!colors.length}
            onClick={() => use('replace')}
          >
            {t('palette.replaceCurrent')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!colors.length}
            onClick={() => use('add')}
          >
            {t('palette.addNew')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
