import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePart, useStore } from '../../sdk/core';
import { AssistantProvider, contextLine, planOf, rowsOf, useAssistantAgent, type AssistantApi, type AssistantState, type Row } from '../../sdk/assistant';
import { Glyph, IconButton } from '../../sdk/ui';
import { cx } from '../../sdk/ui/cx';
import { announce } from '../live/announce';
import { parseMarkdown, plainText } from '../text/markdown';
import { AgentText, ChatEmpty, ChatWaiting, ThinkingBlock, ToolCallRow, UserMessage } from '../molecules/assistant/ChatRows';
import { AskCard, ChatProblem, PlanList } from '../molecules/assistant/ChatCards';
import { Composer } from '../molecules/assistant/Composer';

const STARTS = ['What does this repository do?', 'Which checks run on a pull request?', 'Explain the release flow'];

/** One line on where the chat stands, with the tone of its mark. */
function standing(st: AssistantState, rows: number, running: boolean): [string, 'idle' | 'wait' | 'run' | 'bad'] {
  if (st.asks.some((a) => a.state !== 'answered')) return ['Waiting for your answer', 'wait'];
  if (st.stopping) return ['Stopping', 'run'];
  if (running) return ['Working', 'run'];
  if (st.reconnecting) return ['Reconnecting', 'wait'];
  if (st.problem && st.problem.code !== 'cancelled') return ['Stopped with an error', 'bad'];
  if (!rows) return ['Not started', 'idle'];
  return [st.session ? 'Ready for your next message' : 'Ready', 'idle'];
}

/** How close to the end of the log still counts as being at it, in pixels. */
const NEAR = 24;
/** How long after a wheel turn, a touch or a key a scroll still counts as the person's, in milliseconds. */
const GESTURE = 600;
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];
/** The longest answer a screen reader is told whole, in characters. */
const SAID = 500;

/** What a screen reader hears when a turn ends: the answer since the person's last message, once. */
function answerOf(rows: readonly Row[]): string {
  let from = rows.length;
  while (from > 0 && (rows[from - 1] as Row).kind !== 'user') from--;
  const said = rows.slice(from).flatMap((r) => (r.kind === 'text' ? [plainText(parseMarkdown(r.text))] : [])).join('\n').replace(/\s+/g, ' ').trim();
  if (!said) return '';
  return 'Assistant: ' + (said.length > SAID ? said.slice(0, SAID) + '… Read the rest in the conversation.' : said);
}

/** Whether the turn runs with nothing to show for it yet: no words arriving, no tool at work, no question open. */
function waiting(st: AssistantState, rows: readonly Row[], running: boolean): boolean {
  if (!running || !rows.length || st.stopping || st.reconnecting || st.asks.some((a) => a.state !== 'answered')) return false;
  const last = rows[rows.length - 1] as Row;
  return !((last.kind === 'text' || last.kind === 'thinking') && last.streaming) && !(last.kind === 'tool' && last.status === 'running');
}

function ChatRow({ row, as, flush, final, latest, onDraw }: { row: Row; as: AssistantApi; flush: boolean; final: boolean; latest: boolean; onDraw: () => void }) {
  switch (row.kind) {
    case 'user': return <UserMessage text={row.text} />;
    case 'text': return <AgentText text={row.text} streaming={row.streaming} flush={flush} final={final} latest={latest} onDraw={onDraw} />;
    case 'thinking': return <ThinkingBlock text={row.text} streaming={row.streaming} />;
    case 'tool': return <ToolCallRow name={row.name} status={row.status} args={row.args} result={row.result} />;
    case 'ask': return <AskCard ask={row.ask} onAnswer={(option) => void as.answer({ askId: row.ask.askId, option })} />;
  }
}

