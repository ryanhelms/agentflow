/**
 * The Reports view of the AI sessions page: the standup summaries, end-of-day notes and CI
 * failure triages drafted in this repository. The reader reads and copies a report, copies the
 * command that posts the notes, and sees where a CI triage's work went. The view posts nothing
 * and changes no file (docs/design/ui/ai-report.md).
 */
import { Fragment, useLayoutEffect, useRef } from 'react';
import { Marked, Offer, StateTag, Term, TextBox } from '../../molecules/ai/parts';
import { CopyText, Written, wrote } from '../../molecules/ai/Written';
import { useObserved } from '../../molecules/useObserved';
import { plural, wholeBlock } from '../../text/untrusted';
import { clock } from '../../screens/ai/model';
import type { Candidate, Issue } from '../../screens/ai/draft-model';
import { routes, type Report, type ReportController, type Where } from '../../screens/ai/report';
import { maxText, written } from '../../screens/ai/written';

/** What the view asks of the other views of the page. */
export interface ReportLinks {
  /** Open a session's stream under Sessions. */
  showSession(id: string): void;
  /** Open a draft under Draft with AI. */
  showDraft(key: string): void;
  /** Whether this browser runs on Windows, where no command is offered to paste. */
  windows(): boolean;
}

// A turn's draft carries its session's starter and start time, and the stream does not say who asked for the
// turn. So the row names the turn, as the draft view's does, and no requester.
const startedText = (each: Report, now: number): string => each.turn ? 'Written by turn ' + each.turn + ' of a session'
  : (each.startedBy === 'agent' ? 'Requested by an agent' : each.startedBy === 'person' ? 'Requested by you' : 'Requested') + (each.created ? ' at ' + clock(each.created, now) : '');

function Row({ each, selected, now, onSelect }: { each: Report; selected: boolean; now: number; onSelect(): void }) {
  return (
    <li>
      <button className="ai-row" type="button" data-report={each.key} aria-current={selected ? 'true' : undefined} onClick={onSelect}>
        <span className="ai-row-head"><strong className="ai-row-name" dir="auto">{each.title}</strong><StateTag label={each.view.label} tone={each.view.tone} /></span>
        <span className="ai-row-start">{startedText(each, now)}</span>
        <span className="ai-row-path">{each.name}</span>
        {each.branch ? <code className="ai-row-branch">{each.branch}</code> : null}
      </button>
    </li>
  );
}

