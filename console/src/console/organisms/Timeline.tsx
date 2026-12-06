import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type RefObject } from 'react';
import { Untrusted } from '../atoms/Marked';
import { flushSync } from 'react-dom';
import { usePart, useStore } from '../../sdk/core';
import { useWireState } from '../contracts/react';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { ACTION_NAMES, OFFLINE_NOTES, STREAM_LABELS } from '../live/overview';
import { Fact, LiveList, LiveRow, LiveUpdateProvider, useLiveUpdate } from '../molecules/LiveRows';
import { sentence } from '../screens/overview/panels-model';
import { useLast } from '../screens/overview/live';
import type { OverviewApi } from '../screens/overview/part';
import {
  changes, className, clock, codeText, controls, defaultFilters, labelledSteps, linkLabel, stepLabel, matches, operationName, origin, PAGE_SIZE, placeOf, shownState, STATE_VIEWS, summary,
  timelineModel, usageText, waitingText,
  type Annotation, type Choice, type Filters, type Operation, type TimelineModel,
} from '../screens/overview/timeline-model';
import { decodeState } from '../contracts/states';

// The browser fixture reads the timeline's readers through this, as it does for Settings.
Object.assign(globalThis, {
  AgentflowTimeline: {
    read: (raw: unknown) => { const state = decodeState('timeline', raw); return state ? timelineModel(state) : null; },
    origin, codeText, stepLabel, linkLabel,
  },
});

const known = (action: string): string | undefined => ACTION_NAMES[action];

/** A time with its machine-readable form and, on hover, its full form. */
function When({ at, now, seconds = false }: { at: number; now: number; seconds?: boolean }) {
  return <time dateTime={at ? new Date(at).toISOString() : undefined} title={at ? new Date(at).toLocaleString() : undefined}>{clock(at, now, seconds)}</time>;
}

/**
 * One plugin note under an operation. The plugin's ID labels both the note and its link, so its
 * text is never read as Agentflow's own.
 */
function AnnotationRow({ note, now }: { note: Annotation; now: number }) {
  const from = note.plugin || 'an unknown plugin';
  return (
    <LiveRow id={note.id} className="timeline-annotation" level={note.level}>
      <span className="fact timeline-annotation-from" data-state={note.level}>
        <span className="state-mark" aria-hidden="true" /><span className="fact-text">{(note.level === 'warning' ? 'Warning from plugin ' : 'Note from plugin ') + from}</span>
      </span>{' '}
      <span className="timeline-annotation-text"><Untrusted text={note.text} /></span>
      {note.url ? <>{' '}<a href={note.url} target="_blank" rel="noopener noreferrer">{new URL(note.url).host + ' (link from plugin ' + from + ')'}</a></> : null}
      {' '}<When at={note.at} now={now} />
    </LiveRow>
  );
}

