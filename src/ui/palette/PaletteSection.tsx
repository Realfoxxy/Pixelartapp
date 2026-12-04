import { useState } from 'react';
import { switchPalette } from '../../state/colorOps';
import { useEditor, useSessionRevision } from '../../state/editorStore';
import { useSettings, useT } from '../../state/settingsStore';
import { ActionButton } from '../ActionButton';
import { useAppUi } from '../appUiStore';
import { MoreIcon } from '../icons';
import { getAction, type ActionId } from '../../actions/registry';
import { SwatchGrid } from './SwatchGrid';
import { moveSelectedColors, pickSwatch } from './paletteActions';
import { paletteOwner, usePaletteUi } from './paletteUiStore';

/** Quick switcher between the document's palettes (names are user text: plain <option>s). */
export function PaletteSwitcher() {
  const t = useT();
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const sp = doc.sprite;
  return (
    <select
      className="palette-switcher"
      aria-label={t('palette.switcher')}
      value={sp.activePalette}
      disabled={doc.recorder.active}
      onChange={(e) => switchPalette(doc, Number(e.target.value))}
    >
      {sp.palettes.map((p, i) => (
        <option key={p.id} value={i}>
          {p.name} ({p.colors.length})
        </option>
      ))}
    </select>
  );
}

const MENU: (ActionId | '-')[] = [
  'palette.library',
  'palette.extract',
  'palette.import',
  'palette.paste',
  'palette.export',
  '-',
  'palette.new',
  'palette.duplicate',
  'palette.rename',
  'palette.delete',
  '-',
  'palette.ramp',
  'palette.duplicateColors',
  'palette.sortHue',
  'palette.sortSaturation',
  'palette.sortLightness',
  'palette.selectNone',
  '-',
  'color.mode',
  'color.remap',
  'palette.compact',
];

/** The palette section of the color panel: swatch grid, quick actions, palette menu, info. */
export function PaletteSection() {
  const t = useT();
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const slot = useEditor((s) => s.colorSlot);
  const current = useEditor((s) => (s.colorSlot === 'primary' ? s.primary : s.secondary));
  const compact = useSettings((s) => s.swatchSize === 'compact');
  const owner = paletteOwner(doc);
  const selection = usePaletteUi((s) => (s.owner === owner ? s.selected : null));
  const setSelected = usePaletteUi((s) => s.setSelected);
  const [menu, setMenu] = useState(false);
  const pal = doc.palette;
  const sp = doc.sprite;
  const selected = selection ?? [];
  const hint = doc.paletteHint;
  const marked = pal.colors[hint] === current ? hint : pal.colors.indexOf(current);

  return (
    <div className="palette-section">
      <div className="palette-tools">
        <ActionButton id="palette.addColor" />
        <ActionButton id="palette.removeColors" />
        <ActionButton id="palette.editColor" />
        <ActionButton id="palette.lock" active={sp.paletteLock} />
        <ActionButton id="palette.library" />
        <button
          type="button"
          className={`btn icon${menu ? ' active' : ''}`}
          aria-expanded={menu}
          aria-label={t('palette.more')}
          title={t('palette.more')}
          onClick={() => setMenu(!menu)}
        >
          <MoreIcon />
        </button>
      </div>
      {menu && (
        <div className="palette-menu" role="menu" onClick={() => setMenu(false)}>
          {MENU.map((id, i) =>
            id === '-' ? (
              <hr key={`sep${i}`} />
            ) : (
              <ActionButton
                key={id}
                id={id}
                className="menu-item"
                active={id === 'palette.compact' ? compact : undefined}
              >
                <MenuLabel id={id} />
              </ActionButton>
            ),
          )}
        </div>
      )}
      {pal.colors.length === 0 ? (
        <p className="opt-hint">{t('palette.empty')}</p>
      ) : (
        <SwatchGrid
          colors={pal.colors}
          selected={selected}
          marked={marked}
          cellCss={compact ? 32 : 44}
          label={t('palette.grid')}
          onPick={(i, secondary) => pickSwatch(i, secondary ? 'secondary' : slot)}
          onSelect={(ids) => setSelected(owner, ids, ids[0] ?? -1)}
          onMove={moveSelectedColors}
          onEdit={(i) => {
            setSelected(owner, [i], i);
            useAppUi.getState().openDialog('paletteEditColor');
          }}
        />
      )}
      <div className="palette-info">
        <span>
          {t('palette.info', { count: pal.colors.length })}
          {selected.length > 0 && ` · ${t('palette.selected', { count: selected.length })}`}
          {sp.colorMode !== 'rgba' && ` · ${t(`mode.${sp.colorMode}`)}`}
        </span>
        {pal.meta.author && <span>{t('palette.by', { author: pal.meta.author })}</span>}
        {pal.meta.licence && <span>{t('palette.licence', { licence: pal.meta.licence })}</span>}
        {sp.colorMode === 'indexed' && sp.palettes.length > 1 && (
          <span>{t('palette.indexedNote')}</span>
        )}
      </div>
    </div>
  );
}

function MenuLabel({ id }: { id: ActionId }) {
  const t = useT();
  return <span className="menu-label">{t(getAction(id).label)}</span>;
}
