/**
 * The compare view of the AI sessions page: the runs of one prompt on two to four harnesses,
 * their diffs and test results side by side. The view starts no compare, runs no test and
 * removes nothing: it shows the terminal commands that do, to copy. Each holds only words of
 * Agentflow's own and an ID of a fixed form, so nothing in it needs quoting.
 *
 * Everything a run shows is untrusted: the harness's name, the paths, the diff and the test
 * output. It is always text, never markup, and no address in it is a link
 * (docs/design/ui/ai-compare.md).
 */
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Canceller } from '../../molecules/ai/Canceller';
import { Command, Marked, Offer, StateTag, Term, TextBox } from '../../molecules/ai/parts';
import { useObserved } from '../../molecules/useObserved';
import { block, number, plural } from '../../text/untrusted';
import { title, type CompareController } from '../../screens/ai/compare';
import { maxDiff, maxOutput, maxStat, size, testCodes, unaskedRuns, unaskedText, type Compare, type Run } from '../../screens/ai/compare-model';
import { discardEffect } from '../../screens/ai/delegate-model';
import { clock } from '../../screens/ai/model';

/** What the view asks of the page. */
export interface CompareLinks {
  /** The address of a group of the Settings page. */
  settingsRoute(group: string): string;
}

const startedText = (entry: Compare, now: number): string =>
  (entry.startedBy === 'agent' ? 'Started by an agent' : entry.startedBy === 'person' ? 'Started by you' : 'Started') + (entry.created ? ' at ' + clock(entry.created, now) : '');

function Row({ entry, selected, now, onSelect }: { entry: Compare; selected: boolean; now: number; onSelect(): void }) {
  return (
    <li>
      <button className="ai-row" type="button" data-compare={entry.id} aria-current={selected ? 'true' : undefined} onClick={onSelect}>
        <span className="ai-row-head"><strong className="ai-row-name">{title(entry)}</strong><StateTag label={entry.view.label} tone={entry.view.tone} /></span>
        {entry.waiting ? <span className="ai-row-asks">{plural(entry.waiting, 'run waits', 'runs wait') + ' for your answer'}</span> : null}
        {entry.acted ? <span className="ai-row-asks ai-row-unasked">{plural(entry.acted, 'run') + ' acted without asking'}</span> : null}
        {/* An invalid record gives no start and no runs to name. */}
        {entry.state !== 'invalid' ? <><span className="ai-row-start">{startedText(entry, now)}</span><span className="ai-row-path">{entry.runs.map((run) => run.name).join(', ')}</span></> : null}
        <code className="ai-row-branch ai-compare-row-id">{entry.id}</code>
        {entry.branch ? <code className="ai-row-branch">{entry.branch}</code> : null}
      </button>
    </li>
  );
}

const TEST_EFFECT = 'It shows the test command from your own settings and asks y/N. Then it runs that command in each worktree, without a shell. The command runs code a model wrote, with your rights and without a sandbox. This page runs nothing.';

function Tests({ entry, settings }: { entry: Compare; settings: string }) {
  const command = <Offer line={'agentflow ai compare test ' + entry.id} what="Command that runs the tests" effect={TEST_EFFECT} />;
  const step = (words: ReactNode) => <p className="ai-delegate-step">{words}</p>;
  let body: ReactNode;
  if (entry.state === 'testing' || entry.tests === 'testing') body = step('The tests are running in the terminal that started them, one worktree after the other. To stop them, press Ctrl-C there. Each result appears beside its run\'s diff.');
  else if (entry.state === 'done' || entry.tests === 'done') {
    const passed = entry.runs.filter((run) => run.test === 'passed').length, failed = entry.runs.filter((run) => run.test && run.test !== 'passed').length;
    body = step('The tests ran: ' + passed + ' passed, ' + failed + " did not. Each result is beside its run's diff.");
  } else if (entry.state === 'ended' && entry.tests === 'not_run: no_test_command') {
    body = <>{step(<>Tests have not run: no test command is set. Agentflow takes it only from your own settings, never from the repository. Set “Test command for compares” (<code>ai.compare.test_command</code>): <a href={settings}>Open the AI settings</a>. Then run this in a terminal in this repository:</>)}{command}</>;
  } else if (entry.state === 'ended') body = <>{step('Tests have not run. Only you can run them, in a terminal in this repository:')}{command}</>;
  else if (entry.view.live) body = step('Tests run only after every run has ended, and only when you start them in a terminal.');
  else body = step('Tests have not run.');
  return <><h4 id="ai-compare-tests-title">Tests</h4>{body}</>;
}

