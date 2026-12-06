import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePart, useStore } from '../../sdk/core';
import { AssistantProvider, planOf, rowsOf, useAssistantAgent, type AssistantApi, type AssistantState, type Row } from '../../sdk/assistant';
import { IconButton } from '../../sdk/ui';
import { cx } from '../../sdk/ui/cx';
import { AgentText, ChatEmpty, ThinkingBlock, ToolCallRow, UserMessage } from '../molecules/assistant/ChatRows';
import { AskCard, ChatProblem, ConfirmCard, PlanList } from '../molecules/assistant/ChatCards';
import { Composer } from '../molecules/assistant/Composer';

const STARTS = ['What does this repository do?', 'Which checks run on a pull request?', 'Explain the release flow'];

/** One line on where the chat stands, with the tone of its mark. */
function standing(st: AssistantState, rows: number, running: boolean): [string, 'idle' | 'wait' | 'run' | 'bad'] {
  if (st.confirm?.state === 'open' || st.confirm?.state === 'sending') return ['Waiting for your approval', 'wait'];
  if (st.asks.some((a) => a.state !== 'answered')) return ['Waiting for your answer', 'wait'];
  if (st.stopping) return ['Stopping', 'run'];
  if (running) return ['Working', 'run'];
  if (st.ended) return ['Ended. Your next message starts a new chat', 'idle'];
  if (st.problem && st.problem.code !== 'cancelled') return ['Stopped with an error', 'bad'];
  if (!rows) return ['Not started', 'idle'];
  return [st.session ? 'Ready for your next message' : 'Ready', 'idle'];
}

function ChatRow({ row, as }: { row: Row; as: AssistantApi }) {
  switch (row.kind) {
    case 'user': return <UserMessage text={row.text} />;
    case 'text': return <AgentText text={row.text} streaming={row.streaming} />;
    case 'thinking': return <ThinkingBlock text={row.text} streaming={row.streaming} />;
    case 'tool': return <ToolCallRow name={row.name} status={row.status} args={row.args} result={row.result} />;
    case 'confirm': return <ConfirmCard confirm={row.confirm} onAnswer={(approve) => void as.confirm({ approve })} />;
    case 'ask': return <AskCard ask={row.ask} onAnswer={(option) => void as.answer({ askId: row.ask.askId, option })} />;
  }
}

function Chat() {
  const as = usePart<AssistantApi>('assistant');
  const agent = useAssistantAgent();
  const st = useStore(as.store);
  const running = agent.isRunning;
  const rows = rowsOf(agent.messages, running, st.confirm, st.asks);
  const plan = planOf(agent.state);
  const [draft, setDraft] = useState('');
  const [label, tone] = standing(st, rows.length, running);

  // The log follows new text while the reader is at its end; scrolling up holds it still.
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const last = rows[rows.length - 1];
  const size = rows.length + ':' + (last && 'text' in last ? last.text.length : 0) + ':' + (st.problem ? 1 : 0);
  useLayoutEffect(() => { const el = log.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [size]);

  // The field is disabled while a turn runs, which drops its focus: give it back when the turn ends.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (running) return;
    const at = document.activeElement;
    if (!at || at === document.body || panel.current?.contains(at)) document.getElementById('chatin')?.focus({ preventScroll: true });
  }, [running]);

  const send = () => { if (as.send({ text: draft })) setDraft(''); stick.current = true; };
  return (
    <div className="as" id="chat" ref={panel}>
      <div className="as-hd">
        <span className={cx('as-dot', tone)} aria-hidden="true" />
        <span className="as-state" role="status" aria-live="polite">{label}</span>
        <IconButton small icon="plus" label="New chat" tip={running ? 'Stop the turn first' : 'New chat'} disabled={running || (!rows.length && !st.problem)} onClick={() => { void as.reset({}); setDraft(''); }} />
      </div>
      <div className="as-log" ref={log} role="log" aria-live="polite" aria-label="Conversation with the assistant"
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>
        {rows.length ? rows.map((r) => <ChatRow key={r.kind + r.id} row={r} as={as} />) : <ChatEmpty prompts={STARTS} onPick={(p) => { setDraft(p); document.getElementById('chatin')?.focus(); }} />}
        {st.problem ? <ChatProblem problem={st.problem} /> : null}
      </div>
      {plan.length ? <PlanList items={plan} /> : null}
      <Composer value={draft} onChange={setDraft} onSend={send} onStop={() => void as.stop({})} running={running} stopping={st.stopping} />
    </div>
  );
}

/** The assistant: the conversation, its cards and plan, and the field to write in. */
export function AssistantPanel() {
  const as = usePart<AssistantApi>('assistant');
  return <AssistantProvider core={as.core}><Chat /></AssistantProvider>;
}