function Issues({ issues, className }: { issues: readonly Issue[]; className: string }) {
  return <ul className={'ai-draft-notes ' + className}>{issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul>;
}

/** End-of-day notes are one candidate: the notes, then the command that posts them. */
function Notes({ candidate, windows }: { candidate: Candidate; windows: boolean }) {
  return (
    <>
      <div className="ai-said ai-report-said">
        <p className="ai-said-label">{written}</p>
        {candidate.fields.map((field, index) => (
          <Fragment key={index}>
            <div className="ai-report-head">
              <span className="ai-report-name">{field.label}</span>
              {field.value && wholeBlock(field.value, maxText) ? <CopyText name="Copy text" value={field.value.replace(/\r\n?/g, '\n')} what={field.label} /> : null}
            </div>
            {field.value ? <TextBox value={field.value} what={field.label + ', written by the model'} className="ai-report-text ai-report-note" max={maxText} />
              : <p className="muted">Agentflow took this text out.</p>}
          </Fragment>
        ))}
        {candidate.fields.length ? null : <p className="muted">The model wrote no note.</p>}
      </div>
      {candidate.issues.length ? (
        <><p className="ai-ask-label">Agentflow does not offer these notes</p><Issues issues={candidate.issues} className="ai-draft-issues" /></>
      ) : candidate.command && candidate.operation === 'eod.post' && !windows ? (
        <>
          <p className="ai-ask-label">To post the notes, copy this command and run it in bash, zsh or fish</p>
          <div className="ai-command ai-draft-command ai-report-command">
            <pre tabIndex={0} role="group" aria-label="Command that posts the notes"><code><Marked text={candidate.command} /></code></pre>
            <CopyText name="Copy command" value={candidate.command} what="Command that posts the notes" />
          </div>
          <p className="muted ai-hint">This command posts each note to its task. It runs under your autonomy settings, and may act without asking you first. Nothing is posted until you run it. This page runs nothing.</p>
        </>
      ) : <p className="ai-ask-fixed">This page offers no command for these notes here. The draft under Draft with AI says why, and what to do instead.</p>}
    </>
  );
}

/** What is said before the model's words: that the report is being written, and the draft's warnings. */
function Notice({ each }: { each: Report }) {
  return (
    <>
      {each.view.live ? <p className="ai-delegate-step">The report shows here when the harness has written it. To cancel it, use the draft under Draft with AI.</p> : null}
      {each.warnings.length ? <Issues issues={each.warnings} className="ai-draft-warnings" /> : null}
    </>
  );
}

/** What the model wrote, and what Agentflow did not use of it. */
function Wrote({ each, windows }: { each: Report; windows: boolean }) {
  const result = each.result, notes = each.feature === 'eod' ? result?.candidates ?? [] : [];
  return (
    <>
      <Written result={result?.written} what={each.title} />
      {notes.map((candidate, index) => <Notes key={index} candidate={candidate} windows={windows} />)}
      {!wrote(result?.written) && !notes.length && (each.state === 'ready' || each.state === 'invalid')
        ? <p className="muted">{each.feature === 'eod' ? 'The draft has no notes.' : 'The draft has no report.'}</p> : null}
      {result?.issues.length ? <><h4 className="ai-report-part-title">What Agentflow did not use</h4><Issues issues={result.issues} className="ai-draft-issues" /></> : null}
    </>
  );
}

/** Where the work went: the route, the session and what it may do without asking. */
function WhereWent({ each, at, onShow }: { each: Report; at: Where; onShow(): void }) {
  const r = each.route, [name, means] = routes[r.target];
  // A session a person started keeps their allow rules for routed work, as the draft view says.
  const own = r.target === 'session' && each.startedBy === 'person', raised = r.ceiling === 'confirm' ? at.raisedAt : 0;
  return (
    <>
      <dl className="ai-facts">
        <Term label="It ran as">{name}</Term>
        <Term label="What that means">{means}</Term>
        {each.turn ? <Term label="Turn">{'Turn ' + each.turn + ' of the session'}</Term> : null}
        {at.id ? <Term label="Session"><code>{at.id}</code></Term> : null}
      </dl>
      {!own ? null : r.ceiling !== 'confirm' ? <p className="ai-warn">This session uses your allow rules. The data in this request was written by others and can make it write without asking.</p>
        : raised && each.turn < raised ? <p className="ai-warn">This turn ran under your allow rules, before the session began to ask first. Its data was written by others and could make it write without asking.</p>
          : !raised ? <p className="ai-warn">This turn may have run under your allow rules. Its data was written by others and could make it write without asking.</p> : null}
      {at.listed ? <button className="button secondary small ai-report-open" type="button" onClick={onShow}>Show the session</button> : null}
    </>
  );
}

/** For a CI triage: what the session that received the work changed. */
function Files({ each, at }: { each: Report; at: Where }) {
  if (each.feature !== 'ci') return null;
  const files = at.files, total = files ? files.paths.length + files.more : 0;
  return (
    <>
      <h5 className="ai-report-files-title">Files the session changed</h5>
      {!at.id ? <p className="muted">None: a draft session cannot change files.</p> : files ? (
        <>
          <p className="ai-delegate-step">{total ? plural(total, 'file') + (files.ended ? ' changed in the worktree when the session ended.' : ' changed in the worktree so far.') + " The list is the whole session's, not only this turn's. Agentflow did not check the changes."
            : files.ended ? 'The session changed no file in its worktree.' : 'The session has changed no file in its worktree so far.'}</p>
          {total ? (
            // The list of files is the one part a running session keeps changing. When the reader is in it, they stay in it.
            <ul className="ai-paths ai-compare-files ai-report-files" tabIndex={0} aria-label="Files the session changed">
              {files.paths.map((path, index) => <li key={index}><code><Marked text={path} /></code></li>)}
            </ul>
          ) : null}
          {files.more ? <p className="muted">{'and ' + plural(files.more, 'more file') + ' that this page does not list.'}</p> : null}
        </>
      ) : (
        <Offer lead={(at.kept === undefined ? 'This page does not list that session.' : at.kept ? plural(at.kept, 'file') + ' changed in the worktree when the session ended.' : 'The session ended without a changed file on record.') + ' To see what it did, in a terminal in this repository:'}
          line={'agentflow ai status ' + at.id} what="Command that shows the session" />
      )}
    </>
  );
}

function Facts({ each, now }: { each: Report; now: number }) {
  return (
    <>
      <Term label={each.turn ? 'Session started by' : 'Requested by'}>{each.startedBy === 'agent' ? 'An agent' : each.startedBy === 'person' ? 'You' : 'Not reported'}</Term>
      <Term label="Harness">{each.name + (each.harness && each.harness !== each.name ? ' (' + each.harness + ')' : '')}</Term>
      {each.branch ? <Term label="Branch"><code>{each.branch}</code></Term> : null}
      {each.created && !each.turn ? <Term label="Started">{clock(each.created, now)}</Term> : null}
      {each.ended && !each.turn ? <Term label="Ended">{clock(each.ended, now)}</Term> : null}
    </>
  );
}

const focus = (id: string): void => document.getElementById(id)?.focus({ preventScroll: true });

export function ReportView({ controller: c, links }: { controller: ReportController; links: ReportLinks }) {
  useObserved(c);
  const area = useRef<HTMLElement>(null);
  // Keyboard focus never stays on a control that went away: a row hands it to the view's title, a part of the selected report to its title.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const held = useRef<Element | null>(null), inItem = useRef(false);
  held.current = area.current && active && area.current.contains(active) ? active : null;
  inItem.current = Boolean(held.current?.closest('#ai-report-item'));
  useLayoutEffect(() => {
    const was = held.current;
    if (was instanceof HTMLElement && !was.isConnected) focus(inItem.current ? 'ai-report-item-title' : 'ai-report-title');
  });

  // Before the first state the view is on the page, hidden, with every part in place.
  const state = c.state, items = state?.items ?? [], offers = state?.offers ?? true;
  const any = items.length > 0, running = c.running, now = Date.now(), each = c.item(), at = each ? c.where(each) : null;
  return (
    <section id="ai-report" className="panel ai-report" aria-labelledby="ai-report-title" hidden={!state} ref={area}>
      <div className="section-heading"><h2 id="ai-report-title" tabIndex={-1}>Reports</h2></div>
      <p className="ai-report-lead">The standup summaries, end-of-day notes and CI failure triages drafted in this repository. Here you read and copy a report, copy the command that posts the notes, and see where a CI triage's work went. This page posts nothing and changes no file: a report is requested and cancelled under <button id="ai-report-request" className="ai-delegate-jump-link" type="button"
        onClick={() => { focus('ai-draft-title'); document.getElementById('ai-draft')?.scrollIntoView({ block: 'start' }); }}>Draft with AI</button>.</p>
      {/* A daemon that sends no drafts cannot say that nothing was drafted: the view says what to do, as History and Usage do. */}
      <p id="ai-report-none" className="live-note" hidden={offers}>{offers ? '' : "This console's daemon does not show reports. Update Agentflow, then stop the console and open it again with agentflow ui."}</p>
      <p id="ai-report-empty" className="muted" hidden={any || !offers || !state}>No standup summary, end-of-day notes or CI failure triage has been drafted in this repository yet, or none is kept any longer.</p>
      <p id="ai-report-summary" className="muted ai-summary" hidden={!any}>{any ? plural(items.length, 'report') + (running ? ' · ' + running + ' being written' : '') + '.' : ''}</p>
      <div id="ai-report-results" className="ai-layout ai-report-results" hidden={!any}>
        <section className="ai-sessions" aria-labelledby="ai-report-list-title">
          <h3 id="ai-report-list-title">Reports of this repository</h3>
          <ul id="ai-report-list" className="ai-session-list" aria-labelledby="ai-report-list-title">
            {items.map((entry) => <Row key={entry.key} each={entry} selected={entry.key === c.selected} now={now} onSelect={() => c.select(entry.key, true)} />)}
          </ul>
        </section>
        <article id="ai-report-item" className="ai-report-item" aria-labelledby="ai-report-item-title" hidden={!each}>
          <header className="ai-session-head">
            <h3 id="ai-report-item-title" tabIndex={-1}><span id="ai-report-item-name" dir="auto">{each?.title ?? ''}</span></h3>
            <StateTag id="ai-report-item-state" label={each?.view.label ?? ''} tone={each?.view.tone ?? 'neutral'} />
          </header>
          <p id="ai-report-item-detail" className="ai-session-detail">{each?.view.detail ?? ''}</p>
          {/* Each part is the selected report's: another report draws it anew, an update to the same report changes only what differs. */}
          <div id="ai-report-item-body" className="ai-report-item-body">
            <div className="ai-report-notice">{each ? <Notice key={each.key} each={each} /> : null}</div>
            <div className="ai-report-wrote">{each ? <Wrote key={each.key} each={each} windows={links.windows()} /> : null}</div>
            <section className="ai-part ai-report-route">
              <h4 className="ai-report-part-title">Where the work went</h4>
              <div className="ai-report-where">{each && at ? <WhereWent key={each.key} each={each} at={at} onShow={() => links.showSession(at.id)} /> : null}</div>
              <div className="ai-report-files-part">{each && at ? <Files key={each.key} each={each} at={at} /> : null}</div>
            </section>
            <dl className="ai-facts ai-report-facts">{each ? <Facts key={each.key} each={each} now={now} /> : null}</dl>
            {/* The last line is the same for every report: it opens the selected one in the draft view. */}
            <p className="ai-delegate-step ai-report-more">What this draft sent, its warnings and, when the answer was not usable, the model's answer are under Draft with AI. <button className="ai-delegate-jump-link ai-report-draft" type="button"
              onClick={() => links.showDraft(c.selected)}>Show the draft</button></p>
          </div>
        </article>
      </div>
    </section>
  );
}
