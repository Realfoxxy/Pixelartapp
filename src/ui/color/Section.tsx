import { useId, type ReactNode } from 'react';
import type { SectionId } from '../layout/registry';
import { useSettings, useT } from '../../state/settingsStore';
import type { StringKey } from '../../i18n';
import { ChevronDownIcon } from '../icons';

/** A collapsible panel section whose open/closed state is saved (UI LAYOUT RULE). */
export function Section({
  id,
  title,
  extra,
  children,
}: {
  id: SectionId;
  title: StringKey;
  /** Shown in the header row after the title (stays visible when collapsed). */
  extra?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const open = useSettings((s) => s.sections[id]);
  const setSection = useSettings((s) => s.setSection);
  const bodyId = useId();
  return (
    <div className="panel-section">
      <div className="section-head">
        <button
          type="button"
          className="section-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setSection(id, !open)}
        >
          <span className={`chevron${open ? '' : ' closed'}`}>
            <ChevronDownIcon />
          </span>
          {t(title)}
        </button>
        {extra}
      </div>
      {open && (
        <div id={bodyId} className="section-body">
          {children}
        </div>
      )}
    </div>
  );
}
