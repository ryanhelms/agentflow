/**
 * The Sessions view of the AI sessions page: this repository's sessions, the selected one as it
 * runs, and the requests that wait for the reader. Here the reader answers what an agent asks
 * and cancels a session. The view starts none (docs/design/ui/ai-panel.md).
 *
 * Everything a session says is text. A permission card shows what Agentflow resolved in
 * Agentflow's own words, next to the buttons, and the agent's wording apart from it. Its body
 * comes from the console.ai.ask seam, by the kind of request.
 */
import { flushSync } from 'react-dom';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { AskBodyProps } from '../../molecules/ai/AskBody';
import { Canceller } from '../../molecules/ai/Canceller';
import { Command, StateTag, Term } from '../../molecules/ai/parts';
import { AgentData, blockTone, Lazy, PromptBox, StreamBlockBody, TerminalLines } from '../../molecules/ai/stream';
import { useFollow } from '../../molecules/ai/useFollow';
import { useStandStill } from '../../molecules/ai/useStandStill';
import { mark } from '../../molecules/LiveRows';
import { useObserved } from '../../molecules/useObserved';
import { block, number, plural } from '../../text/untrusted';
import { armAfter, askHeading, blockedText, clock, lineDiff, maxDiffRows, maxPreview, planStatus, remaining, stateView, type Requester, type Session } from '../../screens/ai/model';
import { droppedText, limitsText, raisedTurn, requesterText, sessionBlocks, turnsText, type AskCard, type Decision, type SessionBlock, type SessionsController } from '../../screens/ai/sessions';
import { promptAuthor } from '../../screens/ai/stream';

/** The body of a permission card, by the kind of its request. */
export type AskBodyOf = (kind: string) => ComponentType<AskBodyProps>;

const focus = (id: string): void => document.getElementById(id)?.focus({ preventScroll: true });

/** Highlight a part for two seconds when the controller marked it: stamp is when, or 0. */
function useFlash<T extends HTMLElement>(stamp: number) {
  const node = useRef<T>(null), seen = useRef(0);
  useLayoutEffect(() => {
    // A part that is drawn again later, with an old mark, is not news.
    if (stamp && stamp !== seen.current && Date.now() - stamp < 2000 && node.current) mark(node.current);
    seen.current = stamp;
  }, [stamp]);
  return node;
}

const startedText = (item: Session, now: number): string =>
  (item.startedBy === 'agent' ? 'Started by an agent' : item.startedBy === 'person' ? 'Started by you' : 'Started') + (item.created ? ' at ' + clock(item.created, now) : '');

function Row({ item, selected, now, rowMark, tagMark, onSelect }: { item: Session; selected: boolean; now: number; rowMark: number; tagMark: number; onSelect(): void }) {
  const row = useFlash<HTMLLIElement>(rowMark), tag = useFlash<HTMLSpanElement>(tagMark);
  const view = stateView(item);
  // The row's line about turns: shown once a session has more than one turn.
  const turns = item.turns > 1 || item.queued ? turnsText(item) : '';
  return (
    <li ref={row}>
      <button className="ai-row" type="button" data-session={item.id} aria-current={selected ? 'true' : undefined} onClick={onSelect}>
        <span className="ai-row-head">
          <strong className="ai-row-name" dir="auto">{item.name}</strong>
          <span className="tag ai-state" data-tone={view.tone} ref={tag}><span className="state-mark" aria-hidden="true" /><span className="ai-state-text">{view.label}</span></span>
        </span>
        <span className="ai-row-asks" hidden={!item.asks.length}>{item.asks.length ? plural(item.asks.length, 'request waits', 'requests wait') + ' for your answer' : ''}</span>
        <span className="ai-row-start">{startedText(item, now)}</span>
        <span className="ai-row-turns" hidden={!turns}>{turns}</span>
        <code className="ai-row-branch" hidden={!item.branch}>{item.branch}</code>
        <span className="ai-row-path">{item.worktree}</span>
      </button>
    </li>
  );
}

interface AskItemProps {
  card: AskCard;
  Body: ComponentType<AskBodyProps>;
  offline: boolean;
  /** The buttons appeared or moved a moment ago. */
  waits: boolean;
  bind(node: HTMLElement | null): void;
  /** unread: the lines of the change still below the edge of its box, or -1 when the box is not laid out. */
  onAnswer(decision: Decision, unread: number): void;
  flash: number;
}