function OperationRow({ op, own, now, onJump, onCopy }: { op: Operation; own: string; now: number; onJump(id: string): void; onCopy(id: string): void }) {
  const state = shownState(op, now);
  const view = STATE_VIEWS[state];
  const title = operationName(op, known);
  const from = origin(op.client);
  const moved = op.updated - op.started >= 60000;
  const waiting = op.state === 'awaiting_approval' || op.state === 'approved';
  return (
    <LiveRow id={op.id} className="live-row timeline-row" state={state}>
      <div className="row-head">
        <Fact name="what" shape className="fact row-title" value={title} state={state} />
        <Fact name="status" className="tag" value={view.label} state={view.tone} />
      </div>
      <Fact name="subject" as="p" className="timeline-subject" untrusted value={op.subject} />
      <p className="row-facts">
        <Fact name="origin" quiet value={from.from || from.label} />
        <Fact name="worktree" quiet value={placeOf(op.worktree, own)} />
        <Fact name="task" quiet value={op.task && !op.links.some((link) => link.kind === 'task') ? 'Task ' + op.task : ''} />
        <Fact name="branch" quiet value={op.branch && !op.links.some((link) => link.kind === 'branch') ? 'on ' + op.branch : ''} />
        <Fact name="when" as="time" quiet value={'Started ' + clock(op.started, now) + (moved ? ', last step ' + clock(op.updated, now) : '')} dateTime={op.started ? new Date(op.started).toISOString() : undefined} />
        <Fact name="class" quiet value={className(op.klass)} />
      </p>
      <Fact name="reason" as="p" className="row-note" value={codeText(op.state, op.code)} tone={op.state === 'failed' ? 'bad' : ''} />
      <Fact name="usage" as="p" className="timeline-usage" value={op.usage ? usageText(op.usage) : ''} />
      <p className="timeline-approval" data-part="approval" hidden={!waiting}>
        <Fact name="approval" quiet className="" value={waiting ? waitingText(op, now) : ''} />{' '}
        <button type="button" className="timeline-jump" aria-label={'Show in Approvals: ' + title} onClick={() => onJump(op.id)}>Show in Approvals</button>
      </p>
      <LiveList as="ol" className="timeline-steps" label={'Steps of ' + title} before={op.truncated ? <li className="timeline-step muted">Earlier steps are not shown.</li> : null}>
        {labelledSteps(op).map((step) => (
          <LiveRow key={step.id} id={step.id} className="timeline-step">
            <span className="fact" data-state={step.state}><span className="state-mark" aria-hidden="true" /><span className="fact-text">{step.label}</span></span>{' '}
            <When at={step.at} now={now} seconds />
          </LiveRow>
        ))}
      </LiveList>
      <LiveList className="timeline-annotations" label={'Plugin notes on ' + title} hidden={!op.annotations.length}>
        {op.annotations.map((note) => <AnnotationRow key={note.id} note={note} now={now} />)}
      </LiveList>
      <LiveList className="timeline-links" label={'Links of ' + title} hidden={!op.links.length}>
        {op.links.map((link) => {
          const key = link.kind + ':' + link.id + ':' + link.url;
          return (
            <LiveRow key={key} id={key} className="">
              {link.url ? <a href={link.url} target="_blank" rel="noopener noreferrer">{linkLabel(link)}</a> : <span>{linkLabel(link)}</span>}
            </LiveRow>
          );
        })}
      </LiveList>
      <p className="timeline-audit">
        <span>Operation ID</span>{' '}<code>{op.id}</code>{' '}
        <button type="button" className="timeline-jump" aria-label={'Copy ID: ' + title} onClick={() => onCopy(op.id)}>Copy ID</button>
      </p>
    </LiveRow>
  );
}

function FilterSelect({ id, label, choices, value, onChange, selectRef }: { id: string; label: string; choices: readonly Choice[]; value: string; onChange(value: string): void; selectRef?: RefObject<HTMLSelectElement> }) {
  return (
    <label>{label}
      <select id={id} ref={selectRef} value={value} onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange(event.target.value)}>
        {choices.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}

async function copyID(id: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(id);
    announce('Operation ID copied.');
  } catch {
    announce('The browser did not allow copying. Select the operation ID to copy it.');
  }
}

/**
 * The operation timeline of the Overview: one operation per row with its steps, links, plugin
 * notes and AI usage, filters by worktree, state and origin, and "Show more". It shows the
 * repository-wide "timeline" state of the event stream, keeps the last operations while the
 * stream is away, and announces results.
 */
