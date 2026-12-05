import { Fragment, useEffect, useRef } from 'react';
import { usePart, useSdkVersion, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { announce } from '../live/announce';
import { OFFLINE_NOTES } from '../live/overview';
import { createAI } from '../live/ai-panel';
import { scope as aiReaders } from '../live/ai-scope';
import { EXAMPLES, type ConsoleApi } from '../part';
import { sessionsOrder, type AiApi } from '../screens/ai/part';
import { diffRows, read as compareReaders, runView, stateView as compareView } from '../screens/ai/compare-model';
import { cdLine, discardEffect, failureText, gitFailure, named, onWindows, quoteWord, read as delegateReaders, stateView as delegationView } from '../screens/ai/delegate-model';
import { commandLine, read as draftReaders, shellWord, stateView as draftView } from '../screens/ai/draft-model';
import { readWritten, said, severities, type Written } from '../screens/ai/written';
import { wrote } from '../molecules/ai/Written';
import { money, read as historyReaders, span, unresumable } from '../screens/ai/history-model';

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
  const ai = usePart<AiApi>('ai');
  // The views come from the console.ai.view seam: the page draws again when one is added or taken away.
  useSdkVersion();
  const views = ai.views();
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof createAI> | null>(null);
  const seen = useRef<unknown>(null);
  useEffect(() => {
    const settingsRoute = (group: string): string => '../#settings?group=' + encodeURIComponent(group);
    const page = createAI({ root: root.current, request: host.request, announce, visible: () => location.hash === '#ai', settingsRoute });
    controller.current = page;
    // The views that are React components open a session and a draft through the page's own views.
    ai.connect({
      showSession: (id) => page.showSession(id),
      settingsRoute,
    });
    // The local browser fixture installs this script; expose the classic readers only to that fixture.
    if (document.querySelector('script[src="/fixture/checks.js"]')) {
      Object.assign(page, { drafts: ai.drafts, history: ai.history, usage: ai.usage, reports: ai.reports, compares: ai.compares, delegations: ai.delegations });
      Object.assign(window, { aiPage: page, ...aiReaders, AgentflowAIHistory: { span, money, unresumable, reader: () => historyReaders },
        AgentflowAIDelegate: { reader: () => delegateReaders, stateView: delegationView, failureText, gitFailure, quoteWord, cdLine, onWindows, named, discardEffect },
        AgentflowAIDraft: { reader: () => draftReaders, stateView: draftView, commandLine, shellWord, onWindows },
        AgentflowAIReport: { read: (_kit: unknown, raw: unknown) => readWritten(raw), parts: (result: Written | null) => (wrote(result) ? [result] : []), said, severities },
        AgentflowAICompare: { diffRows, stateView: compareView, runView, reader: () => compareReaders } });
    }
    return () => { page.stop(); ai.connect(null); controller.current = null; };
  }, [host, ai]);
  useEffect(() => {
    controller.current?.show(hs.live.ai, !!seen.current && !!hs.live.ai);
    ai.show(hs.live.ai, !!seen.current && !!hs.live.ai);
    seen.current = hs.live.ai;
  }, [hs.live.ai, ai]);
  // Told only when one of the four facts changes: a redraw for the same facts
  // would read the Send button's place again and make it wait again.
  const streamState = hs.stream.state, offline = OFFLINE_NOTES[hs.stream.reason || ''] || '', present = !!hs.live.ai;
  useEffect(() => {
    const state = { state: streamState, offline, ready: hs.ready, present };
    controller.current?.status(state);
    ai.status(state);
  }, [streamState, offline, hs.ready, present]);
  useEffect(() => {
    controller.current?.tick();
    ai.tick();
  }, [cs.view]);
  return <div id="page-ai" className="ai-page" ref={root}>
    <span id="ai-nav-count" hidden /><span id="ai-nav-label" className="sr-only" />
          <div className="page-heading"><h1 id="ai-title" tabIndex={-1}>AI sessions</h1><p>A session runs a coding agent for one prompt in a task worktree of this repository. This page shows each session as it runs. Here you answer what an agent asks and cancel a session. You start a session in a terminal, not on this page, except a draft.</p></div>
          <div className="ai-note-slot">
            <p id="ai-note" className="live-note" hidden></p>
            <p id="ai-wait" className="muted">Waiting for live updates…</p>
          </div>
          <p className="ai-delegate-jumps"><span className="ai-delegate-jumps-label">Further down this page:</span>{views.map(({ id, Jump }) => (Jump ? <Fragment key={id}>{' '}<Jump /></Fragment> : null))}</p>
          {views.filter((each) => each.order < sessionsOrder).map(({ id, View }) => <View key={id} />)}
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
          {views.filter((each) => each.order >= sessionsOrder).map(({ id, View }) => <View key={id} />)}
  </div>;
}