/**
 * One request that waits for the reader. A change longer than its box scrolls. Allow once waits
 * until the reader has scrolled it to its end, and the line under the box says how many lines
 * are still below: nothing of what they allow stays unseen.
 */
function AskItem({ card, Body, offline, waits, bind, onAnswer, flash }: AskItemProps) {
  const { ask } = card;
  const item = useFlash<HTMLLIElement>(flash);
  const box = useRef<HTMLPreElement>(null), read = useRef(false);
  // A change that arrived without its new text is not drawn: it would read as "nothing changes".
  const diff = ask.kind === 'fs_write' && ask.blocked !== 'nodiff' ? ask.diff : null;
  const rows = useMemo(() => (diff ? lineDiff(block(diff.before, maxPreview), block(diff.after, maxPreview), 3, maxDiffRows) : []), [diff]);
  const measure = useCallback((): number => {
    const node = box.current;
    // read is set only when the reader scrolled the box to its end.
    if (!node || read.current) return 0;
    // A box that is not laid out (its page is closed) was not read.
    if (!node.clientHeight) return -1;
    const edge = node.scrollTop + node.clientHeight;
    // The whole change is in view now. That is not remembered: at another window width the same change may scroll.
    if (node.scrollHeight - edge < 4) return 0;
    return Math.max(1, [...node.children].filter((row) => row instanceof HTMLElement && row.offsetTop - node.offsetTop >= edge - 1).length);
  }, []);
  const [below, setBelow] = useState(diff ? -1 : 0);
  // Measured again with every draw and on a resize.
  useLayoutEffect(() => { setBelow(measure()); });
  useEffect(() => {
    const again = (): void => setBelow(measure());
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, [measure]);
  // Scrolling the change is reading it: at its end, the change counts as read for good.
  const onScroll = (): void => {
    const node = box.current;
    if (node && node.scrollHeight - node.clientHeight >= 4 && node.scrollHeight - node.scrollTop - node.clientHeight < 4) read.current = true;
    // Drawn at once: the line under the box and Allow once follow the scroll, and buttons that the line moved wait from the same frame on.
    flushSync(() => setBelow(measure()));
  };

  const left = ask.expires ? ask.expires - Date.now() : Infinity, expired = left <= 0;
  const off = expired || Boolean(card.pending) || waits;
  const said = card.pending === 'allow' ? 'Allow once sent. Waiting for the session to confirm.' : card.pending === 'reject' ? 'Reject sent. Waiting for the session to confirm.' : card.failure;
  const title = 'ai-ask-' + ask.id + '-title', status = 'ai-ask-' + ask.id + '-status';
  const added = rows.filter((row) => row.op === '+').length, removed = rows.filter((row) => row.op === '-').length;
  const change: ReactNode = diff ? (
    <>
      <p className="ai-ask-count">{!diff.before && !diff.after ? 'The file is empty, before and after.' : !added && !removed ? 'No line changes.' : plural(added, 'line') + ' put in, ' + plural(removed, 'line') + ' taken out.'}</p>
      <pre className="ai-text ai-diff ai-ask-diff" tabIndex={0} role="group" aria-label={'The change to ' + diff.path} ref={box} onScroll={onScroll}>
        {rows.map((row, index) => (
          <span key={index} className="ai-diff-row" data-op={row.op === '+' ? 'add' : row.op === '-' ? 'remove' : row.op === '…' ? 'skip' : 'same'}>
            <span className="ai-diff-op">{row.op === ' ' ? ' ' : row.op}</span><span>{row.text === '' ? ' ' : row.text}</span>
          </span>
        ))}
      </pre>
      <p className="ai-ask-more" hidden={below <= 0}>{below > 0 ? plural(below, 'more line') + ' below. Scroll the change to its end; Allow once works after that.' : ''}</p>
    </>
  ) : null;
  const decisions: Array<[Decision, string]> = ask.canAllow ? [['reject', 'Reject'], ['allow', 'Allow once']] : [['reject', 'Reject']];
  return (
    <li className="ai-ask" data-kind={ask.kind} aria-labelledby={title} ref={item}>
      <h4 id={title} className="ai-ask-title" tabIndex={-1}>{askHeading(ask)}</h4>
      <Body ask={ask} worktree={card.worktree} change={change} />
      {ask.blocked ? <p className="ai-ask-fixed">{blockedText[ask.blocked]}</p> : null}
      <p className="ai-ask-time" data-part="time" hidden={!ask.expires} data-state={expired ? 'over' : left <= 60000 ? 'soon' : ''}>
        {expired ? 'The time to answer ran out. Agentflow rejects the request.' : ask.expires ? 'Answer within ' + remaining(left) + '. After that, Agentflow rejects it.' : ''}
      </p>
      <p className="ai-ask-offline" data-part="offline" hidden={!offline}>Live updates are offline, so this request may already be answered or out of time.</p>
      {/* Two buttons of equal weight at opposite ends. Their names are short; the card's heading and status line describe them. */}
      <div className="ai-ask-actions" ref={bind}>
        {decisions.map(([decision, name]) => (
          // A button that waits stays in the tab order; pressing it says why.
          <button key={decision} className="button secondary" type="button" data-decision={decision} aria-describedby={title + ' ' + status}
            aria-disabled={off || (below && decision === 'allow') ? 'true' : undefined} onClick={() => onAnswer(decision, measure())}>{name}</button>
        ))}
      </div>
      {/* The line keeps its room when empty, so an answer on one card does not move the cards below it. */}
      <p id={status} className="ai-ask-status" data-part="status" data-state={card.failure && !card.pending ? 'bad' : ''}>{said}</p>
    </li>
  );
}

/** One block of the stream: the start of a turn, a queued turn that never ran and the note that raised the ceiling are Agentflow's own. */
function BlockBody({ entry }: { entry: SessionBlock }) {
  if (entry.kind === 'turn') {
    const name = entry.turn ? 'Turn ' + entry.turn : 'A new turn', by = entry.by ? requesterText[entry.by] : undefined;
    return (
      <>
        {/* A heading, so a reader can move from turn to turn. */}
        <h4 className="ai-turn-title">{name + ' started'}</h4>
        {/* Who asked for the turn. A transcript stored before turns named it does not say. */}
        {by ? <p className="muted ai-turn-note ai-turn-by">{by}</p> : null}
        {entry.first ? <p className="muted ai-turn-note">Its prompt is under Prompt.</p> : (
          <>
            <Lazy name="prompt" summary={'What ' + (entry.turn ? 'turn ' + entry.turn : 'this turn') + ' was asked'}>
              {() => <PromptBox value={entry.text} what={'Prompt of ' + name.toLowerCase()} author={promptAuthor(entry.by ?? '', Boolean(entry.routed), true)} />}
            </Lazy>
            {entry.routed ? <p className="ai-turn-note">Agentflow routed draft work here. The draft this turn wrote is under Draft with AI.</p> : null}
            {entry.routed && entry.own ? <p className="ai-warn">This turn ran under your allow rules. Its data was written by others and could make it write without asking.</p> : null}
          </>
        )}
      </>
    );
  }
  if (entry.kind === 'dropped') {
    const by = entry.by ? requesterText[entry.by] : undefined;
    return <p className="ai-event"><span className="ai-kind">Never ran</span>{' Turn ' + (entry.turn ?? 0) + ' was queued and never ran: ' + droppedText(entry.code ?? '') + (by ? ' ' + by : '') + ' Nothing waits for it any longer.'}</p>;
  }
  if (entry.kind === 'ceiling') return <p className="ai-event"><span className="ai-kind">Asks you first</span>{' '}{entry.text}</p>;
  return <StreamBlockBody entry={entry} reader />;
}
const toneOf = (entry: SessionBlock): string | undefined =>
  entry.kind === 'turn' ? (!entry.first && entry.routed && entry.own ? 'warn' : undefined) : entry.kind === 'dropped' || entry.kind === 'ceiling' ? 'warn' : blockTone(entry);

/** What the agent did. The stream follows the newest output while the reader is at its end; a reader who scrolled up, or opened a diff to read it, is left there and offered the latest. */
const Stream = memo(function Stream({ item, opened }: { item: Session | null; opened: number }) {
  const blocks = useMemo(() => (item ? sessionBlocks(item) : []), [item]);
  const follow = useFollow(item?.id ?? '', blocks.map((each) => each.key));
  const { catchUp } = follow;
  // Only when the page comes into view: output that arrived while it was closed shows its end.
  useEffect(() => { catchUp(); }, [opened]);
  return (
    <>
      <div id="ai-truncated" className="ai-truncated" hidden={!item?.truncated}>
        {item?.truncated ? <><p>Older output is not shown here. This prints the whole session in a terminal.</p><Command line={'agentflow ai status ' + item.id + ' --follow'} what="Command" /></> : null}
      </div>
      <div id="ai-stream" className="ai-stream" tabIndex={0} role="region" aria-labelledby="ai-stream-title" ref={follow.box} onScroll={follow.onScroll}>
        <p id="ai-items-none" className="muted" hidden={blocks.length > 0}>{item && stateView(item).live ? 'Nothing from the agent yet.' : 'This session has no output to show.'}</p>
        <ol id="ai-items" className="ai-items" aria-labelledby="ai-stream-title">
          {blocks.map((each) => <li key={each.key} className="ai-item" data-kind={each.kind} data-tone={toneOf(each)}><BlockBody entry={each} /></li>)}
        </ol>
      </div>
      <button id="ai-latest" className="button secondary small ai-latest" type="button" hidden={!follow.unread} onClick={() => flushSync(follow.latest)}>{'Show the latest (' + plural(follow.unread, 'new update') + ')'}</button>
    </>
  );
});

const CANCEL = {
  id: 'ai-cancel', ids: true, open: 'Cancel session', keep: 'Keep it running', yes: 'Cancel the session',
  question: 'Cancel this session? The agent stops, and requests that wait for you are rejected. Files it already changed stay as they are.',
};

/** Who wrote a session's first prompt: the stored requester of turn 1, else who started the session. */
function firstAuthor(item: Session) {
  const by: Requester = item.items.find((entry) => entry.kind === 'prompt' && entry.turn === 1)?.requester || (item.startedBy === 'agent' ? 'agent' : item.startedBy === 'person' ? 'person' : '');
  return promptAuthor(by, item.routed.has(1) || item.feature !== '', false);
}

export function SessionsView({ controller: c, bodyOf }: { controller: SessionsController; bodyOf: AskBodyOf }) {
  useObserved(c);
  const area = useRef<HTMLDivElement>(null);
  // Keyboard focus never stays on a control that went away: a block of the stream hands it to the stream, any other part of the selected session to its title, a row to the page's title.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const held = useRef<Element | null>(null), inItem = useRef(false), inStream = useRef<HTMLElement | null>(null);
  held.current = area.current && active && area.current.contains(active) ? active : null;
  inItem.current = Boolean(held.current?.closest('#ai-session'));
  inStream.current = held.current?.closest<HTMLElement>('.ai-stream') ?? null;
  useLayoutEffect(() => {
    const was = held.current;
    if (!(was instanceof HTMLElement) || was.isConnected) return;
    if (inStream.current?.isConnected) inStream.current.focus({ preventScroll: true });
    else focus(inItem.current ? 'ai-session-title' : 'ai-title');
  });

  // Before the first state the view is on the page, hidden, with every part in place.
  const state = c.state, sessions = state?.sessions ?? [], any = sessions.length > 0, now = Date.now();
  const item = c.item(), view = item ? stateView(item) : null, cards = c.cards;
  // A button answers only when it has stood still for a moment. Whatever moves it (a card above that goes away, a new session in the list, a note that appears) could put Allow once under a click aimed at something else.
  const still = useStandStill(cards.length > 0 && c.visible, armAfter, true);
  const answer = (card: AskCard) => (decision: Decision, unread: number): void => {
    // Look again now: the button may have moved since the last frame.
    void c.answer(card.key, decision, still.settle().has(card.key), unread);
  };

  const who = !item ? '' : item.startedBy === 'agent' ? 'An agent' + (item.client ? ' (' + item.client + ')' : '') : item.startedBy === 'person' ? 'You' : 'Not reported';
  const raised = item ? raisedTurn(item) : 0, live = Boolean(view?.live);
  const stateTag = useFlash<HTMLSpanElement>(c.marked('state'));
  const done = item?.plan.filter((entry) => entry.status === 'completed').length ?? 0;
  // Commands Agentflow started for the agent that no tool call shows.
  const linked = new Set(item?.tools.map((call) => call.terminal).filter(Boolean));
  const loose = item?.terminals.filter((terminal) => !linked.has(terminal.id)) ?? [];
  const ended = item?.state === 'ended', changed = item?.changed ?? [];
  const usage = item?.usage ?? null, counters = item?.counters;
  return (
    <div id="ai-body" hidden={!state} ref={area}>
      <p id="ai-summary" className="muted ai-summary" hidden={!any}>{c.summary}</p>
      <div id="ai-layout" className="ai-layout" hidden={!any}>
        <section className="ai-sessions" aria-labelledby="ai-sessions-title">
          <h2 id="ai-sessions-title">Sessions</h2>
          <ul id="ai-session-list" className="ai-session-list" aria-labelledby="ai-sessions-title">
            {sessions.map((each) => <Row key={each.id} item={each} selected={each.id === c.selected} now={now} rowMark={c.marked('row:' + each.id)} tagMark={c.marked('tag:' + each.id)} onSelect={() => c.select(each.id, true)} />)}
          </ul>
        </section>
        <article id="ai-session" className="panel ai-session" aria-labelledby="ai-session-title" hidden={!item}>
          <header className="ai-session-head">
            <h2 id="ai-session-title" tabIndex={-1}><span id="ai-session-name" dir="auto">{item?.name ?? ''}</span></h2>
            <span id="ai-session-state" className="tag ai-state" data-tone={view?.tone ?? 'neutral'} ref={stateTag}><span className="state-mark" aria-hidden="true" /><span className="ai-state-text">{view?.label ?? ''}</span></span>
          </header>
          <p id="ai-session-detail" className="ai-session-detail">{view?.detail ?? ''}</p>
          <section id="ai-asks" className="ai-asks" aria-labelledby="ai-asks-title" hidden={!cards.length}>
            <h3 id="ai-asks-title">{cards.length ? plural(cards.length, 'request waits', 'requests wait') + ' for your answer' : ''}</h3>
            <p className="ai-asks-lead">Read each request before you answer. Only you can allow a request, and “Allow once” allows this one request only.</p>
            <ul id="ai-ask-list" className="ai-ask-list" aria-labelledby="ai-asks-title">
              {cards.map((card) => <AskItem key={card.key} card={card} Body={bodyOf(card.ask.kind)} offline={c.offline} waits={still.off.has(card.key)} bind={still.bind(card.key)} onAnswer={answer(card)} flash={c.marked('card:' + card.key)} />)}
            </ul>
          </section>
          <dl id="ai-session-facts" className="ai-facts">
            {item ? (
              <>
                <Term label="Started by">{who}</Term>
                {item.ceiling === 'confirm' ? <Term label="Limits">{limitsText(item, raised)}</Term>
                  : item.startedBy === 'person' && (live || item.turns > 1) ? <Term label="Limits">Your allow rules apply to every turn of this session. Work routed here can carry text others wrote, such as a diff or review comments, and that text can make it write without asking.</Term> : null}
                {item.turns > 1 || item.queued ? <Term label="Turns">{turnsText(item)}</Term> : null}
                <Term label="Worktree"><code>{item.worktree || 'not reported'}</code></Term>
                {item.branch ? <Term label="Branch"><code>{item.branch}</code></Term> : null}
              </>
            ) : null}
          </dl>
          {/* Another session starts with its details closed. */}
          <details key={item?.id ?? ''} id="ai-session-more" className="ai-more ai-session-more">
            <summary>Session details</summary>
            <dl id="ai-session-details" className="ai-facts">
              {item ? (
                <>
                  <Term label="Session"><code>{item.id}</code></Term>
                  {/* A name is data: it is isolated with its own direction, so a right-to-left name cannot reorder the text beside it. */}
                  <Term label="Harness"><bdi dir="auto">{item.name}</bdi>{item.harness && item.harness !== item.name ? ' (' + item.harness + ')' : ''}</Term>
                  {item.home ? <Term label="Home folder">{item.home === 'real' ? 'Your own home folder, so the harness uses your sign-in.' : 'A separate, empty home folder.'}</Term> : null}
                  {item.created ? <Term label="Started">{clock(item.created, now)}</Term> : null}
                  {item.ended ? <Term label="Ended">{clock(item.ended, now)}</Term> : null}
                </>
              ) : null}
            </dl>
          </details>
          <Canceller flow={c.cancelOf(item)} names={CANCEL} onLeave={() => focus('ai-session-title')}
            note={item?.queued ? (item.queued === 1 ? 'The queued turn is dropped and never runs.' : 'The ' + item.queued + ' queued turns are dropped and never run.') : ''} />
          <section id="ai-prompt" className="ai-part" aria-labelledby="ai-prompt-title" hidden={!item?.prompt}>
            <h3 id="ai-prompt-title">Prompt</h3>
            <div id="ai-prompt-body">{item?.prompt ? <PromptBox key={item.id} value={item.prompt} what="Prompt" author={firstAuthor(item)} /> : null}</div>
          </section>
          <section id="ai-plan" className="ai-part" aria-labelledby="ai-plan-title" hidden={!item?.plan.length}>
            <h3 id="ai-plan-title">The agent's plan <span id="ai-plan-count" className="ai-count">{item?.plan.length ? done + ' of ' + item.plan.length + ' done' : ''}</span></h3>
            <ol id="ai-plan-list" className="ai-plan-list" aria-labelledby="ai-plan-title">
              {item?.plan.map((entry, index) => (
                <li key={index} className="ai-plan-row" data-state={entry.status}>
                  <span className="ai-plan-state"><span className="state-mark" aria-hidden="true" />{planStatus[entry.status]}</span>
                  <AgentData tag="span"><span className="ai-plan-text">{entry.content}</span></AgentData>
                  {entry.priority === 'high' ? <span className="tag">High priority</span> : null}
                </li>
              ))}
            </ol>
          </section>
          <section className="ai-part" aria-labelledby="ai-stream-title">
            <h3 id="ai-stream-title">What the agent did</h3>
            <p className="muted ai-hint">Text beside a dashed line is the agent's own: its messages, thoughts, descriptions and plan, shown as plain text. Agentflow did not check it, and no address in it is a link. A prompt stands in a box that says who wrote it. Every other line is Agentflow's note.</p>
            <Stream key={item?.id ?? ''} item={item} opened={c.opened} />
          </section>
          <section id="ai-commands" className="ai-part" aria-labelledby="ai-commands-title" hidden={!loose.length}>
            <h3 id="ai-commands-title">Commands Agentflow ran for the agent</h3>
            <ul id="ai-command-list" className="ai-command-list" aria-labelledby="ai-commands-title">
              {loose.map((terminal) => <li key={terminal.id}><TerminalLines terminal={terminal} name={'t' + terminal.id} /></li>)}
            </ul>
          </section>
          <section id="ai-changed" className="ai-part" aria-labelledby="ai-changed-title" hidden={!ended}>
            <h3 id="ai-changed-title">Changed files <span id="ai-changed-count" className="ai-count">{ended && changed.length ? plural(changed.length, 'file') : ''}</span></h3>
            <p id="ai-changed-none" className="muted" hidden={changed.length > 0}>No file in the worktree differs from its last commit.</p>
            <p id="ai-changed-hint" className="muted ai-hint" hidden={!changed.length}>These files in the worktree differed from the last commit when the session ended. A harness can change files without telling Agentflow, so review them before you commit.</p>
            <ul id="ai-changed-list" className="ai-paths ai-changed-list" aria-labelledby="ai-changed-title">{changed.map((path, index) => <li key={index}><code>{path}</code></li>)}</ul>
          </section>
          <section className="ai-part" aria-labelledby="ai-totals-title">
            <h3 id="ai-totals-title">Totals</h3>
            <dl id="ai-totals" className="ai-facts">
              {counters ? (
                <>
                  {usage && (usage.used || usage.size) ? <Term label="Context">{usage.size ? number(usage.used) + ' of ' + number(usage.size) + ' tokens' : number(usage.used) + ' tokens'}</Term> : null}
                  {usage?.reported ? <Term label="Cost">{(usage.currency ? usage.cost.toFixed(2) + ' ' + usage.currency : String(usage.cost)) + ', reported by the harness. Agentflow does not check it.'}</Term> : null}
                  <Term label="Tool calls">{String(counters.tools)}</Term>
                  <Term label="Requests">{plural(counters.asks, 'asked you', 'asked you') + ' · ' + counters.allowed + ' allowed · ' + counters.denied + ' rejected'}</Term>
                  {counters.unasked ? <Term label="Without asking">{plural(counters.unasked, 'tool call') + ' ran without asking you.'}</Term> : null}
                </>
              ) : null}
            </dl>
          </section>
        </article>
      </div>
      <section className="panel ai-start" aria-labelledby="ai-start-title">
        <div className="section-heading"><h2 id="ai-start-title">Start a session in a terminal</h2></div>
        <p id="ai-start-lead" hidden={any}>No session has run in this repository yet.</p>
        <p>Run this in a task worktree, not in the main checkout. Put the ID of a ready harness in place of HARNESS and your task in place of PROMPT. Agentflow shows what it will start and asks you before it does.</p>
        <Command line={'agentflow ai run --harness HARNESS "PROMPT"'} what="Command" />
        <p className="muted ai-hint">The <a href="#harnesses">Harnesses page</a> lists the harnesses that are ready. This page starts no session, except a draft.</p>
      </section>
    </div>
  );
}
