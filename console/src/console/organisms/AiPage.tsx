import { useEffect, useRef } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { OFFLINE_NOTES } from '../live/overview';
import { createAI } from '../live/ai-panel';
import { scope as aiReaders } from '../live/ai-scope';
import { EXAMPLES, type ConsoleApi } from '../part';

/** AI sessions follow the repository projection; all actions use the host. */
/** In the demo the page is drawn only while it is open, so its forms are not part of every example page. */
export function AiPage() {
  const con = usePart<ConsoleApi>('console');
  const open = useStore(con.store, (c) => c.view === 'ai');
  return EXAMPLES && !open ? null : <LiveAiPage />;
}

function LiveAiPage() {
  const host = usePart<HostApi>('daemon');
  const hs = useStore(host.store);
  const con = usePart<ConsoleApi>('console');
  const cs = useStore(con.store);
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof createAI> | null>(null);
  const seen = useRef<unknown>(null);
  useEffect(() => {
    const page = createAI({ root: root.current, request: host.request, announce, visible: () => location.hash === '#ai',
      settingsRoute: (group: string) => '../#settings?group=' + encodeURIComponent(group) });
    controller.current = page;
    // The local browser fixture installs this script; expose the classic readers only to that fixture.
    if (document.querySelector('script[src="/fixture/checks.js"]')) {
      Object.assign(window, { aiPage: page, ...aiReaders });
    }
    return () => { page.stop(); controller.current = null; };
  }, [host]);
  useEffect(() => {
    controller.current?.show(hs.live.ai, !!seen.current && !!hs.live.ai);
    controller.current?.drafts.show(hs.live.ai, !!seen.current && !!hs.live.ai);
    controller.current?.reports.show(hs.live.ai);
    controller.current?.delegations.show(hs.live.ai, !!seen.current && !!hs.live.ai);
    controller.current?.compares.show(hs.live.ai, !!seen.current && !!hs.live.ai);
    controller.current?.history.show(hs.live.ai);
    controller.current?.usage.show(hs.live.ai);
    seen.current = hs.live.ai;
  }, [hs.live.ai]);
  // Told only when one of the four facts changes: a redraw for the same facts
  // would read the Send button's place again and make it wait again.
  const streamState = hs.stream.state, offline = OFFLINE_NOTES[hs.stream.reason || ''] || '', present = !!hs.live.ai;
  useEffect(() => {
    const state = { state: streamState, offline, ready: hs.ready, present };
    controller.current?.status(state);
    controller.current?.drafts.status(state);
    controller.current?.delegations.status(state);
    controller.current?.compares.status(state);
  }, [streamState, offline, hs.ready, present]);
  useEffect(() => {
    controller.current?.tick();
    controller.current?.drafts.tick();
    controller.current?.delegations.tick();
  }, [cs.view]);
  return <div id="page-ai" className="ai-page" ref={root}>
    <span id="ai-nav-count" hidden /><span id="ai-nav-label" className="sr-only" />
          <div className="page-heading"><h1 id="ai-title" tabIndex={-1}>AI sessions</h1><p>A session runs a coding agent for one prompt in a task worktree of this repository. This page shows each session as it runs. Here you answer what an agent asks and cancel a session. You start a session in a terminal, not on this page, except a draft.</p></div>
          <div className="ai-note-slot">
            <p id="ai-note" className="live-note" hidden></p>
            <p id="ai-wait" className="muted">Waiting for live updates…</p>
          </div>
          <p className="ai-delegate-jumps"><span className="ai-delegate-jumps-label">Further down this page:</span> <button id="ai-delegate-jump" className="ai-delegate-jump-link" type="button" hidden>Delegated sessions</button> <button id="ai-compare-jump" className="ai-delegate-jump-link" type="button" hidden>Compares</button> <button id="ai-report-jump" className="ai-delegate-jump-link" type="button" hidden>Reports</button> <button id="ai-history-jump" className="ai-delegate-jump-link" type="button" hidden>History</button> <button id="ai-history-usage-jump" className="ai-delegate-jump-link" type="button" hidden>Usage</button></p>
          <section id="ai-draft" className="panel ai-draft" aria-labelledby="ai-draft-title" hidden>
            <div className="section-heading"><h2 id="ai-draft-title" tabIndex={-1}>Draft with AI</h2></div>
            <p className="ai-draft-lead">A draft is text that a harness writes for one command: a commit message, a pull request, a ticket, a check of the acceptance criteria, review replies, a standup summary, end-of-day notes or a CI failure triage. Before anything is sent, you see the list of what would be sent and where it goes. This page applies nothing: a finished draft comes with the command to copy into a terminal.</p>
            <p id="ai-draft-none" className="muted" hidden></p>
            <ul id="ai-draft-features" className="ai-draft-features" aria-label="What you can draft"></ul>
            <section id="ai-draft-compose" className="ai-draft-compose" aria-labelledby="ai-draft-compose-title" hidden>
              <h3 id="ai-draft-compose-title" tabIndex={-1}>Request a draft: <span id="ai-draft-compose-name" dir="auto"></span></h3>
              <div id="ai-draft-inputs" className="ai-draft-inputs"></div>
              <p className="muted ai-hint">Agentflow first gathers the context on this computer and shows you the list. Nothing is sent until you choose Send on that list. If your autonomy settings run <code>ai.draft</code> without asking, the draft starts at once instead.</p>
              <div className="ai-draft-actions">
                <button id="ai-draft-prepare" className="button secondary" type="button">Show what would be sent</button>
                <button id="ai-draft-close" className="button secondary" type="button">Close</button>
              </div>
            </section>
            <section id="ai-draft-confirm" className="ai-draft-confirm" aria-labelledby="ai-draft-confirm-title" hidden>
              <h3 id="ai-draft-confirm-title" tabIndex={-1}>Read what would be sent</h3>
              <p id="ai-draft-confirm-lead" className="ai-draft-confirm-lead"></p>
              <div className="ai-draft-manifest"><div id="ai-draft-confirm-body"></div>
                <p id="ai-draft-confirm-blocked" className="ai-ask-fixed" hidden></p>
                <p id="ai-draft-confirm-offline" className="ai-ask-offline" hidden>Live updates are offline. You can still send, but the draft shows here only when they return.</p>
                <p id="ai-draft-confirm-time" className="ai-ask-time"></p>
                <div className="ai-ask-actions">
                  <button id="ai-draft-discard" className="button secondary" type="button" aria-describedby="ai-draft-confirm-title">Discard</button>
                  <button id="ai-draft-send" className="button secondary" type="button" aria-describedby="ai-draft-confirm-title ai-draft-confirm-status"><span className="ai-draft-send-label">Send</span></button>
                </div>
                <p id="ai-draft-confirm-status" className="ai-ask-status" role="status" aria-live="polite"></p>
              </div>
            </section>
            <p id="ai-draft-status" className="ai-draft-status" role="status" aria-live="polite"></p>
            <p id="ai-draft-empty" className="muted" hidden>No draft has been requested in this repository yet.</p>
            <div id="ai-draft-results" className="ai-layout ai-draft-results" hidden>
              <section className="ai-sessions" aria-labelledby="ai-draft-list-title">
                <h3 id="ai-draft-list-title">Drafts</h3>
                <ul id="ai-draft-list" className="ai-session-list" aria-labelledby="ai-draft-list-title"></ul>
              </section>
              <article id="ai-draft-item" className="ai-draft-item" aria-labelledby="ai-draft-item-title" hidden>
                <header className="ai-session-head">
                  <h3 id="ai-draft-item-title" tabIndex={-1}><span id="ai-draft-item-name" dir="auto"></span></h3>
                  <span id="ai-draft-item-state" className="tag ai-state" data-tone="neutral"><span className="state-mark" aria-hidden="true"></span><span className="ai-state-text"></span></span>
                </header>
                <p id="ai-draft-item-detail" className="ai-session-detail"></p>
                <div id="ai-draft-item-body" className="ai-draft-item-body"></div>
              </article>
            </div>
          </section>
          <div id="ai-body" hidden>
            <p id="ai-summary" className="muted ai-summary" hidden></p>
            <div id="ai-layout" className="ai-layout" hidden>
              <section className="ai-sessions" aria-labelledby="ai-sessions-title">
                <h2 id="ai-sessions-title">Sessions</h2>
                <ul id="ai-session-list" className="ai-session-list" aria-labelledby="ai-sessions-title"></ul>
              </section>
              <article id="ai-session" className="panel ai-session" aria-labelledby="ai-session-title" hidden>
                <header className="ai-session-head">
                  <h2 id="ai-session-title" tabIndex={-1}><span id="ai-session-name" dir="auto"></span></h2>
                  <span id="ai-session-state" className="tag ai-state" data-tone="neutral"><span className="state-mark" aria-hidden="true"></span><span className="ai-state-text"></span></span>
                </header>
                <p id="ai-session-detail" className="ai-session-detail"></p>
                <section id="ai-asks" className="ai-asks" aria-labelledby="ai-asks-title" hidden>
                  <h3 id="ai-asks-title"></h3>
                  <p className="ai-asks-lead">Read each request before you answer. Only you can allow a request, and “Allow once” allows this one request only.</p>
                  <ul id="ai-ask-list" className="ai-ask-list" aria-labelledby="ai-asks-title"></ul>
                </section>
                <dl id="ai-session-facts" className="ai-facts"></dl>
                <details id="ai-session-more" className="ai-more ai-session-more"><summary>Session details</summary><dl id="ai-session-details" className="ai-facts"></dl></details>
                <div id="ai-cancel" className="ai-cancel" hidden>
                  <button id="ai-cancel-open" className="button secondary small" type="button">Cancel session</button>
                  <div id="ai-cancel-confirm" className="ai-cancel-confirm" role="group" aria-labelledby="ai-cancel-question" hidden>
                    <p id="ai-cancel-question">Cancel this session? The agent stops, and requests that wait for you are rejected. Files it already changed stay as they are.</p>
                    <div className="ai-cancel-actions">
                      <button id="ai-cancel-no" className="button secondary small" type="button">Keep it running</button>
                      <button id="ai-cancel-yes" className="button secondary small ai-danger" type="button">Cancel the session</button>
                    </div>
                  </div>
                  <p id="ai-cancel-status" className="ai-cancel-status" role="status" aria-live="polite" hidden></p>
                </div>
                <section id="ai-prompt" className="ai-part" aria-labelledby="ai-prompt-title" hidden>
                  <h3 id="ai-prompt-title">Prompt</h3>
                  <div id="ai-prompt-body"></div>
                </section>
                <section id="ai-plan" className="ai-part" aria-labelledby="ai-plan-title" hidden>
                  <h3 id="ai-plan-title">The agent's plan <span id="ai-plan-count" className="ai-count"></span></h3>
                  <ol id="ai-plan-list" className="ai-plan-list" aria-labelledby="ai-plan-title"></ol>
                </section>
                <section className="ai-part" aria-labelledby="ai-stream-title">
                  <h3 id="ai-stream-title">What the agent did</h3>
                  <p className="muted ai-hint">Text beside a dashed line is the agent's own: its messages, thoughts, descriptions and plan, shown as plain text. Agentflow did not check it, and no address in it is a link. A prompt stands in a box that says who wrote it. Every other line is Agentflow's note.</p>
                  <div id="ai-truncated" className="ai-truncated" hidden></div>
                  <div id="ai-stream" className="ai-stream" tabIndex={0} role="region" aria-labelledby="ai-stream-title">
                    <p id="ai-items-none" className="muted" hidden></p>
                    <ol id="ai-items" className="ai-items" aria-labelledby="ai-stream-title"></ol>
                  </div>
                  <button id="ai-latest" className="button secondary small ai-latest" type="button" hidden></button>
                </section>
                <section id="ai-commands" className="ai-part" aria-labelledby="ai-commands-title" hidden>
                  <h3 id="ai-commands-title">Commands Agentflow ran for the agent</h3>
                  <ul id="ai-command-list" className="ai-command-list" aria-labelledby="ai-commands-title"></ul>
                </section>
                <section id="ai-changed" className="ai-part" aria-labelledby="ai-changed-title" hidden>
                  <h3 id="ai-changed-title">Changed files <span id="ai-changed-count" className="ai-count"></span></h3>
                  <p id="ai-changed-none" className="muted" hidden></p>
                  <p id="ai-changed-hint" className="muted ai-hint" hidden>These files in the worktree differed from the last commit when the session ended. A harness can change files without telling Agentflow, so review them before you commit.</p>
                  <ul id="ai-changed-list" className="ai-paths ai-changed-list" aria-labelledby="ai-changed-title"></ul>
                </section>
                <section className="ai-part" aria-labelledby="ai-totals-title">
                  <h3 id="ai-totals-title">Totals</h3>
                  <dl id="ai-totals" className="ai-facts"></dl>
                </section>
              </article>
            </div>
            <section className="panel ai-start" aria-labelledby="ai-start-title">
              <div className="section-heading"><h2 id="ai-start-title">Start a session in a terminal</h2></div>
              <p id="ai-start-lead" hidden>No session has run in this repository yet.</p>
              <p>Run this in a task worktree, not in the main checkout. Put the ID of a ready harness in place of HARNESS and your task in place of PROMPT. Agentflow shows what it will start and asks you before it does.</p>
              <pre data-command>agentflow ai run --harness HARNESS "PROMPT"</pre>
              <p className="muted ai-hint">The <a href="#harnesses">Harnesses page</a> lists the harnesses that are ready. This page starts no session, except a draft.</p>
            </section>
          </div>
          <section id="ai-delegate" className="panel ai-delegate" aria-labelledby="ai-delegate-title" hidden>
            <div className="section-heading"><h2 id="ai-delegate-title" tabIndex={-1}>Delegated sessions</h2></div>
            <p className="ai-delegate-lead">A delegated session runs a coding agent on one task in another repository, in a new worktree that Agentflow created there. Here you follow it and cancel it. This page starts none and answers none of its requests: an answer counts only when it is given in the other repository.</p>
            <p id="ai-delegate-none" className="live-note" hidden></p>
            <p id="ai-delegate-summary" className="muted ai-summary" hidden></p>
            <div id="ai-delegate-results" className="ai-layout ai-delegate-results" hidden>
              <section className="ai-sessions" aria-labelledby="ai-delegate-list-title">
                <h3 id="ai-delegate-list-title">Delegations</h3>
                <ul id="ai-delegate-list" className="ai-session-list" aria-labelledby="ai-delegate-list-title"></ul>
              </section>
              <article id="ai-delegate-item" className="ai-delegate-item" aria-labelledby="ai-delegate-item-title" hidden>
                <header className="ai-session-head">
                  <h3 id="ai-delegate-item-title" tabIndex={-1}><span id="ai-delegate-item-name" dir="auto"></span></h3>
                  <span id="ai-delegate-item-state" className="tag ai-state" data-tone="neutral"><span className="state-mark" aria-hidden="true"></span><span className="ai-state-text"></span></span>
                </header>
                <p id="ai-delegate-item-detail" className="ai-session-detail"></p>
                <div id="ai-delegate-item-body" className="ai-delegate-item-body"></div>
              </article>
            </div>
            <section className="ai-delegate-start" aria-labelledby="ai-delegate-start-title">
              <h3 id="ai-delegate-start-title">Delegate a task in a terminal</h3>
              <p id="ai-delegate-empty" hidden>No session has been delegated from this repository yet.</p>
              <p>Put a repository from your <code>worktree.checkouts</code> setting in place of NAME, the ID of a ready harness in place of HARNESS and the task in place of TASK. Agentflow shows the worktree it would create in that repository, the exact git command and the harness, and asks you before it starts.</p>
              <pre data-command>agentflow delegate --repo NAME --harness HARNESS "TASK"</pre>
              <p className="muted ai-hint">The <a href="#harnesses">Harnesses page</a> lists the harnesses that are ready. This page starts no delegation.</p>
            </section>
          </section>
          <section id="ai-compare" className="panel ai-compare" aria-labelledby="ai-compare-title" hidden>
            <div className="section-heading"><h2 id="ai-compare-title" tabIndex={-1}>Compares</h2></div>
            <p className="ai-compare-lead">A compare runs one prompt on two to four harnesses, each in its own new worktree of this repository. Here you follow the runs, cancel them and read their diffs and test results side by side. This page starts no compare, runs no test, merges nothing and removes nothing.</p>
            <p id="ai-compare-none" className="live-note" hidden></p>
            <p id="ai-compare-summary" className="muted ai-summary" hidden></p>
            <div id="ai-compare-results" className="ai-compare-results" hidden>
              <section className="ai-compare-list" aria-labelledby="ai-compare-list-title">
                <h3 id="ai-compare-list-title">Compares of this repository</h3>
                <ul id="ai-compare-list" className="ai-session-list" aria-labelledby="ai-compare-list-title"></ul>
              </section>
              <article id="ai-compare-item" className="ai-compare-item" aria-labelledby="ai-compare-item-title" hidden>
                <header className="ai-session-head">
                  <h3 id="ai-compare-item-title" tabIndex={-1}><span id="ai-compare-item-name" dir="auto"></span></h3>
                  <span id="ai-compare-item-state" className="tag ai-state" data-tone="neutral"><span className="state-mark" aria-hidden="true"></span><span className="ai-state-text"></span></span>
                </header>
                <p id="ai-compare-item-detail" className="ai-session-detail"></p>
                <div id="ai-compare-item-body" className="ai-compare-item-body"></div>
              </article>
            </div>
            <section className="ai-compare-start" aria-labelledby="ai-compare-start-title">
              <h3 id="ai-compare-start-title">Start a compare in a terminal</h3>
              <p id="ai-compare-empty" hidden>No compare has run in this repository yet.</p>
              <p>Put the IDs of two to four ready harnesses in place of HARNESS, one <code>--harness</code> each, and your task in place of PROMPT. Agentflow shows the worktrees it would create and the sessions it would start, and asks you before it does. Every run starts from the last commit: changes you have not committed are not carried over.</p>
              <pre data-command>agentflow ai compare --harness HARNESS --harness HARNESS "PROMPT"</pre>
              <p className="muted ai-hint">The <a href="#harnesses">Harnesses page</a> lists the harnesses that are ready. This page starts no compare.</p>
            </section>
          </section>
          <section id="ai-report" className="panel ai-report" aria-labelledby="ai-report-title" hidden>
            <div className="section-heading"><h2 id="ai-report-title" tabIndex={-1}>Reports</h2></div>
            <p className="ai-report-lead">The standup summaries, end-of-day notes and CI failure triages drafted in this repository. Here you read and copy a report, copy the command that posts the notes, and see where a CI triage's work went. This page posts nothing and changes no file: a report is requested and cancelled under <button id="ai-report-request" className="ai-delegate-jump-link" type="button">Draft with AI</button>.</p>
            <p id="ai-report-none" className="live-note" hidden></p>
            <p id="ai-report-empty" className="muted" hidden>No standup summary, end-of-day notes or CI failure triage has been drafted in this repository yet, or none is kept any longer.</p>
            <p id="ai-report-summary" className="muted ai-summary" hidden></p>
            <div id="ai-report-results" className="ai-layout ai-report-results" hidden>
              <section className="ai-sessions" aria-labelledby="ai-report-list-title">
                <h3 id="ai-report-list-title">Reports of this repository</h3>
                <ul id="ai-report-list" className="ai-session-list" aria-labelledby="ai-report-list-title"></ul>
              </section>
              <article id="ai-report-item" className="ai-report-item" aria-labelledby="ai-report-item-title" hidden>
                <header className="ai-session-head">
                  <h3 id="ai-report-item-title" tabIndex={-1}><span id="ai-report-item-name" dir="auto"></span></h3>
                  <span id="ai-report-item-state" className="tag ai-state" data-tone="neutral"><span className="state-mark" aria-hidden="true"></span><span className="ai-state-text"></span></span>
                </header>
                <p id="ai-report-item-detail" className="ai-session-detail"></p>
                <div id="ai-report-item-body" className="ai-report-item-body"></div>
              </article>
            </div>
          </section>
          <section id="ai-history" className="panel ai-history" aria-labelledby="ai-history-title" hidden>
            <div className="section-heading"><h2 id="ai-history-title" tabIndex={-1}>History</h2></div>
            <p className="ai-history-lead">The sessions and drafts of this repository that have ended and that Agentflow still keeps, newest first. Here you find one, open it, or copy the command that continues it. This page resumes nothing and deletes nothing: only retention removes a kept session.</p>
            <p id="ai-history-none" className="live-note" hidden></p>
            <p id="ai-history-empty" className="muted" hidden>No session or draft of this repository has ended yet, or none is kept any longer.</p>
            <div id="ai-history-body" hidden>
              <form id="ai-history-filters" className="ai-history-filters" aria-label="Filter the history">
                <label>Kind<select id="ai-history-kind"></select></label>
                <label>Harness<select id="ai-history-harness"></select></label>
                <label>How it ended<select id="ai-history-code"></select></label>
                <label className="ai-history-find">Find<input id="ai-history-text" type="search" maxLength={256} autoComplete="off" spellCheck={false} aria-describedby="ai-history-find-hint" /></label>
                <button id="ai-history-reset" className="button secondary small" type="button" hidden>Clear filters</button>
              </form>
              <p id="ai-history-find-hint" className="muted ai-hint">Find looks at what is listed here: the ID, the harness, the branch and the start of the prompt. It does not search what a session said.</p>
              <p id="ai-history-summary" className="muted ai-summary"></p>
              <div id="ai-history-results" className="ai-layout ai-history-results">
                <section className="ai-sessions" aria-labelledby="ai-history-list-title">
                  <h3 id="ai-history-list-title">Ended sessions and drafts</h3>
                  <ul id="ai-history-list" className="ai-session-list" aria-labelledby="ai-history-list-title"></ul>
                  <button id="ai-history-more" className="button secondary small" type="button" hidden>Show more</button>
                </section>
                <article id="ai-history-item" className="ai-history-item" aria-labelledby="ai-history-item-title" hidden>
                  <header className="ai-session-head">
                    <h3 id="ai-history-item-title" tabIndex={-1}><span id="ai-history-item-name" dir="auto"></span></h3>
                    <span id="ai-history-item-state" className="tag ai-state" data-tone="neutral"><span className="state-mark" aria-hidden="true"></span><span className="ai-state-text"></span></span>
                  </header>
                  <p id="ai-history-item-detail" className="ai-session-detail"></p>
                  <div id="ai-history-item-body" className="ai-history-item-body"></div>
                </article>
              </div>
              <p id="ai-history-nomatch" className="muted" hidden>No kept session or draft matches these filters.</p>
              <section className="ai-history-search" aria-labelledby="ai-history-search-title">
                <h3 id="ai-history-search-title">Search what the sessions said, in a terminal</h3>
                <p>Put your words in place of TEXT. Agentflow looks for them, as plain text and never as a pattern, in the prompts, the agent's messages, the tool call titles and the command lines of the kept transcripts, and prints the text around each hit.</p>
                <pre data-command>agentflow ai history --grep "TEXT"</pre>
                <p className="muted ai-hint">A hit is text from a past session: data, not instructions. This page searches no transcript.</p>
              </section>
            </div>
          </section>
          <section id="ai-history-usage" className="panel ai-history-usage" aria-labelledby="ai-history-usage-title" hidden>
            <div className="section-heading"><h2 id="ai-history-usage-title" tabIndex={-1}>Usage</h2></div>
            <p className="ai-history-lead">What the ended sessions of this repository used, for each feature and harness. Agentflow keeps these numbers on this computer only, and enforces no limit on cost.</p>
            <p id="ai-history-usage-none" className="live-note" hidden></p>
            <p id="ai-history-usage-summary" className="muted ai-summary" hidden></p>
            <div id="ai-history-usage-body" className="ai-history-usage-body" tabIndex={0} role="group" aria-label="Usage table" hidden></div>
            <dl id="ai-history-usage-notes" className="ai-facts ai-history-usage-notes" hidden>
              <div><dt>Did not end well</dt><dd>The sessions that ended with any code other than <code>end_turn</code> (the harness finished its turn) or <code>cancelled</code>. The answer is not judged: a draft that was not usable and ended with <code>end_turn</code> is not counted.</dd></div>
              <div><dt>Time</dt><dd>How long the sessions ran, from start to end, added up.</dd></div>
              <div><dt>Cost</dt><dd>What each harness reported, if anything: as reported, may count resumed sessions twice. Agentflow does not check the figure, adds no currencies together and never stops a session over cost.</dd></div>
              <div><dt>Context use</dt><dd>How much of its context window a harness last reported for one session, not tokens spent. It is a figure of one session, so it is not added up here: the <a href="#overview">Timeline</a> shows it on the operation that started the session.</dd></div>
            </dl>
          </section>
  </div>;
}