const testLabel = (entry: Compare, run: Run): string => run.test ? testCodes[run.test][0] : entry.state === 'testing' ? 'Not yet' : 'Not run';

function Glance({ entry }: { entry: Compare }) {
  return (
    <>
      <table className="ai-compare-table">
        <caption>The runs at a glance</caption>
        {/* "Asked first" says which run's harness acted with its own tools without asking Agentflow. */}
        <thead><tr>{['Harness', 'Run', 'Asked first', 'Changed files', 'Lines in the diff', 'Tests'].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>
          {entry.runs.map((run) => (
            <tr key={run.harness}>
              <th scope="row">{run.name}</th>
              <td>{run.view.label}</td>
              <td className={run.unasked ? 'ai-compare-unasked' : undefined}>{run.unasked ? 'No: ' + plural(run.unasked, 'tool call') + ' without asking' : run.state === 'failed' ? 'Did not start' : run.view.live ? 'Yes, so far' : 'Yes'}</td>
              <td>{run.view.live ? 'Not yet' : run.unlisted ? 'Not listed' : number(run.files.length + run.moreFiles)}</td>
              <td>{run.view.live ? 'Not yet' : run.rows.length ? '+' + number(run.added) + ' −' + number(run.removed) + (run.cut || run.clipped ? ', in the part shown' : '') : 'No diff'}</td>
              <td>{testLabel(entry, run)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {entry.moreRuns ? <p className="ai-ask-fixed">{'This compare has ' + plural(entry.moreRuns, 'more run') + ' than this page shows.'}</p> : null}
    </>
  );
}

const Label = ({ name, extra = '' }: { name: string; extra?: string }) => <p className="ai-ask-label">{name}{extra ? <>{' '}<span className="ai-count">{extra}</span></> : null}</p>;

function RunHead({ run }: { run: Run }) {
  const one = run.unasked === 1, stopped = run.code === 'unasked';
  return (
    <>
      <header className="ai-compare-run-head">
        {/* A harness name is data: isolated with its own direction, on an inline element, so the heading stays at the start of its line whatever the name's direction is. */}
        <h5 className="ai-compare-run-name"><bdi dir="auto">{run.name}</bdi></h5>
        {/* The run's tags stay together at the end of the line, however wide the card is. */}
        <span className="ai-compare-run-tags"><StateTag label={run.view.label} tone={run.view.tone} />{run.unasked ? <StateTag label="Ran without asking" tone="warn" className="ai-unasked" /> : null}</span>
      </header>
      {run.harness !== run.name ? <p className="ai-compare-run-id">{'Harness ID ' + run.harness}</p> : null}
      <p className="ai-session-detail">{run.view.detail}</p>
      {/* Said before the diff and the tests: Agentflow's checks never saw what the harness did. */}
      {run.unasked ? (
        <>
          <p className="ai-warn">{'The harness ' + (run.view.live ? 'has made ' : 'made ') + plural(run.unasked, 'tool call') + " with its own tools, and Agentflow's checks would not have allowed " + (one ? 'it' : 'them') + ' without asking. '
            + 'Agentflow could not stop ' + (one ? 'the action itself' : 'the actions themselves') + (stopped ? ', and stopped the session afterwards. ' : '. ')
            + "This run's diff shows only files in this worktree; what the harness did may be elsewhere. " + (run.session ? 'See what it did with the command below' : 'Find out what it did') + ' before you rely on this run or run its tests.'}</p>
          {run.session ? <Offer lead="To see what it did, in a terminal in this repository:" line={'agentflow ai status ' + run.session} what={'Command that shows the session of ' + run.name} /> : null}
        </>
      ) : null}
    </>
  );
}

function RunMeta({ run }: { run: Run }) {
  return (
    <>
      {run.waits ? (
        <>
          <p className="ai-ask-warn">{(run.waits > 1 ? plural(run.waits, 'request') + ' of this run wait. This page cannot show or answer them.' : "This page cannot show or answer this run's request.") + ' In a terminal in this repository, this lists every waiting request with the commands that answer it:'}</p>
          <Offer line="agentflow ai status" what="Command that lists the waiting requests" />
        </>
      ) : run.view.live && run.session ? <Offer lead="To follow this run in a terminal in this repository:" line={'agentflow ai status ' + run.session + ' --follow'} what={'Command that follows the run of ' + run.name} /> : null}
      <dl className="ai-facts ai-compare-run-facts">
        <Term label="Worktree"><code><Marked text={run.worktree || 'not reported'} /></code></Term>
        {run.branch ? <Term label="Branch"><code>{run.branch}</code></Term> : null}
        {run.session ? <Term label="Session"><code>{run.session}</code></Term> : null}
      </dl>
    </>
  );
}

function RunFiles({ run }: { run: Run }) {
  const total = run.files.length + run.moreFiles, muted = (words: string) => <p className="muted">{words}</p>;
  return (
    <>
      <Label name="Changed files" extra={run.view.live || run.unlisted ? '' : String(total)} />
      {run.view.live ? muted('Listed when the run ends.')
        : run.unlisted === 'git' ? muted("Not listed: Agentflow ran no git command to read this run's changes.")
          : run.unlisted === 'start' ? muted('Not listed: this run did not start.')
            : run.unlisted === 'unread' ? muted("Not listed: Agentflow did not read this run's changes.")
              : !total ? muted('Agentflow found no file that differs from the base commit.') : (
                <>
                  <ul className="ai-paths ai-compare-files" tabIndex={0} aria-label={'Files ' + run.name + ' changed'}>
                    {run.files.map((path, index) => <li key={index}><code><Marked text={path} /></code></li>)}
                  </ul>
                  {run.moreFiles ? muted('and ' + plural(run.moreFiles, 'more file') + ' that this page does not list.') : null}
                </>
              )}
    </>
  );
}

function RunDiff({ run }: { run: Run }) {
  const none = run.unlisted === 'start' ? 'Nothing to show: this run did not start.' : run.unlisted === 'unread' ? "Nothing to show: Agentflow did not read this run's changes."
    : run.view.label === 'No diff kept' ? 'Agentflow kept no diff for this run.' : run.files.length ? 'Agentflow sent no diff for this run.' : 'Nothing to show: Agentflow found no changed file.';
  return (
    <>
      <Label name="Diff against the base commit" extra={!run.rows.length ? '' : run.clipped ? size(run.shownBytes) + ' of ' + size(run.diffBytes) + ' shown' : size(run.diffBytes) + ' shown'} />
      {run.view.live ? <p className="muted">Read when the run ends.</p> : (
        <>
          {run.stat ? <TextBox value={run.stat} what={'Summary of the changes by ' + run.name} className="ai-compare-stat" max={maxStat} /> : null}
          {!run.rows.length ? <p className="muted">{none}</p> : (
            <>
              {/* What is cut is said before the diff, so it is read first. */}
              {run.cut ? <p className="ai-ask-warn ai-compare-cut">This diff is cut to fit: it is longer than Agentflow shows. The rest is in the worktree.</p> : null}
              {run.clipped ? <p className="ai-ask-warn ai-compare-cut">{'This page shows the first ' + (run.rows.left ? number(run.rows.length) + ' lines' : number(maxDiff) + ' characters') + ' of what it received. The rest is in the worktree.'}</p> : null}
              <pre className="ai-text ai-diff ai-compare-diff" tabIndex={0} role="group" aria-label={'Diff of ' + run.name}>
                {run.rows.map((row, index) => <span key={index} className="ai-diff-row" data-op={row.op}><Marked text={block(row.text, maxDiff) || ' '} /></span>)}
              </pre>
            </>
          )}
        </>
      )}
    </>
  );
}

function RunTest({ entry, run }: { entry: Compare; run: Run }) {
  if (!run.test) return <><Label name="Tests" /><p className="muted">{entry.state === 'testing' ? 'Not run yet in this worktree.' : 'Not run.'}</p></>;
  const [name, tone] = testCodes[run.test];
  return (
    <>
      <Label name="Tests" />
      <StateTag label={name} tone={tone} className="ai-compare-test" />
      {run.test === 'refused' ? <p className="ai-session-detail">Agentflow refused to run the test command in this worktree.</p> : null}
      {run.test === 'timeout' ? <p className="ai-session-detail">The test command ran longer than your time limit, so Agentflow stopped it.</p> : null}
      {run.output ? (
        <>
          <p className="muted ai-hint">{'The end of the output. Agentflow keeps only the end of a long output' + (run.outputClipped ? ', and this page shows the last ' + number(maxOutput) + ' characters of it' : '') + '.'}</p>
          <TextBox value={run.output} what={'Test output of ' + run.name} className="ai-compare-output" max={maxOutput + 2} />
        </>
      ) : <p className="muted">The test command printed nothing that was kept.</p>}
    </>
  );
}

/** One run's card. Its parts stay in place across updates, so reading, focus and scrolling in one survive a change to another. */
function RunCard({ entry, run }: { entry: Compare; run: Run }) {
  return (
    <li className="ai-compare-run" data-tone={run.unasked && run.view.tone !== 'bad' ? 'warn' : run.view.tone}>
      <div className="ai-compare-run-head"><RunHead run={run} /></div>
      <div className="ai-compare-run-meta"><RunMeta run={run} /></div>
      <div className="ai-compare-run-files"><RunFiles run={run} /></div>
      <div className="ai-compare-run-diff"><RunDiff run={run} /></div>
      <div className="ai-compare-run-test"><RunTest entry={entry} run={run} /></div>
    </li>
  );
}

function Facts({ entry, now }: { entry: Compare; now: number }) {
  // An invalid record has no runs, no tests and no start to show: its tag, its sentence and its ID are all there is.
  if (entry.state === 'invalid') return <Term label="Compare"><code>{entry.id}</code></Term>;
  return (
    <>
      <Term label="Compare"><code>{entry.id}</code></Term>
      <Term label="Started by">{entry.startedBy === 'agent' ? 'An agent. Agentflow asks you before anything its runs do through it, except reading inside their worktree. A harness can also act with its own tools, which Agentflow cannot stop.' : entry.startedBy === 'person' ? 'You' : 'Not reported'}</Term>
      {entry.base ? <Term label="Base commit"><code>{entry.base}</code> Every run started from it. Changes that were not committed then are not in the runs.</Term> : null}
      {entry.branch ? <Term label="Branch"><code>{entry.branch}</code></Term> : null}
      {entry.created ? <Term label="Started">{clock(entry.created, now)}</Term> : null}
      {entry.ended ? <Term label="Ended">{clock(entry.ended, now)}</Term> : null}
    </>
  );
}

const focus = (id: string): void => document.getElementById(id)?.focus({ preventScroll: true });
const CANCEL = {
  id: 'ai-compare-cancel', open: 'Cancel compare', keep: 'Keep it running', yes: 'Cancel the compare',
  question: 'Cancel this compare? Every run that still runs stops, and requests that wait are rejected. Files the runs already changed stay as they are, and so do the worktrees and their branches.',
};

export function CompareView({ controller: c, links }: { controller: CompareController; links: CompareLinks }) {
  useObserved(c);
  const area = useRef<HTMLElement>(null);
  // Keyboard focus never stays on a control that went away: a row hands it to the view's title, a part of the selected compare to its title.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const held = useRef<Element | null>(null), inItem = useRef(false);
  held.current = area.current && active && area.current.contains(active) ? active : null;
  inItem.current = Boolean(held.current?.closest('#ai-compare-item'));
  useLayoutEffect(() => {
    const was = held.current;
    if (was instanceof HTMLElement && !was.isConnected) focus(inItem.current ? 'ai-compare-item-title' : 'ai-compare-title');
  });

  // Before the first state the view is on the page, hidden, with every part in place.
  const state = c.state, items = state?.items ?? [], offers = state?.offers ?? true;
  const any = items.length > 0, running = c.running, waiting = c.waiting, now = Date.now(), entry = c.item();
  const requests = entry?.runs.reduce((sum, run) => sum + run.waits, 0) ?? 0;
  const acted = entry ? unaskedRuns(entry) : [], one = acted.length === 1;
  // What the line asks for fits the state: tests cannot be held back once they run or ran.
  const before = entry?.state === 'ended' ? 'the diffs or run tests' : entry?.state === 'testing' || entry?.state === 'done' ? 'the diffs or the test results' : 'these runs';
  const over = Boolean(entry && ['ended', 'done', 'failed', 'cancelled'].includes(entry.state));
  // A failed compare may not have created every worktree: the page does not say that each one exists.
  const part = entry?.state === 'failed', invalid = entry?.state === 'invalid';
  return (
    <section id="ai-compare" className="panel ai-compare" aria-labelledby="ai-compare-title" hidden={!state} ref={area}>
      <div className="section-heading"><h2 id="ai-compare-title" tabIndex={-1}>Compares</h2></div>
      <p className="ai-compare-lead">A compare runs one prompt on two to four harnesses, each in its own new worktree of this repository. Here you follow the runs, cancel them and read their diffs and test results side by side. This page starts no compare, runs no test, merges nothing and removes nothing.</p>
      <p id="ai-compare-none" className="live-note" hidden={offers}>{offers ? '' : "This console's daemon does not show compares. Update Agentflow, then stop the console and open it again with agentflow ui."}</p>
      <p id="ai-compare-summary" className="muted ai-summary" hidden={!any}>{any ? plural(items.length, 'compare') + (running ? ' · ' + running + ' running' : '') + (waiting ? ' · ' + plural(waiting, 'run waits', 'runs wait') + ' for your answer' : '') + '.' + (state?.full ? ' Only the 20 newest are shown.' : '') : ''}</p>
      <div id="ai-compare-results" className="ai-compare-results" hidden={!any}>
        <section className="ai-compare-list" aria-labelledby="ai-compare-list-title">
          <h3 id="ai-compare-list-title">Compares of this repository</h3>
          <ul id="ai-compare-list" className="ai-session-list" aria-labelledby="ai-compare-list-title">
            {items.map((each) => <Row key={each.id} entry={each} selected={each.id === c.selected} now={now} onSelect={() => c.select(each.id, true)} />)}
          </ul>
        </section>
        <article id="ai-compare-item" className="ai-compare-item" aria-labelledby="ai-compare-item-title" hidden={!entry}>
          <header className="ai-session-head">
            {/* The compare's ID beside its title and in its row: two compares of the same harnesses are told apart by it, and it is the ID the terminal commands take. */}
            <h3 id="ai-compare-item-title" tabIndex={-1}><span id="ai-compare-item-name" dir="auto">{entry ? title(entry) : ''}</span>{' '}<code className="ai-compare-id">{entry?.id ?? ''}</code></h3>
            <StateTag id="ai-compare-item-state" label={entry?.view.label ?? ''} tone={entry?.view.tone ?? 'neutral'} />
          </header>
          <p id="ai-compare-item-detail" className="ai-session-detail">{entry?.view.detail ?? ''}</p>
          <div id="ai-compare-item-body" className="ai-compare-item-body">
            <p className="ai-ask-offline" hidden={!(entry?.view.live && c.offline)}>Live updates are offline, so this compare may have moved on.</p>
            <Canceller flow={c.cancel} names={CANCEL} onLeave={() => focus('ai-compare-item-title')} />
            {/* Runs that wait are said at the top of the compare, not only on their cards. */}
            <p className="ai-ask-warn ai-compare-waits" hidden={!entry?.waiting}>{entry?.waiting ? plural(entry.waiting, 'run waits', 'runs wait') + ' for your answer' + (requests > entry.waiting ? ' (' + requests + ' requests)' : '') + '. ' + (entry.waiting === 1 ? 'Its card' : "Each one's card") + ' below has the command that lists the request.' : ''}</p>
            {/* Runs whose harness acted without asking are said at the top too: the tests are offered above the cards. */}
            <p className="ai-ask-warn ai-compare-unasked" hidden={!acted.length}>{acted.length ? unaskedText(acted) + ' ' + (one ? 'Its card' : "Each one's card") + ' below says more. See what ' + (one ? 'it' : 'they') + ' did before you rely on ' + before + '.' : ''}</p>
            <section className="ai-compare-tests" aria-labelledby="ai-compare-tests-title" hidden={invalid}>{entry ? <Tests key={entry.id} entry={entry} settings={links.settingsRoute('ai')} /> : null}</section>
            {/* The table scrolls sideways at narrow widths, so its box takes focus for the keyboard. */}
            <div className="ai-compare-glance" tabIndex={0} role="group" aria-label="The runs at a glance" hidden={invalid}>{entry ? <Glance key={entry.id} entry={entry} /> : null}</div>
            <section className="ai-part ai-compare-side" aria-labelledby="ai-compare-runs-title" hidden={!entry?.runs.length}>
              <h4 id="ai-compare-runs-title">The runs, side by side</h4>
              <p className="muted ai-hint">A harness's name, the paths, a diff and test output are text from the harness, the model and the repository, shown as plain text. Agentflow did not check them, and no address in them is a link.</p>
              <ul className="ai-compare-runs" aria-labelledby="ai-compare-runs-title" data-count={String(Math.min(entry?.runs.length ?? 0, 4))}>
                {entry?.runs.map((run) => <RunCard key={entry.id + ' ' + run.harness} entry={entry} run={run} />)}
              </ul>
            </section>
            <dl className="ai-facts">{entry ? <Facts key={entry.id} entry={entry} now={now} /> : null}</dl>
            <section className="ai-part" aria-labelledby="ai-compare-keep-title" hidden={!over}>
              <h4 id="ai-compare-keep-title">{part ? 'What was created is kept' : 'The worktrees are kept'}</h4>
              <div>
                {entry && over ? (
                  <>
                    <p className="ai-delegate-step">{part ? 'Agentflow removes nothing by itself and merges nothing. Each worktree and branch that was created before the failure stays until you discard the compare.'
                      : "Agentflow removes nothing by itself and merges nothing. Each run's worktree and branch stay until you discard the compare."}</p>
                    <Offer key={entry.id} lead={part ? 'To remove what was created and this record, in a terminal in this repository:' : 'To remove the worktrees, their branches and this record, in a terminal in this repository:'}
                      line={'agentflow ai discard ' + entry.id} what="Command that discards the compare" effect={discardEffect(' in each worktree')} />
                  </>
                ) : null}
              </div>
            </section>
          </div>
        </article>
      </div>
      <section className="ai-compare-start" aria-labelledby="ai-compare-start-title">
        <h3 id="ai-compare-start-title">Start a compare in a terminal</h3>
        <p id="ai-compare-empty" hidden={any || !offers || !state}>No compare has run in this repository yet.</p>
        <p>Put the IDs of two to four ready harnesses in place of HARNESS, one <code>--harness</code> each, and your task in place of PROMPT. Agentflow shows the worktrees it would create and the sessions it would start, and asks you before it does. Every run starts from the last commit: changes you have not committed are not carried over.</p>
        <Command line={'agentflow ai compare --harness HARNESS --harness HARNESS "PROMPT"'} what="Command" />
        <p className="muted ai-hint">The <a href="#harnesses">Harnesses page</a> lists the harnesses that are ready. This page starts no compare.</p>
      </section>
    </section>
  );
}
