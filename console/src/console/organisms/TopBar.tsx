import { usePart, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import type { StreamApi } from '../../sdk/stream';
import { Glyph, IconButton } from '../../sdk/ui';
import { Button } from '@agentflow/design-components/atoms';
import { Brand, Count, LiveDot } from '../atoms';
import type { ConsoleApi } from '../part';
import type { DaemonApi } from '../daemon';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = MAC ? '⌘' : 'Ctrl ';

/** Brand, repository and branch, search, live stream, undo, redo and save. */
export function TopBar() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console'), stream = usePart<StreamApi>('stream');
  const host = useStore(usePart<DaemonApi>('daemon').store);
  const st = useStore(cfg.store);
  const ro = useStore(con.store, (s) => s.ro);
  const on = useStore(stream.store, (s) => s.on), last = useStore(stream.store, (s) => s.last?.id);
  const ch = cfg.model().changes().length;
  const nb = cfg.diags().filter((d) => d.lvl === 'bad').length;
  const u = st.undo[st.undo.length - 1], r = st.redo[st.redo.length - 1];
  return (
    <header className="top">
      <Brand />
      <div className="crumb">
        <span className="repo">{host.repository || 'repository'}</span>
        <span className="bt" data-tip={host.real ? 'The branch of this worktree' : 'Settings are read from this branch'}><Glyph name="branch" size={11} />{host.branch || (host.head ? 'detached at ' + host.head : 'no branch')}</span>
        {host.real ? <a className="bt pv" id="classic" href="../#overview" data-tip="The settings shown here are examples for now. Overview, Settings, Plugins, Harnesses, AI sessions, Configuration and Handoff are in the current console">Example settings. Open the current console</a> : null}
      </div>
      <button className="find" id="find" type="button" aria-label="Search settings and commands" onClick={() => con.palette({ open: true })}>
        <Glyph name="search" size={14} />
        <span className="grow">Search settings and commands</span>
        <span className="kbd">{MOD}K</span>
      </button>
      <div className="tr">
        <button className="ib" id="live" type="button" aria-label="Event stream" data-tip={on ? 'Event stream: connected. Click to pause' : 'Event stream: paused. Click to resume'} onClick={() => stream.toggle()}>
          <LiveDot on={on} beat={last} />
        </button>
        <IconButton id="undo" icon="undo" label="Undo" tip={u ? 'Undo: ' + u.label : 'Nothing to undo'} hotkey={MOD + 'Z'} disabled={!u || ro} onClick={() => cfg.undo()} />
        <IconButton id="redo" icon="redo" label="Redo" tip={r ? 'Redo: ' + r.label : 'Nothing to redo'} hotkey={'⇧' + MOD + 'Z'} disabled={!r || ro} onClick={() => cfg.redo()} />
        <Button id="save" variant="primary" size="sm" disabled={!ch} data-tip={host.real ? 'Saving is not connected here yet. Use the current console' : !ch ? 'Nothing to save' : nb ? `${nb} check${nb > 1 ? 's' : ''} would refuse this save` : 'Review and save'} data-key={MOD + 'S'}
          onClick={() => con.open({ dialog: 'save' })}>
          Save<Count n={ch} className="savec" />
        </Button>
      </div>
    </header>
  );
}
