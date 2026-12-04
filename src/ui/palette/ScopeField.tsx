import { useSettings, useT } from '../../state/settingsStore';

/** "Apply to: current layer / all layers" for color operations (remembered setting). */
export function ScopeField() {
  const t = useT();
  const scope = useSettings((s) => s.tools.shared.colorScope);
  const setOptions = useSettings((s) => s.setSharedToolOptions);
  return (
    <label className="field">
      <span>{t('scope.title')}</span>
      <select
        value={scope}
        onChange={(e) => setOptions({ colorScope: e.target.value === 'all' ? 'all' : 'layer' })}
      >
        <option value="layer">{t('scope.layer')}</option>
        <option value="all">{t('scope.all')}</option>
      </select>
    </label>
  );
}
