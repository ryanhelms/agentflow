import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import { useWireState } from '../contracts/react';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { ACTION_NAMES } from '../live/overview';
import { CommandBox, Fact, LiveList, LiveRow, LiveUpdateProvider, mark, useLiveUpdate } from '../molecules/LiveRows';
import type { OverviewApi } from '../screens/overview/part';
import { actionNamer, approvalChanges, approvalRow, approvalsModel, counting, sentence, tickChanges, waiting, type Approval, type Approvals } from '../screens/overview/panels-model';
import { streamNote, useLast, useTicker } from '../screens/overview/live';

const actionName = actionNamer((action) => ACTION_NAMES[action]);

function ApprovalRowView({ item, now }: { item: Approval; now: number }) {
  const row = approvalRow(item, now);
  return (
    <LiveRow id={item.id}>
      <div className="row-head">
        <Fact name="action" as="strong" className="row-title" value={actionName(item.action)} />
        <Fact name="status" className="tag" value={row.status.label} state={row.status.tone} />
      </div>
      <p className="row-facts">
        <Fact name="expiry" shape quiet value={row.expiry} state={row.expiryState} />
        <Fact name="requested" quiet value={row.requested} />
        <Fact name="class" quiet value={row.klass} />
        <Fact name="client" quiet value={row.client} />
        <Fact name="source" quiet value={row.source} />
        <Fact name="id" as="code" quiet value={row.id} />
      </p>
      {/* A plugin's request is approved from the person's own terminal: the command to copy, never a button that approves. */}
      <div className="approval-plugin" data-part="plugin" hidden={!row.approve}>
        {row.approve ? (
          <>
            <p>{row.gone
              ? 'The console daemon restarted after this plugin asked, so the write that waited is gone. Approving it runs nothing: this command refuses the request and cancels it.'
              : 'A plugin asked for this write. To approve it, run this in your own terminal.'}</p>
            <CommandBox key={row.gone ? 'cancel' : 'approve'} command={row.approve} what={row.gone ? 'Command that cancels the request' : 'Approve command'} onSaid={announce} />
          </>
        ) : null}
      </div>
    </LiveRow>
  );
}

/**
 * The Approvals panel of the Overview: open requests with a countdown, and recent outcomes. It
 * shows the repository-wide "approvals" state of the event stream, keeps the last values while
 * the stream is away, and announces what changed.
 */
export function ApprovalsPanel() {
  const hs = useStore(usePart<HostApi>('daemon').store);
  const state = useWireState('approvals');
  const model = useMemo(() => (state ? approvalsModel(state) : null), [state]);
  const shown = useLast(model);
  const update = useLiveUpdate(model);
  // approvals announced at one minute and at expiry
  const warned = useRef(new Set<string>()), lapsed = useRef(new Set<string>());
  const before = useRef<Approvals | null>(null);
  const now = Date.now();
  const tick = useTicker(counting(null, shown, now));

  useEffect(() => {
    const was = before.current;
    if (!model) return;
    before.current = model;
    if (was && update.flash) announce(sentence(approvalChanges(was, model, Date.now(), actionName, lapsed.current)));
  }, [model]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tick && before.current) announce(sentence(tickChanges(before.current, Date.now(), actionName, warned.current, lapsed.current)));
  }, [tick]);

  // "Show in Approvals" of the timeline: move here and highlight the request. The request is
  // answered in the session that asked; this panel shows its details.
  const spotlight = useStore(usePart<OverviewApi>('overview').store, (s) => s.spotlight);
  const heading = useRef<HTMLHeadingElement>(null);
  const seen = useRef(spotlight);
  useLayoutEffect(() => {
    if (!spotlight || spotlight === seen.current || !heading.current) return;
    seen.current = spotlight;
    const row = [...(document.getElementById('approval-open')?.children ?? [])].find((node): node is HTMLElement => node instanceof HTMLElement && node.dataset.key === spotlight.id);
    (row ?? heading.current).scrollIntoView({ block: 'center' });
    heading.current.focus({ preventScroll: true });
    if (row) mark(row);
    announce(row ? 'Approvals. The request is highlighted.' : 'Approvals. This request is not in the open list.');
  }, [spotlight]);

  const note = streamNote(hs, !!state, !!shown, 'Approvals', 'The live stream has no approvals for this repository yet.');
  const pending = shown ? waiting(shown, now) : 0;
  return (
    <section className="panel" id="approvals-panel" aria-labelledby="approvals-title">
      <div className="section-heading"><h2 id="approvals-title" tabIndex={-1} ref={heading}>Approvals</h2><span className="tag" data-state="warn" id="approval-count">{pending ? pending + ' waiting' : ''}</span></div>
      <p id="approvals-note" className="live-note" hidden={!note}>{note}</p>
      <p id="approvals-wait" className="muted" role="status" aria-live="polite" hidden={!!shown || !!note}>Waiting for live updates…</p>
      <div id="approvals-body" hidden={!shown}>
        <LiveUpdateProvider value={update}>
          <h3 id="approval-open-title">Open</h3>
          <LiveList id="approval-open" labelledBy="approval-open-title" empty={shown ? 'Nothing is waiting for approval.' : undefined}>
            {(shown?.open ?? []).map((item) => <ApprovalRowView key={item.id} item={item} now={now} />)}
          </LiveList>
          <h3 id="approval-recent-title">Recent outcomes</h3>
          <LiveList id="approval-recent" labelledBy="approval-recent-title" empty={shown ? 'No approvals ended in the last 24 hours.' : undefined}>
            {(shown?.recent ?? []).map((item) => <ApprovalRowView key={item.id} item={item} now={now} />)}
          </LiveList>
        </LiveUpdateProvider>
        <p className="muted panel-hint">Answer an approval in the agent session or terminal that asked for it.</p>
      </div>
    </section>
  );
}
