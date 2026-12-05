import { Fragment, useEffect, useRef } from 'react';
import { useObserved } from '../molecules/useObserved';
import { usePart, useSdkVersion, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { OFFLINE_NOTES } from '../live/overview';
import { EXAMPLES, type ConsoleApi } from '../part';
import type { AiApi } from '../screens/ai/part';
import { aiState, askEffect, askHeading, lineDiff, reasonText, remaining, stateView } from '../screens/ai/model';
import { parts } from '../text/untrusted';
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
  const sessions = ai.sessions;
  const seen = useRef<unknown>(null);
  useEffect(() => {
    ai.connect({ settingsRoute: (group) => '../#settings?group=' + encodeURIComponent(group) });
    // The local browser fixture installs this script; expose the readers and the views only to that fixture.
    if (document.querySelector('script[src="/fixture/checks.js"]')) {
      const page = { drafts: ai.drafts, history: ai.history, usage: ai.usage, reports: ai.reports, compares: ai.compares, delegations: ai.delegations, get selected() { return sessions.selected; }, get state() { return sessions.state; } };
      Object.assign(window, { aiPage: page, AgentflowAI: { aiState, stateView, askHeading, askEffect, reasonText, remaining, lineDiff, parts },
        AgentflowAIHistory: { span, money, unresumable, reader: () => historyReaders },
        AgentflowAIDelegate: { reader: () => delegateReaders, stateView: delegationView, failureText, gitFailure, quoteWord, cdLine, onWindows, named, discardEffect },
        AgentflowAIDraft: { reader: () => draftReaders, stateView: draftView, commandLine, shellWord, onWindows },
        AgentflowAIReport: { read: (_kit: unknown, raw: unknown) => readWritten(raw), parts: (result: Written | null) => (wrote(result) ? [result] : []), said, severities },
        AgentflowAICompare: { diffRows, stateView: compareView, runView, reader: () => compareReaders } });
    }
    return () => { ai.connect(null); };
  }, [ai, sessions]);
  useEffect(() => {
    ai.show(hs.live.ai, !!seen.current && !!hs.live.ai);
    seen.current = hs.live.ai;
  }, [hs.live.ai, ai]);
  // Told only when one of the four facts changes: a redraw for the same facts
  // would read the Send button's place again and make it wait again.
  const streamState = hs.stream.state, offline = OFFLINE_NOTES[hs.stream.reason || ''] || '', present = !!hs.live.ai;
  useEffect(() => {
    ai.status({ state: streamState, offline, ready: hs.ready, present });
  }, [streamState, offline, hs.ready, present]);
  useEffect(() => {
    ai.tick();
  }, [cs.view]);
  return (
    <div id="page-ai" className="ai-page">
      <div className="page-heading"><h1 id="ai-title" tabIndex={-1}>AI sessions</h1><p>A session runs a coding agent for one prompt in a task worktree of this repository. This page shows each session as it runs. Here you answer what an agent asks and cancel a session. You start a session in a terminal, not on this page, except a draft.</p></div>
      <StreamNote />
      <p className="ai-delegate-jumps"><span className="ai-delegate-jumps-label">Further down this page:</span>{views.map(({ id, Jump }) => (Jump ? <Fragment key={id}>{' '}<Jump /></Fragment> : null))}</p>
      {views.map(({ id, View }) => <View key={id} />)}
    </div>
  );
}

/** The note about the stream, above the views. Its room is kept, so a note that appears moves nothing below it. */
function StreamNote() {
  const { sessions } = usePart<AiApi>('ai');
  useObserved(sessions);
  const note = sessions.note;
  return (
    <div className="ai-note-slot">
      <p id="ai-note" className="live-note" hidden={!note}>{note}</p>
      <p id="ai-wait" className="muted" hidden={Boolean(sessions.state) || Boolean(note)}>Waiting for live updates…</p>
    </div>
  );
}
