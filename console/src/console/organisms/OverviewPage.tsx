import { useEffect, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import { LiveFact } from '../molecules';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { checkoutAttention, checkoutFacts, clock, OFFLINE_NOTES, OPERATIONS, outbound, overviewState, plural, ROLE_NAMES, STREAM_LABELS } from '../live/overview';

/** Polite announcements of live changes, for screen readers. `announce` writes into it. */
export function LiveAnnouncer() {
  return <p id="live-announcer" className="sr-only" aria-live="polite" aria-atomic="true" />;
}

/**
 * The checkout: its name and path, whether it is clean, a git operation in progress, and the
 * facts the stream keeps current. A value that changes live is marked and announced.
 */
function Checkout() {
  const host = usePart<HostApi>('daemon');
  const hs = useStore(host.store);
  const loaded = hs.loaded || {};
  const live = overviewState(hs.live.overview);
  // a change is marked only between two live values: the first one and a reload are quiet
  const before = useRef(live);
  const flash = !!before.current && !!live;
  const said = useRef<string[]>([]);
  const problems = useRef<number | null>(null);
  const facts = checkoutFacts(loaded, live);
  const name = loaded.repository || loaded.root?.split(/[\\/]/).pop() || 'Local checkout';
  const running = facts.operation ? (OPERATIONS[facts.operation] || facts.operation) + ' in progress' : '';
  const issues = live ? live.problems.length : null;
  const say = (text: string) => () => { said.current.push(text); };

  useEffect(() => {
    if (flash && issues !== null && problems.current !== null && problems.current !== issues) {
      said.current.push(issues ? 'The configuration has ' + plural(issues, 'problem') : 'The configuration problems are resolved');
    }
    if (issues !== null) problems.current = issues;
    before.current = live;
    if (said.current.length) { announce(said.current.join('. ') + '.'); said.current = []; }
  });

  const stream = Object.hasOwn(STREAM_LABELS, hs.stream.state) ? hs.stream.state : 'connecting';
  const since = hs.loadedAt ? ' The overview shows the values loaded at ' + clock(hs.loadedAt) + '.' : '';
  let note = '';
  if (stream === 'offline') note = OFFLINE_NOTES[hs.stream.reason || ''] || 'Live updates are offline.' + (live ? ' The overview shows the last values it received.' : since) + ' The console keeps retrying.';
  else if (stream === 'live' && hs.ready && !live) note = 'The live stream has no data for this worktree yet.' + since;

  const rows: Array<[key: string, label: string, value: string, follows: boolean]> = [
    ['branch', 'Branch', facts.branchText, true], ['revision', 'Revision', facts.head.slice(0, 12) || 'No commits yet', true], ['changes', 'Changes', facts.changes, true],
    ['cli', 'Running CLI', loaded.version || '', false], ['pin', 'Workflow pin', loaded.pin || '', false],
  ];
  return (
    <section className="ov-sec checkout" aria-labelledby="checkout-title">
      <div className="ov-head">
        <h2 id="checkout-title">Checkout</h2>
        <span className="ov-pills">
          <LiveFact id="git-operation" className="pill warn" hidden={!running} value={running} flash={flash} onChange={say(running || 'The git operation finished')} />
          <LiveFact id="working-state" className={'pill' + (facts.dirty ? ' warn' : '')} value={facts.dirty ? 'Uncommitted changes' : 'Clean worktree'} flash={flash}
            onChange={say(facts.dirty ? 'The worktree has uncommitted changes' : 'The worktree is clean')} />
        </span>
      </div>
      <div className="checkout-name" id="checkout-name">{name}</div>
      <code className="root-path" id="root-path">{loaded.root || 'Worktree path unavailable'}</code>
      <dl id="repo-metadata" className="metadata">
        {rows.map(([key, label, value, follows]) => (
          <div key={key}>
            <dt>{label}</dt>
            <LiveFact as="dd" data-field={key} value={value || 'Unavailable'} flash={flash && follows} onChange={say(label + ' changed to ' + (value || 'unavailable'))} />
          </div>
        ))}
      </dl>
      <p id="live-note" className="live-note" hidden={!note}>{note}</p>
    </section>
  );
}

/** What needs attention in this checkout. Text from the repository is text; a link opens only http and https. */
function Attention() {
  const hs = useStore(usePart<HostApi>('daemon').store);
  const entries = checkoutAttention(hs.loaded || {}, overviewState(hs.live.overview));
  return (
    <section className="ov-sec" aria-labelledby="attention-title">
      <div className="ov-head"><h2 id="attention-title">Needs attention</h2></div>
      <p className="ov-empty" id="activity-note" hidden={entries.length > 0}>{entries.length ? '' : 'Nothing in this checkout needs attention.'}</p>
      <ul className="ov-rows" id="attention-list">
        {entries.map((entry, i) => {
          const href = outbound(entry.url);
          return (
            <li key={entry.title + i}>
              <div className="attention-item">
                <strong>{entry.title}</strong>
                {href ? <a href={href} target="_blank" rel="noopener noreferrer">Open</a> : null}
              </div>
              {entry.detail ? <p className="attention-detail">{entry.detail}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The provider each role resolves to. Providers are managed in Settings, which is still in the classic console. */
function Roles() {
  const hs = useStore(usePart<HostApi>('daemon').store);
  const roles = hs.loaded?.config?.providers?.roles || [];
  return (
    <section className="ov-sec roles-panel" aria-labelledby="routing-title">
      <div className="ov-head"><h2 id="routing-title">Provider roles</h2><a href="../#providers">Manage</a></div>
      {roles.length ? (
        <table className="tbl" id="routing-list">
          <thead><tr><th scope="col">Role</th><th scope="col">Provider</th></tr></thead>
          <tbody>
            {roles.map((item) => (
              <tr key={item.role} className="route">
                <td><a href={'../#providers?role=' + encodeURIComponent(item.role)}>{ROLE_NAMES[item.role] || item.role}</a></td>
                <td><code>{item.selected || 'Unconfigured'}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="ov-empty" id="routing-list">No resolved provider roles are available.</p>}
    </section>
  );
}

/** The repository overview: the checkout, what needs attention, approvals, activity, the timeline and provider roles. */
export function OverviewPage() {
  const loaded = useStore(usePart<HostApi>('daemon').store, (s) => !!s.loaded);
  return (
    <div className="pg">
      <div className="ph"><h1 id="overview-title" tabIndex={-1}>Overview</h1></div>
      <div className="pb ov" id="page-overview">
        {loaded ? <><Checkout /><Attention /><Roles /></> : <p className="ov-empty" role="status">Opening the checkout…</p>}
      </div>
    </div>
  );
}
