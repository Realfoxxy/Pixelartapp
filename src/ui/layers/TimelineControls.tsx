import { useRef, useState } from 'react';
import { getAction, type ActionId } from '../../actions/registry';
import { useEditor, useSessionRevision } from '../../state/editorStore';
import { usePlayback } from '../../state/playbackController';
import { useT } from '../../state/settingsStore';
import { ActionButton } from '../ActionButton';
import { MoreIcon, PauseIcon } from '../icons';
import { Popover } from '../Popover';

/** Frame menu: less frequent frame, cel, tag and onion actions. */
const FRAME_MENU: readonly (ActionId | '-')[] = [
  'frame.duplicateLinked',
  'frame.moveEarlier',
  'frame.moveLater',
  'frame.duration',
  '-',
  'cel.link',
  'cel.unlink',
  'cel.clear',
  '-',
  'tag.new',
  'tag.properties',
  'tag.delete',
  '-',
  'onion.settings',
];

/** First / previous / play-pause / next / last, loop and speed (panel header). */
export function PlaybackControls() {
  const t = useT();
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const playing = usePlayback((s) => s.playing);
  const loop = usePlayback((s) => s.loop);
  const speed = usePlayback((s) => s.speed);
  return (
    <span className="tl-group" role="group" aria-label={t('group.timeline')}>
      <ActionButton id="frame.first" />
      <ActionButton id="frame.prev" />
      <ActionButton id="frame.play" active={playing}>
        {playing && (
          <span className="tl-pause" aria-hidden="true">
            <PauseIcon />
          </span>
        )}
      </ActionButton>
      <ActionButton id="frame.next" />
      <ActionButton id="frame.last" />
      <ActionButton id="frame.loop" active={loop} />
      <ActionButton id="frame.speed" className="btn tl-speed">
        <span className="mono">{t('frame.speedValue', { speed })}</span>
      </ActionButton>
    </span>
  );
}

/** New / duplicate / delete frame, onion skin and the frame menu. */
export function FrameControls() {
  const t = useT();
  const doc = useEditor((s) => s.session);
  useSessionRevision(doc);
  const [menu, setMenu] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <span className="tl-group" role="group" aria-label={t('frame.more')}>
      <ActionButton id="frame.new" />
      <ActionButton id="frame.duplicate" />
      <ActionButton id="frame.delete" />
      <ActionButton id="onion.toggle" active={doc.onion.enabled} />
      <button
        ref={btn}
        type="button"
        className={`btn icon${menu ? ' active' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={menu}
        aria-label={t('frame.more')}
        title={t('frame.more')}
        onClick={() => setMenu(!menu)}
      >
        <MoreIcon />
      </button>
      {menu && (
        <Popover anchor={btn} label={t('frame.more')} onClose={() => setMenu(false)}>
          <div className="palette-menu" role="menu" onClick={() => setMenu(false)}>
            {FRAME_MENU.map((id, i) =>
              id === '-' ? (
                <hr key={`sep${i}`} />
              ) : (
                <ActionButton key={id} id={id} className="menu-item">
                  <span className="menu-label">{t(getAction(id).label)}</span>
                </ActionButton>
              ),
            )}
          </div>
        </Popover>
      )}
    </span>
  );
}
