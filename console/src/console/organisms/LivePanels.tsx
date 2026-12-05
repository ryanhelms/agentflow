import { useEffect, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { ACTION_NAMES, OFFLINE_NOTES, STREAM_LABELS } from '../live/overview';
import { createPanels } from '../live/panels';

type Panels = ReturnType<typeof createPanels>;

/**
 * The Approvals and Activity panels of the Overview. React draws the frame of each panel and the
 * notes about the stream; the rows inside the lists are kept by the panels controller
 * (`live/panels.ts`, the original's own code), which updates them in place so focus, marks and
 * countdowns survive an update. Both panels show a repository-wide state of the event stream.
 */
export function LivePanels() {
  const host = usePart<HostApi>('daemon');
  const hs = useStore(host.store);
  const root = useRef<HTMLDivElement>(null);
  const panels = useRef<Panels | null>(null);
  const seen = useRef<{ activity: unknown; approvals: unknown }>({ activity: null, approvals: null });

  useEffect(() => {
    const made = createPanels({ root: root.current, worktree: host.worktree, announce, actionName: (action: string) => ACTION_NAMES[action] });
    panels.current = made;
    return () => { made.stop(); panels.current = null; };
  }, [host]);

  // A value is marked and announced only when it replaces one the stream delivered before.
  const { activity, approvals } = hs.live;
  useEffect(() => {
    const flash = !!seen.current.activity && !!activity;
    seen.current.activity = activity;
    panels.current?.showActivity(activity, flash);
  }, [activity]);
  useEffect(() => {
    const flash = !!seen.current.approvals && !!approvals;
    seen.current.approvals = approvals;
    panels.current?.showApprovals(approvals, flash);
  }, [approvals]);

  const stream = Object.hasOwn(STREAM_LABELS, hs.stream.state) ? hs.stream.state : 'connecting';
  // the controller keeps the last values on screen, so "shown" outlives a resync
  const shown = { activity: !!activity || !!panels.current?.activity, approvals: !!approvals || !!panels.current?.approvals };
  const note = (key: 'activity' | 'approvals', label: string, empty: string) => {
    if (stream === 'offline') return OFFLINE_NOTES[hs.stream.reason || ''] || 'Live updates are offline. ' + (shown[key] ? label + ' shows the last values it received.' : label + ' appears when they return.') + ' The console keeps retrying.';
    if (stream === 'live' && hs.ready && !hs.live[key]) return empty;
    return '';
  };
  const approvalsNote = note('approvals', 'Approvals', 'The live stream has no approvals for this repository yet.');
  const activityNote = note('activity', 'Activity', 'The live stream has no activity for this repository yet.');

  return (
    <div className="live-panels" ref={root}>
      <section className="ov-sec" id="approvals-panel" aria-labelledby="approvals-title">
        <div className="ov-head"><h2 id="approvals-title" tabIndex={-1}>Approvals</h2><span className="tag" data-state="warn" id="approval-count" /></div>
        <p id="approvals-note" className="live-note" hidden={!approvalsNote}>{approvalsNote}</p>
        <p id="approvals-wait" className="ov-empty" role="status" hidden={shown.approvals || !!approvalsNote}>Waiting for live updates…</p>
        <div id="approvals-body" hidden={!shown.approvals}>
          <h3 id="approval-open-title">Open</h3>
          <ul className="ov-rows live-list" id="approval-open" aria-labelledby="approval-open-title" />
          <h3 id="approval-recent-title">Recent outcomes</h3>
          <ul className="ov-rows live-list" id="approval-recent" aria-labelledby="approval-recent-title" />
          <p className="panel-hint">Answer an approval in the agent session or terminal that asked for it.</p>
        </div>
      </section>
      <section className="ov-sec activity-panel" id="activity-panel" aria-labelledby="activity-title">
        <div className="ov-head">
          <h2 id="activity-title" tabIndex={-1}>Activity</h2>
          <span id="github-health" className="health" data-state="unknown" hidden><span className="state-mark" aria-hidden="true" /><span id="github-label" /></span>
        </div>
        <p id="activity-live-note" className="live-note" hidden={!activityNote}>{activityNote}</p>
        <p id="github-note" className="ov-empty" hidden />
        <p id="activity-wait" className="ov-empty" role="status" hidden={shown.activity || !!activityNote}>Waiting for live updates…</p>
        <div id="activity-body" className="activity-columns" hidden={!shown.activity}>
          <div>
            <h3 id="pulls-title">Pull requests <span className="tag" id="pull-count" /></h3>
            <ul className="ov-rows live-list" id="pull-list" aria-labelledby="pulls-title" />
          </div>
          <div>
            <h3 id="issues-title">Issues <span className="tag" id="issue-count" /></h3>
            <ul className="ov-rows live-list" id="issue-list" aria-labelledby="issues-title" />
          </div>
          <div>
            <h3 id="recent-title">Recent commits and hooks</h3>
            <ul className="ov-rows live-list" id="recent-list" aria-labelledby="recent-title" />
          </div>
        </div>
      </section>
    </div>
  );
}
