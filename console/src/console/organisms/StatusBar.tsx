import { usePart, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import type { StreamApi } from '../../sdk/stream';
import { Glyph, MenuButton, type MenuItem } from '../../sdk/ui';
import { LiveDot } from '../atoms';
import { eventText } from '../molecules';
import { BUILT_IN, type ConsoleApi } from '../part';
import type { DaemonApi, Link } from '../daemon';
import type { RealConfig } from '../../sdk/config/real';

const LINK: Record<Link, string> = { example: 'example data', live: 'live', connecting: 'connecting', reconnecting: 'reconnecting', offline: 'offline', 'signed-out': 'not signed in' };

function RealStatus({ real, con }: { real: RealConfig; con: ConsoleApi }) {
  const state = useStore(real.store);
  return <button type="button" id="stchk" className={state.error ? 'bad' : undefined} onClick={() => con.go({ view: 'files' })}>
    <Glyph name={state.error ? 'bad' : 'check'} size={13} /><span>{state.error ? 'Configuration needs attention' : state.status === 'idle' ? 'Open Flow or Files to load configuration' : state.status === 'loading' ? 'Loading configuration' : 'Repository files loaded'}</span>
  </button>;
}

/** Stream state, the latest event, checks, CI conflicts, layouts and the panel switches. */
export function StatusBar() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console'), stream = usePart<StreamApi>('stream');
  useStore(cfg.store);
  const host = useStore(usePart<DaemonApi>('daemon').store);
  const up = host.link === 'example' || host.link === 'live';
  const cs = useStore(con.store);
  const ss = useStore(stream.store);
  const dg = cfg.diags(), nb = dg.filter((d) => d.lvl === 'bad').length, nw = dg.filter((d) => d.lvl === 'warn').length;
  const conflicts = useStore(cfg.store, (s) => s.conflicts.length);
  const pl = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
  const group = (title: string, list: typeof BUILT_IN): MenuItem[] => list.length ? [{ group: title }, ...list.map((l) => ({ key: l.scope + l.name, label: l.name, current: l.name === cs.layout, run: () => con.applyLayout({ name: l.name }) }))] : [];
  const items = (): MenuItem[] => [
    ...group('Built in', BUILT_IN), ...group('Shared in this repository', cs.shared), ...group('Mine', cs.mine),
    { group: 'Current' }, { key: 'save', label: 'Save this layout', icon: 'plus', run: () => con.open({ dialog: 'layout' }) },
  ];
  const e = ss.last;
  // the AI sessions page has no docks
  const docks = cs.view !== 'ai';
  return (
    <footer className="status" id="status">
      <button type="button" id="stlive" className={up ? undefined : 'wrn'} data-tip={up ? 'Event stream. Click to pause or resume' : host.note || 'The console is not connected to the daemon'} onClick={() => stream.toggle()}>
        <LiveDot on={ss.on && up} beat={e?.id} /><span>{!ss.on ? (ss.waiting ? `paused, ${ss.waiting} waiting` : 'paused') : LINK[host.link]}</span>
      </button>
      <button type="button" className="tk" id="ticker" data-tip="Latest event. Click for the stream" onClick={() => con.openDock({ side: 'bottom', tab: 'events' })}>
        {e ? <span key={e.id}><span className="ty">{e.type}</span>  {eventText(e)}</span> : <span>Waiting for the first event</span>}
      </button>
      <div className="r">
        {cfg.real() ? <RealStatus real={cfg.real()!} con={con} /> : <button type="button" id="stchk" className={nb ? 'bad' : nw ? 'wrn' : undefined} data-tip="Open checks" onClick={() => con.openDock({ side: 'bottom', tab: 'checks' })}>
          <Glyph name={nb ? 'bad' : nw ? 'warn' : 'check'} size={13} />
          <span>{nb ? `${nb} blocking${nw ? `, ${pl(nw, 'warning')}` : ''}` : nw ? pl(nw, 'warning') : 'Checks pass'}</span>
        </button>}
        {conflicts ? (
          <button type="button" id="stcf" className="wrn" data-tip="CI settings differ between GitHub and agentflow" onClick={() => con.open({ dialog: 'conflicts' })}>
            <Glyph name="merge" size={13} /><span>{pl(conflicts, 'CI conflict')}</span>
          </button>
        ) : null}
        <MenuButton small right items={items} glyph="layout" tip="Panel layouts" label="Panel layouts" className="stlay" id="stlay">{cs.layout}</MenuButton>
        <button type="button" id="stb" aria-label="Bottom panel" data-tip={docks ? 'Bottom panel' : 'This page has no panels'} data-key={docks ? 'B' : undefined} aria-pressed={docks && cs.bottom.open && !cs.focus} disabled={!docks} onClick={() => con.toggleDock({ side: 'bottom' })}><Glyph name="pbottom" size={14} /></button>
        <button type="button" id="str" aria-label="Side panel" data-tip={docks ? 'Side panel' : 'This page has no panels'} aria-pressed={docks && cs.right.open && !cs.focus} disabled={!docks} onClick={() => con.toggleDock({ side: 'right' })}><Glyph name="pright" size={14} /></button>
        <button type="button" aria-label="Focus mode" data-tip="Focus mode" data-key="." onClick={() => con.focus({})}><Glyph name="focus" size={14} /></button>
      </div>
    </footer>
  );
}
