import { useSettings, useT } from '../../state/settingsStore';
import { COLOR_SCOPES, sanitizeColorScope } from '../../tools/toolOptions';

/**
 * "Apply to": current cel / all frames of this layer / all layers of this frame / everything
 * (remembered setting, shared by adjustments, Replace color and Remap).
 */
export function ScopeField() {
  const t = useT();
  const scope = useSettings((s) => s.tools.shared.colorScope);
  const setOptions = useSettings((s) => s.setSharedToolOptions);
  return (
    <label className="field">
      <span>{t('scope.title')}</span>
      <select
        value={scope}
        onChange={(e) => setOptions({ colorScope: sanitizeColorScope(e.target.value) })}
      >
        {COLOR_SCOPES.map((s) => (
          <option key={s} value={s}>
            {t(`scope.${s}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
