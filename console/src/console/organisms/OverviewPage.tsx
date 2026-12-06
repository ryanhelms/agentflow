import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Untrusted } from '../atoms/Marked';
import { useCatalog, usePart, useStore } from '../../sdk/core';
import { LiveFact } from '../molecules';
import type { AttentionItem, HostApi } from '../host';
import { EXAMPLES, type ConsoleApi } from '../part';
import type { OverviewApi } from '../screens/overview/part';
import { announce } from '../live/announce';
import { approvalExplanation, checkoutAttention, commanderItem, checkoutFacts, clock, OFFLINE_NOTES, OPERATIONS, outbound, overviewState, plural, ROLE_NAMES, STREAM_LABELS } from '../live/overview';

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
    <section className="checkout" aria-labelledby="checkout-title">
      <div className="section-heading">
        <h2 id="checkout-title">Checkout</h2>
        <span className="checkout-pills">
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
/**
 * Reply to a worker that asked through Agent Commander. The first send asks the daemon to review
 * the reply; where the policy wants a confirmation, the button becomes "Confirm send" and the
 * second send carries the approval. Editing the reply starts over.
 */
function ReplyForm({ entry }: { entry: AttentionItem }) {
  const host = usePart<HostApi>('daemon');
  const [answer, setAnswer] = useState('');
  const [approval, setApproval] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!answer.trim()) return;
    setBusy(true);
    try {
      const body: Record<string, string> = { run_id: entry.run_id || '', request_id: entry.request_id || '', answer };
      if (approval) body.approval = approval;
      const result = await host.request<{ approval?: string; state?: string; reason?: string }>('api/reply', body);
      if (result.approval) {
        setApproval(result.approval);
        setMessage(approvalExplanation(result));
      } else if (result.state === 'answered') {
        setApproval('');
        setMessage('Reply delivered.');
        await host.loadRequests();
      } else throw new Error(result.reason || 'The reply has no confirmed delivery status. Use Resync to check.');
    } catch (err) {
      setApproval('');
      setMessage(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };
  return (
    <form className="reply-form" onSubmit={send}>
      <label>Reply to this worker
        <textarea rows={2} required readOnly={busy} value={answer} onChange={(e) => { setAnswer(e.target.value); setApproval(''); setMessage(''); }} />
      </label>
      <button type="submit" className="button secondary small" disabled={busy}>{approval ? 'Confirm send' : 'Review reply'}</button>
      <p className="reply-status" role="status" aria-live="polite">{message}</p>
    </form>
  );
}

/** What needs attention: this checkout's own items, then the worker requests of the Agent Commander session that opened this tab. */
function Attention() {
  const hs = useStore(usePart<HostApi>('daemon').store);
  const entries = [...checkoutAttention(hs.loaded || {}, overviewState(hs.live.overview)), ...hs.requests.filter(commanderItem)]
    .filter((entry) => !(entry.run_id || entry.request_id) || hs.commander);
  const note = hs.commanderNote || (entries.length ? '' : 'Nothing in this checkout needs attention.');
  return (
    <section className="panel" aria-labelledby="attention-title">
      <div className="section-heading"><h2 id="attention-title">Needs attention</h2></div>
      <p className="muted" id="activity-note" hidden={!note}>{note}</p>
      <ul className="rows" id="attention-list">
        {entries.map((entry, i) => {
          const href = outbound(entry.url);
          return (
            <li key={(entry.request_id || entry.title) + i}>
              <div className="attention-item">
                <strong><Untrusted text={entry.title} /></strong>
                {href ? <a href={href} target="_blank" rel="noopener noreferrer">Open</a> : null}
              </div>
              {entry.detail ? <p className="attention-detail"><Untrusted text={entry.detail} /></p> : null}
              {entry.run_id && entry.request_id ? <ReplyForm entry={entry} /> : null}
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
    <section className="panel roles-panel" aria-labelledby="routing-title">
      <div className="section-heading"><h2 id="routing-title">Provider roles</h2><a href="#providers">Manage</a></div>
      {roles.length ? (
        <table className="tbl" id="routing-list">
          <thead><tr><th scope="col">Role</th><th scope="col">Provider</th></tr></thead>
          <tbody>
            {roles.map((item) => (
              <tr key={item.role} className="route">
                <td><a href={'#providers?role=' + encodeURIComponent(item.role)}>{ROLE_NAMES[item.role] || item.role}</a></td>
                <td><code>{item.selected || 'Unconfigured'}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted" id="routing-list">No resolved provider roles are available.</p>}
    </section>
  );
}

/** The repository overview: the checkout, what needs attention, approvals, activity, the timeline and provider roles. */
export function OverviewPage() {
  const loaded = useStore(usePart<HostApi>('daemon').store, (s) => !!s.loaded);
  // The demo draws this page only while it is open: its example reply form would otherwise be the
  // first form of every demo page. The real build keeps it mounted, so changes are announced from any page.
  const open = useStore(usePart<ConsoleApi>('console').store, (s) => s.view === 'overview');
  // the catalog tells the page when a panel is added or taken away
  useCatalog();
  const panels = usePart<OverviewApi>('overview').panels();
  if (EXAMPLES && !open) return null;
  return (
    <div className="pg">
      <div className="pb ov" id="page-overview" tabIndex={-1}>
        <div className="page-heading"><h1 id="overview-title" tabIndex={-1}>Overview</h1></div>
        {loaded ? <><Checkout /><Attention />{panels.map(({ id, Panel }) => <Panel key={id} />)}<Roles /></> : <p className="muted" role="status" aria-live="polite">Opening the checkout…</p>}
      </div>
    </div>
  );
}