function Chat() {
  const as = usePart<AssistantApi>('assistant');
  const agent = useAssistantAgent();
  const st = useStore(as.store);
  const running = agent.isRunning;
  const rows = rowsOf(agent.messages, running, st.asks);
  const plan = planOf(agent.state);
  const [draft, setDraft] = useState('');
  const [label, tone] = standing(st, rows.length, running);

  // The chat belongs to the checkout: open it on first sight, which brings back its history.
  useEffect(() => { void as.open({}); }, [as]);

  // The log follows new text only while the reader is at its end. Scrolling up holds it still and offers the way back.
  const log = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // When the person last moved the log themselves (wheel, keys, touch), and whether they hold the pointer down in it.
  const moved = useRef(-1e9);
  const held = useRef(false);
  const [away, setAway] = useState(false);
  const far = () => { const el = log.current; return el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0; };
  const follow = useCallback(() => {
    const el = log.current;
    if (!el) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    setAway(!stick.current && far() >= NEAR);
  }, []);
  // The paced text grows inside its row on its own frames and tells the log with each draw (onDraw). Anything else
  // that changes the height (a row that opens, the plan, the dock's size) is seen here, before the frame is drawn.
  useLayoutEffect(() => {
    if (!log.current || !flow.current || typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(follow);
    sizes.observe(log.current);
    sizes.observe(flow.current);
    return () => sizes.disconnect();
  }, [follow]);
  useLayoutEffect(follow, [follow, rows.length, st.problem]);
  // A scroll event may arrive after more text did, and text that ends can move the log too, so being far from the
  // end does not say the person left it. Only a scroll the person made does; being at the end again follows again.
  const scrolled = () => {
    if (far() < NEAR) stick.current = true;
    else if (held.current || performance.now() - moved.current < GESTURE) stick.current = false;
    setAway(!stick.current && far() >= NEAR);
  };
  const gesture = () => { moved.current = performance.now(); };
  useEffect(() => {
    const up = () => { held.current = false; };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);
  const latest = () => { stick.current = true; follow(); log.current?.focus({ preventScroll: true }); };

  // The field is disabled while a turn runs, which drops its focus: give it back when the turn ends.
  const panel = useRef<HTMLDivElement>(null);
  // Only after a turn the person sent: the attach that restores a pinned panel on load also runs, and must leave
  // the single-key shortcuts alone. Opening the panel focuses the field where the person opens it (rail, key A).
  const sent = useRef(false);
  useEffect(() => {
    // A stream that was lost is picked up again: the turn has not ended.
    if (running || !sent.current || st.reconnecting) return;
    sent.current = false;
    const at = document.activeElement;
    if (!at || at === document.body || panel.current?.contains(at)) document.getElementById('chatin')?.focus({ preventScroll: true });
    // The answer is not a live region (it would be read token by token): it is said once, now.
    announce(answerOf(rows));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rows as they are when the turn ends
  }, [running, st.reconnecting]);

  // A message the person sends always goes to the end of the log.
  const send = () => { if (as.send({ text: draft })) { setDraft(''); sent.current = true; } stick.current = true; follow(); };
  const flush = !!st.problem;
  const ends = (i: number) => (i + 1 < rows.length ? (rows[i + 1] as Row).kind === 'user' : !running);
  return (
    <div className="as" id="chat" ref={panel}>
      <div className="as-hd">
        <span className={cx('as-dot', tone)} aria-hidden="true" />
        <span className="as-state" role="status" aria-live="polite">{label}</span>
        <IconButton small icon="plus" label="New chat" tip={running ? 'Stop the turn first' : 'New chat'} disabled={running || (!rows.length && !st.problem)} onClick={() => { void as.reset({}); setDraft(''); }} />
      </div>
      <p className="as-ctx" id="chatctx">{contextLine(st.checkout)}</p>
      <div className="as-view">
        <div className="as-log" ref={log} role="log" aria-live="polite" aria-label="Conversation with the assistant" tabIndex={0}
          onScroll={scrolled} onWheel={gesture} onTouchMove={gesture} onPointerDown={() => { held.current = true; }}
          onKeyDown={(e) => { if (SCROLL_KEYS.includes(e.key)) gesture(); }}>
          <div className={cx('as-flow', !rows.length && 'as-flow-empty')} ref={flow}>
            {rows.length ? rows.map((r, i) => <ChatRow key={r.kind + r.id} row={r} as={as} flush={flush} final={ends(i)} latest={i === rows.length - 1} onDraw={follow} />)
              : <ChatEmpty prompts={STARTS} onPick={(p) => { setDraft(p); document.getElementById('chatin')?.focus(); }} />}
            {waiting(st, rows, running) ? <ChatWaiting /> : null}
            {st.problem ? <ChatProblem problem={st.problem} /> : null}
          </div>
        </div>
        {away ? <button type="button" className="as-jump" id="chatjump" onClick={latest}><Glyph name="down" size={12} />Jump to latest</button> : null}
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
