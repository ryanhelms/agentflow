import { useEffect, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { ACTION_NAMES, OFFLINE_NOTES, STREAM_LABELS } from '../live/overview';
import { createTimeline } from '../live/timeline';

type Controller = ReturnType<typeof createTimeline>;

/**
 * The operation timeline of the Overview: one operation per row with its steps, links, plugin
 * notes and AI usage, filters by worktree, state and origin, and "Show more". React draws the
 * frame once; the timeline controller (`live/timeline.ts`, the original's own code) keeps
 * everything inside it, the notes about the stream included, so rows keep focus and marks through
 * an update. `root` is the element that holds this panel and the Approvals panel: "Show in
 * Approvals" moves there.
 */
export function Timeline({ root }: { root: () => HTMLElement | null }) {
  const host = usePart<HostApi>('daemon');
  const raw = useStore(host.store, (s) => s.live.timeline);
  const stream = useStore(host.store, (s) => s.stream);
  const ready = useStore(host.store, (s) => s.ready);
  const made = useRef<Controller | null>(null);
  const seen = useRef<unknown>(null);

  useEffect(() => {
    made.current = createTimeline({ root: root(), worktree: host.worktree, announce, actionName: (action: string) => ACTION_NAMES[action] });
    return () => { made.current = null; };
  }, [host]); // eslint-disable-line react-hooks/exhaustive-deps

  // A value is marked and announced only when it replaces one the stream delivered before.
  useEffect(() => {
    const flash = !!seen.current && !!raw;
    seen.current = raw;
    made.current?.show(raw, flash);
  }, [raw]);
  useEffect(() => {
    const state = Object.hasOwn(STREAM_LABELS, stream.state) ? stream.state : 'connecting';
    made.current?.status({ state, offline: state === 'offline' ? OFFLINE_NOTES[stream.reason || ''] || '' : '', ready, present: !!raw });
  }, [stream, ready, raw]);

  return (
    <section className="ov-sec timeline-panel" id="timeline-panel" aria-labelledby="timeline-title">
      <div className="ov-head"><h2 id="timeline-title" tabIndex={-1}>Timeline</h2><span className="tag" id="timeline-count" /></div>
      <p id="timeline-note" className="live-note" hidden />
      <p id="timeline-wait" className="ov-empty" role="status">Waiting for live updates…</p>
      <div id="timeline-body" hidden>
        <form id="timeline-filters" className="timeline-filters" aria-label="Filter the timeline">
          <label>Worktree<select id="timeline-worktree" /></label>
          <label>State<select id="timeline-state" /></label>
          <label>Origin<select id="timeline-origin" /></label>
          <button id="timeline-reset" className="btn btn-sm" type="button" hidden>Clear filters</button>
        </form>
        <p id="timeline-summary" className="timeline-summary" hidden />
        <ol className="ov-rows live-list timeline-list" id="timeline-list" aria-labelledby="timeline-title" />
        <p id="timeline-empty" className="live-empty" hidden />
        <button id="timeline-more" className="btn btn-sm" type="button" hidden>Show more</button>
        <p id="timeline-truncated" className="panel-hint" hidden>Older operations are not shown. Run <code>agentflow events</code> to list them.</p>
        <p className="panel-hint">Operations run from the command line, from agents and from this console. An operation’s ID is on its line in <code>~/.agentflow/audit.log</code>. When that file reaches 10 MB, Agentflow renames it to <code>audit.log.1</code> and deletes the older <code>audit.log.1</code>, so an old ID may be in <code>audit.log.1</code> or deleted.</p>
      </div>
    </section>
  );
}
