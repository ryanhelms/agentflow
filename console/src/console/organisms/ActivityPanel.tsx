import { useEffect, useMemo, useRef } from 'react';
import { Untrusted } from '../atoms/Marked';
import { usePart, useStore } from '../../sdk/core';
import { useWireState } from '../contracts/react';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { Fact, LiveList, LiveRow, LiveUpdateProvider, useLiveUpdate } from '../molecules/LiveRows';
import {
  activityChanges, activityModel, CI_LABELS, clock, counting, dependsText, health, issueStatus, outbound, pullReadiness, recentKind, recentText, reviewLabel, sentence,
  type Activity, type Issue, type Pull, type Recent,
} from '../screens/overview/panels-model';
import { streamNote, useLast, useTicker } from '../screens/overview/live';

/** Where a row's work is: this worktree, or another one by name. */
const place = (worktree: string, own: string): string => (!worktree ? '' : worktree === own ? 'This worktree' : 'Worktree ' + worktree);

function PullRow({ pull, activity, own }: { pull: Pull; activity: Activity; own: string }) {
  const ready = pullReadiness(pull);
  return (
    <LiveRow id={String(pull.number)}>
      <div className="row-head">
        <a className="row-title" target="_blank" rel="noopener noreferrer" href={outbound(pull.url) || undefined}>
          <span className="row-number">{'#' + pull.number}</span>{' '}<Fact name="title" className="" untrusted value={pull.title || 'Untitled pull request'} />
        </a>
        <Fact name="status" className="tag" value={ready.label} state={ready.tone} />
      </div>
      <p className="row-facts">
        <Fact name="ci" shape value={CI_LABELS[pull.ci]} state={pull.ci || 'none'} />
        <Fact name="review" value={reviewLabel(pull.review)} />
        <Fact name="branch" untrusted value={pull.head && pull.base ? pull.head + ' into ' + pull.base : pull.head} />
        <Fact name="depends" value={dependsText(pull, activity)} />
        <Fact name="worktree" value={place(pull.worktree, own)} />
        <Fact name="author" quiet untrusted value={pull.author ? 'by ' + pull.author : ''} />
      </p>
      <Fact name="failed" as="p" className="row-note" untrusted value={pull.failed.length ? 'Failed: ' + pull.failed.join(', ') : ''} />
    </LiveRow>
  );
}

function IssueRow({ issue, own }: { issue: Issue; own: string }) {
  const status = issueStatus(issue);
  return (
    <LiveRow id={String(issue.number)}>
      <div className="row-head">
        <a className="row-title" target="_blank" rel="noopener noreferrer" href={outbound(issue.url) || undefined}>
          <span className="row-number">{'#' + issue.number}</span>{' '}<Fact name="title" className="" untrusted value={issue.title || 'Untitled issue'} />
        </a>
        <Fact name="status" className="tag" value={status.label} state={status.tone} />
      </div>
      <p className="row-facts">
        <Fact name="worktree" value={place(issue.worktree, own)} />
        <Fact name="labels" untrusted value={issue.labels.join(', ')} />
        <Fact name="assignees" untrusted value={issue.assignees.length ? 'Assigned to ' + issue.assignees.join(', ') : ''} />
      </p>
    </LiveRow>
  );
}

function RecentRow({ entry, own, now }: { entry: Recent; own: string; now: number }) {
  const commit = entry.commit, hook = entry.hook;
  return (
    <LiveRow id={entry.id}>
      <div className="row-head">
        <Fact name="what" shape quiet className="fact row-title" untrusted value={recentText(entry)} state={commit ? 'commit' : hook?.outcome} />
        <Fact name="when" as="time" quiet className="row-time" value={clock(entry.at, now)} dateTime={entry.at ? new Date(entry.at).toISOString() : undefined} />
      </div>
      <p className="row-facts">
        <Fact name="oid" as="code" quiet value={commit ? commit.oid.slice(0, 7) : ''} />
        <Fact name="branch" quiet untrusted value={commit?.branch ? 'on ' + commit.branch : ''} />
        <Fact name="kind" quiet value={recentKind(entry)} />
        <Fact name="client" quiet value={hook?.client ? 'from ' + hook.client : ''} />
        <Fact name="worktree" quiet value={place(entry.worktree, own)} />
      </p>
    </LiveRow>
  );
}

