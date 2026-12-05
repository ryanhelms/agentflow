import { useEffect, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import type { StreamApi } from '../../sdk/stream';
import { Glyph, IconButton, MenuButton, type Appearance, type MenuItem, type UiApi } from '../../sdk/ui';
import { Button } from '@agentflow/design-components/atoms';
import { Brand, Count, LiveDot } from '../atoms';
import type { ConsoleApi } from '../part';
import type { DaemonApi } from '../daemon';
import { StreamState } from './StreamState';
import type { HostApi } from '../host';
import { LiveFact } from '../molecules';
import { checkoutFacts, overviewState } from '../live/overview';
import type { RealConfig } from '../../sdk/config/real';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = MAC ? '⌘' : 'Ctrl ';

/** The branch of this worktree, live. Detached, it is the short revision. */
function RealBranch() {
  const hs = useStore(usePart<HostApi>('daemon').store);
  const live = overviewState(hs.live.overview);
  // as on the Overview, only a change between two live values is marked
  const before = useRef(live);
  const flash = !!before.current && !!live;
  useEffect(() => { before.current = live; });
  const facts = checkoutFacts(hs.loaded || { branch: hs.branch, head: hs.head }, live);
  const text = facts.branch || facts.head.slice(0, 12) || 'no branch';
  return <LiveFact id="context-branch" className="bt" data-tip={facts.branch ? 'The branch of this worktree' : 'Detached HEAD'} value={text} flash={flash}><Glyph name="branch" size={11} />{text}</LiveFact>;
}

const LOOKS: Record<Appearance, string> = { system: 'System', light: 'Light', dark: 'Dark' };

function RealActions({ real, con, ro }: { real: RealConfig; con: ConsoleApi; ro: boolean }) {
  const state = useStore(real.store), count = Object.keys(state.drafts).length;
  return <><IconButton id="undo" icon="undo" label="Undo" tip="Undo the last draft edit" hotkey={MOD + 'Z'} disabled={ro || state.busy || !state.undo.length} onClick={() => void real.undo()} />
    <IconButton id="redo" icon="redo" label="Redo" tip="Redo the last draft edit" hotkey={'⇧' + MOD + 'Z'} disabled={ro || state.busy || !state.redo.length} onClick={() => void real.redo()} />
    <Button id="save" variant="primary" size="sm" disabled={!count || state.busy} data-tip="Review repository file changes" data-key={MOD + 'S'} onClick={() => con.open({ dialog: 'save' })}>Save<Count n={count} className="savec" /></Button></>;
}

/** Brand, repository and branch, search, live stream, undo, redo and save. */
export function TopBar() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console'), stream = usePart<StreamApi>('stream');
  const host = useStore(usePart<DaemonApi>('daemon').store);
  const st = useStore(cfg.store);
  const ro = useStore(con.store, (s) => s.ro);
  const on = useStore(stream.store, (s) => s.on), last = useStore(stream.store, (s) => s.last?.id);
  const ui = usePart<UiApi>('ui');
  const look = useStore(ui.store, (x) => x.appearance);
  const looks = (): MenuItem[] => (Object.keys(LOOKS) as Appearance[]).map((k) => ({ key: k, label: LOOKS[k], current: k === look, run: () => ui.setAppearance({ appearance: k }) }));
  const ch = cfg.model().changes().length;
  const nb = cfg.diags().filter((d) => d.lvl === 'bad').length;
  const u = st.undo[st.undo.length - 1], r = st.redo[st.redo.length - 1];
  return (
    <header className="top">
      <Brand />
      <div className="crumb">
        <span className="repo">{host.repository || 'repository'}</span>
        <RealBranch />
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
        <StreamState />
        <MenuButton small right items={looks} glyph="theme" tip="Appearance" label={'Appearance: ' + LOOKS[look]} className="look" id="appearance">{LOOKS[look]}</MenuButton>
        {cfg.real() ? <RealActions real={cfg.real()!} con={con} ro={ro} /> : <><IconButton id="undo" icon="undo" label="Undo" tip={u ? 'Undo: ' + u.label : 'Nothing to undo'} hotkey={MOD + 'Z'} disabled={!u || ro} onClick={() => cfg.undo()} />
        <IconButton id="redo" icon="redo" label="Redo" tip={r ? 'Redo: ' + r.label : 'Nothing to redo'} hotkey={'⇧' + MOD + 'Z'} disabled={!r || ro} onClick={() => cfg.redo()} />
        <Button id="save" variant="primary" size="sm" disabled={!ch} data-tip={host.real ? 'Saving is not connected here yet. Use the current console' : !ch ? 'Nothing to save' : nb ? `${nb} check${nb > 1 ? 's' : ''} would refuse this save` : 'Review and save'} data-key={MOD + 'S'}
          onClick={() => con.open({ dialog: 'save' })}>
          Save<Count n={ch} className="savec" />
        </Button></>}
      </div>
    </header>
  );
}