export function Timeline() {
  const host = usePart<HostApi>('daemon');
  const overview = usePart<OverviewApi>('overview');
  const stream = useStore(host.store, (s) => s.stream);
  const ready = useStore(host.store, (s) => s.ready);
  const state = useWireState('timeline');
  const model = useMemo(() => (state ? timelineModel(state) : null), [state]);
  const shown = useLast(model);
  const update = useLiveUpdate(model);
  const own = host.worktree || '*';
  const [filters, setFilters] = useState<Filters>(() => defaultFilters(own));
  const [limit, setLimit] = useState(PAGE_SIZE);
  const before = useRef<TimelineModel | null>(null);
  const title = useRef<HTMLHeadingElement>(null), more = useRef<HTMLButtonElement>(null), worktree = useRef<HTMLSelectElement>(null);
  const now = Date.now();

  // Results are announced; a request and its approval are announced by the Approvals panel.
  useEffect(() => {
    const was = before.current;
    if (!model) return;
    before.current = model;
    if (was && update.flash) announce(sentence(changes(was, model, filters, own, Date.now(), known)));
  }, [model]); // eslint-disable-line react-hooks/exhaustive-deps

  const matching = shown ? shown.operations.filter((op) => matches(op, filters, own, now)) : [];
  const rows = matching.slice(0, limit);
  const total = shown?.operations.length ?? 0;
  const rest = matching.length - rows.length;
  // "Show more" goes away with the last page: focus must not go with it.
  const moreHadFocus = typeof document !== 'undefined' && !!more.current && more.current.contains(document.activeElement);
  useLayoutEffect(() => { if (!rest && moreHadFocus) title.current?.focus({ preventScroll: true }); });

  // A reader's action is on screen before the handler returns, as in the original console: the
  // next thing they do, or a script does, finds the list already changed.
  const refilter = (next: Filters) => {
    flushSync(() => { setFilters(next); setLimit(PAGE_SIZE); });
    if (!shown) return;
    const found = shown.operations.filter((op) => matches(op, next, own, Date.now())).length;
    announce(summary(Math.min(found, PAGE_SIZE), found, total) || 'No operations recorded.');
  };

  const live = Object.hasOwn(STREAM_LABELS, stream.state) ? stream.state : 'connecting';
  let note = '';
  if (live === 'offline') note = OFFLINE_NOTES[stream.reason || ''] || 'Live updates are offline. ' + (shown ? 'The timeline shows the last operations it received.' : 'The timeline appears when they return.') + ' The console keeps retrying.';
  else if (live === 'live' && ready && !state) note = 'The live stream has no timeline for this repository yet.';
  const choices = shown ? controls(shown, filters, own) : null;
  const line = rows.length ? summary(rows.length, matching.length, total) : '';

  return (
    <section className="panel timeline-panel" id="timeline-panel" aria-labelledby="timeline-title">
      <div className="section-heading"><h2 id="timeline-title" tabIndex={-1} ref={title}>Timeline</h2><span className="tag" id="timeline-count">{total ? String(total) : ''}</span></div>
      <p id="timeline-note" className="live-note" hidden={!note}>{note}</p>
      <p id="timeline-wait" className="muted" role="status" aria-live="polite" hidden={!!shown || !!note}>Waiting for live updates…</p>
      <div id="timeline-body" hidden={!shown}>
        <form id="timeline-filters" className="timeline-filters" aria-label="Filter the timeline" onSubmit={(event) => event.preventDefault()}>
          <FilterSelect id="timeline-worktree" label="Worktree" choices={choices?.worktrees ?? []} value={filters.worktree} onChange={(value) => refilter({ ...filters, worktree: value })} selectRef={worktree} />
          <FilterSelect id="timeline-state" label="State" choices={choices?.states ?? []} value={filters.state} onChange={(value) => refilter({ ...filters, state: value })} />
          <FilterSelect id="timeline-origin" label="Origin" choices={choices?.origins ?? []} value={filters.origin} onChange={(value) => refilter({ ...filters, origin: value })} />
          <button id="timeline-reset" className="button secondary small" type="button" hidden={!choices?.reset} onClick={() => { worktree.current?.focus(); refilter(defaultFilters(own)); }}>Clear filters</button>
        </form>
        <p id="timeline-summary" className="muted timeline-summary" hidden={!line}>{line}</p>
        <LiveUpdateProvider value={update}>
          <LiveList as="ol" id="timeline-list" className="rows live-list timeline-list" labelledBy="timeline-title" hidden={!rows.length}>
            {rows.map((op) => <OperationRow key={op.id} op={op} own={own} now={now} onJump={(id) => flushSync(() => { overview.showApproval({ id }); })} onCopy={(id) => void copyID(id)} />)}
          </LiveList>
        </LiveUpdateProvider>
        <p id="timeline-empty" className="live-empty" hidden={!!rows.length}>{total ? 'No operations match these filters.' : 'No operations recorded in the last 7 days. Run agentflow commit, agentflow pr or an agent tool, and its steps appear here.'}</p>
        <button id="timeline-more" className="button secondary small" type="button" hidden={!rest} ref={more} onClick={() => flushSync(() => setLimit((n) => n + PAGE_SIZE))}>{'Show ' + Math.min(rest, PAGE_SIZE) + ' more'}</button>
        <p id="timeline-truncated" className="muted panel-hint" hidden={!shown?.truncated}>Older operations are not shown. Run <code>agentflow events</code> to list them.</p>
        <p className="muted panel-hint">Operations run from the command line, from agents and from this console. An operation’s ID is on its line in <code>~/.agentflow/audit.log</code>. When that file reaches 10 MB, Agentflow renames it to <code>audit.log.1</code> and deletes the older <code>audit.log.1</code>, so an old ID may be in <code>audit.log.1</code> or deleted.</p>
      </div>
    </section>
  );
}