/**
 * The Activity panel of the Overview: open pull requests with one readiness label each, the
 * issues bound to the repository's worktrees, recent commits and stopped hooks, and the state of
 * the connection to GitHub. It shows the repository-wide "activity" state of the event stream.
 */
export function ActivityPanel() {
  const host = usePart<HostApi>('daemon');
  const hs = useStore(host.store);
  const state = useWireState('activity');
  const model = useMemo(() => (state ? activityModel(state) : null), [state]);
  const shown = useLast(model);
  const update = useLiveUpdate(model);
  const before = useRef<Activity | null>(null);
  const now = Date.now();
  useTicker(counting(shown, null, now));

  useEffect(() => {
    const was = before.current;
    if (!model) return;
    before.current = model;
    if (was && update.flash) announce(sentence(activityChanges(was, model, Date.now())));
  }, [model]); // eslint-disable-line react-hooks/exhaustive-deps

  const note = streamNote(hs, !!state, !!shown, 'Activity', 'The live stream has no activity for this repository yet.');
  const github = shown ? health(shown.github, now) : null;
  const quiet = shown?.github.state === 'disabled' ? 'GitHub is not connected.' : '';
  const own = host.worktree;
  return (
    <section className="panel activity-panel" id="activity-panel" aria-labelledby="activity-title">
      <div className="section-heading">
        <h2 id="activity-title" tabIndex={-1}>Activity</h2>
        <span id="github-health" className="health" data-state={github?.state ?? 'unknown'} hidden={!github}><span className="state-mark" aria-hidden="true" /><span id="github-label">{github?.label}</span></span>
      </div>
      <p id="activity-live-note" className="live-note" hidden={!note}>{note}</p>
      <p id="github-note" className="muted" hidden={!github?.note}>{github?.note ? <Untrusted text={github.note} /> : null}</p>
      <p id="activity-wait" className="muted" role="status" aria-live="polite" hidden={!!shown || !!note}>Waiting for live updates…</p>
      <div id="activity-body" className="activity-columns" hidden={!shown}>
        <LiveUpdateProvider value={update}>
          <div>
            <h3 id="pulls-title">Pull requests <span className="tag" id="pull-count">{shown?.pulls.length ? String(shown.pulls.length) : ''}</span></h3>
            <LiveList id="pull-list" labelledBy="pulls-title" empty={shown ? quiet || 'No open pull requests.' : undefined}>
              {shown ? shown.pulls.map((pull) => <PullRow key={pull.number} pull={pull} activity={shown} own={own} />) : []}
            </LiveList>
          </div>
          <div>
            <h3 id="issues-title">Issues <span className="tag" id="issue-count">{shown?.issues.length ? String(shown.issues.length) : ''}</span></h3>
            <LiveList id="issue-list" labelledBy="issues-title" empty={shown ? quiet || 'No issues are bound to this repository’s worktrees.' : undefined}>
              {(shown?.issues ?? []).map((issue) => <IssueRow key={issue.number} issue={issue} own={own} />)}
            </LiveList>
          </div>
          <div>
            <h3 id="recent-title">Recent commits and hooks</h3>
            <LiveList id="recent-list" labelledBy="recent-title" empty={shown ? 'No commits or stopped hooks recorded yet.' : undefined}>
              {(shown?.recent ?? []).map((entry) => <RecentRow key={entry.id} entry={entry} own={own} now={now} />)}
            </LiveList>
          </div>
        </LiveUpdateProvider>
      </div>
    </section>
  );
}
