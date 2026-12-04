import { useEffect, useMemo, useState } from 'react';
import { filterLibrary, loadPaletteLibrary, type LibraryPalette } from '../../io/paletteLibrary';
import { useSettings, useT } from '../../state/settingsStore';
import { Dialog } from '../Dialog';
import { StarIcon } from '../icons';
import { applyPaletteColors } from './paletteActions';
import { Strip } from './Strip';

/** Built-in offline palette library: search, favorites, add or replace the current palette. */
export function PaletteLibraryDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [list, setList] = useState<LibraryPalette[] | null>(null);
  const [query, setQuery] = useState('');
  const [onlyFav, setOnlyFav] = useState(false);
  const favorites = useSettings((s) => s.paletteFavorites);
  const toggleFavorite = useSettings((s) => s.toggleFavorite);
  useEffect(() => {
    let live = true;
    void loadPaletteLibrary().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, []);
  const shown = useMemo(
    () => (list ? filterLibrary(list, query, favorites, onlyFav) : []),
    [list, query, favorites, onlyFav],
  );
  const use = (p: LibraryPalette, mode: 'add' | 'replace') => {
    if (applyPaletteColors(mode, p.name, p.colors, p.meta)) onClose();
  };
  return (
    <Dialog title={t('library.title')} onClose={onClose} wide>
      <div className="dialog-stack">
        <p className="hint">{t('library.offline')}</p>
        <div className="search-row">
          <input
            type="search"
            value={query}
            placeholder={t('library.search')}
            aria-label={t('library.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={onlyFav}
              onChange={(e) => setOnlyFav(e.target.checked)}
            />
            {t('library.favorites')}
          </label>
        </div>
        {list === null ? (
          <p className="hint">{t('library.loading')}</p>
        ) : shown.length === 0 ? (
          <p className="hint">{t('library.none')}</p>
        ) : (
          <ul className="library-list">
            {shown.map((p) => {
              const fav = favorites.includes(p.id);
              return (
                <li key={p.id} className="library-item" data-palette={p.id}>
                  <button
                    type="button"
                    className={`btn icon${fav ? ' fav active' : ''}`}
                    aria-pressed={fav}
                    aria-label={t('library.favorite', { name: p.name })}
                    title={t('library.favorite', { name: p.name })}
                    onClick={() => toggleFavorite(p.id)}
                  >
                    <StarIcon />
                  </button>
                  <span className="library-name">
                    {p.name}{' '}
                    <span className="hint">· {t('palette.info', { count: p.colors.length })}</span>
                  </span>
                  <span className="library-actions">
                    <button type="button" className="btn" onClick={() => use(p, 'add')}>
                      {t('library.add')}
                    </button>
                    <button type="button" className="btn" onClick={() => use(p, 'replace')}>
                      {t('library.replace')}
                    </button>
                  </span>
                  <Strip colors={p.colors} />
                  <span className="library-meta">
                    {p.meta.author ? `${t('palette.by', { author: p.meta.author })} · ` : ''}
                    {t('palette.licence', { licence: p.meta.licence ?? '' })}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
