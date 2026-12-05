/**
 * The delegated-sessions view of the AI sessions page. A delegated session runs a coding agent
 * on one task in another repository, in a new worktree that Agentflow created there. The
 * reader follows it and cancels it here. The view starts none and answers none of its
 * requests: an answer counts only when it is given in the other repository, so each request
 * shows the terminal commands that answer it.
 *
 * A command the view offers to copy holds only words of Agentflow's own and IDs of a fixed
 * form, except the line that goes to the worktree, where the path is quoted for bash, zsh and
 * fish (docs/design/ui/ai-delegate.md).
 */
import { useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { announce } from '../../live/announce';
import { Canceller } from '../../molecules/ai/Canceller';
import { Command, Marked, Offer, StateTag, Term } from '../../molecules/ai/parts';
import { blockTone, Exactly, PromptBox, StreamBlockBody } from '../../molecules/ai/stream';
import { useFollow } from '../../molecules/ai/useFollow';
import { useStandStill } from '../../molecules/ai/useStandStill';
import { useObserved } from '../../molecules/useObserved';
import { plural } from '../../text/untrusted';
import { where, type AskCard, type DelegateController } from '../../screens/ai/delegate';
import { cdLine, discardEffect, type Delegation } from '../../screens/ai/delegate-model';
import { askHeading, clock, reasonText, type Session } from '../../screens/ai/model';
import { promptAuthor, streamBlocks } from '../../screens/ai/stream';

const startedText = (entry: Delegation, now: number): string =>
  (entry.startedBy === 'agent' ? 'Started by an agent' : entry.startedBy === 'person' ? 'Started by you' : 'Started') + (entry.created ? ' at ' + clock(entry.created, now) : '');

function Row({ entry, selected, now, onSelect }: { entry: Delegation; selected: boolean; now: number; onSelect(): void }) {
  return (
    <li>
      <button className="ai-row" type="button" data-delegation={entry.id} aria-current={selected ? 'true' : undefined} onClick={onSelect}>
        <span className="ai-row-head"><strong className="ai-row-name" dir="auto">{where(entry)}</strong><StateTag label={entry.view.label} tone={entry.view.tone} /></span>
        {entry.waiting ? <span className="ai-row-asks">{plural(entry.waiting, 'request waits', 'requests wait') + ' for an answer'}</span> : null}
        <span className="ai-row-start">{startedText(entry, now)}</span>
        <span className="ai-row-path">{entry.name}</span>
        {entry.branch ? <code className="ai-row-branch">{entry.branch}</code> : null}
      </button>
    </li>
  );
}

/** The line that goes to the delegation's worktree, or the path as text when no line is sure to go there. */
function GoThere({ entry, lead, windows }: { entry: Delegation; lead: string; windows: boolean }) {
  const line = cdLine(entry.path, Boolean(entry.path), windows);
  if (line) return <Offer lead={lead} line={line} what="Command that goes to the worktree" />;
  return (
    <>
      <p className="ai-delegate-step">{lead + ' '}<code className="ai-exact"><Marked text={entry.worktree || 'not reported'} /></code></p>
      <p className="muted ai-hint">{windows ? 'This browser runs on Windows, where a pasted path could be read as something else, so Agentflow offers no command to go there.'
        : 'This page cannot show the path as a command that is sure to go there, so it offers none.'}</p>
    </>
  );
}

/** One request that waits: what Agentflow knows of it, and the commands that answer it in a terminal. */
function AskItem({ card, now, waits, bind, onCopy }: { card: AskCard; now: number; waits: boolean; bind(node: HTMLElement | null): void; onCopy(event: MouseEvent<HTMLLIElement>): void }) {
  const { ask, session } = card;
  // What this page leaves out of the request.
  const left: string[] = [];
  if (ask.kind === 'fs_write') left.push('the change the write would make');
  if (ask.envNames.length || ask.env.length) left.push('the variables the command sets and their values');
  if (ask.options.length) left.push("the agent's names for its choices");
  return (
    <li className="ai-ask ai-delegate-ask" ref={bind} onClickCapture={onCopy}>
      <h5 className="ai-ask-title">{askHeading(ask)}</h5>
      {ask.title ? <div className="ai-said"><p className="ai-said-label">Written by the agent. Agentflow did not check this text.</p><blockquote className="ai-quote">{ask.title}</blockquote></div> : null}
      <div className="ai-ask-resolved">
        <p className="ai-ask-label">{ask.kind === 'permission' ? 'What Agentflow knows. The agent named the tool and the files; Agentflow cannot check them.' : 'What Agentflow checked'}</p>
        <dl className="ai-ask-facts">
          {ask.line ? <Term label="Command"><Exactly value={ask.line} /></Term> : null}
          {ask.program ? <Term label="Program it starts"><Exactly value={ask.program} /></Term> : null}
          {ask.paths.length ? (
            <Term label={ask.paths.length === 1 ? 'File' : 'Files'}>
              <ul className="ai-paths">
                {ask.paths.map((path, index) => {
                  const leads = ask.resolved[index];
                  return (
                    <li key={index}>
                      <Exactly value={path} />
                      {leads && leads !== path ? <div className="ai-ask-leads"><p className="ai-ask-leads-label">This path is a link. It leads to another place:</p><Exactly value={leads} /></div> : null}
                    </li>
                  );
                })}
              </ul>
            </Term>
          ) : null}
          {ask.kind === 'terminal' || ask.cwd ? <Term label="Runs in">{ask.cwd ? <Exactly value={ask.cwd} /> : "the worktree's top folder"}</Term> : null}
          <Term label="Why it asks">{reasonText(ask.reason)}</Term>
          {ask.expires ? <Term label="If nobody answers">{'Agentflow rejects it at ' + clock(ask.expires, now) + '.'}</Term> : null}
        </dl>
      </div>
      <p className="ai-ask-fixed">{(left.length ? 'Not shown here: ' + left.join(', ') + '. ' : '') + 'The allow command prints the whole request in the terminal before it asks you.'}</p>
      <Offer lead="To allow it once:" line={'agentflow ai respond ' + session + ' ' + ask.id + ' --allow'} what="Command that allows this request" waits={waits}
        effect="It prints the request and asks y/N before it allows it. It works only in your own terminal, and it says so when the request cannot be allowed." />
      <Offer lead="To reject it:" line={'agentflow ai respond ' + session + ' ' + ask.id + ' --reject'} what="Command that rejects this request" waits={waits} />
    </li>
  );
}

/** What the agent did, as on the sessions page. The stream follows the newest output while the reader is at its end. */
function Stream({ entry, session, opened }: { entry: Delegation | null; session: Session | null; opened: number }) {
  // A delegation without a session keeps the stream's place, empty and hidden with its part.
  const blocks = session ? streamBlocks(session) : [];
  const follow = useFollow(entry?.id ?? '', blocks.map((each) => each.key));
  const { catchUp } = follow;
  // Only when the page comes into view: output that arrived while it was closed shows its end.
  useEffect(() => { catchUp(); }, [opened]);
  return (
    <>
      <p className="muted ai-hint">Text beside a dashed line is the agent's own: its messages, thoughts and descriptions, shown as plain text. Agentflow did not check it, and no address in it is a link. Every other line is Agentflow's note.</p>
      <div className="ai-truncated" hidden={!session?.truncated}>
        {session?.truncated ? <Offer lead="Older output is not shown here. In a terminal in this repository, this prints the whole session:" line={'agentflow ai status ' + session.id + ' --follow'} what="Command that prints the session" /> : null}
      </div>
      <div className="ai-stream" tabIndex={0} role="region" aria-labelledby="ai-delegate-stream-title" ref={follow.box} onScroll={follow.onScroll}>
        <p className="muted" hidden={blocks.length > 0}>{entry?.view.live ? 'Nothing from the agent yet.' : 'This session has no output to show.'}</p>
        <ol className="ai-items" aria-labelledby="ai-delegate-stream-title">
          {blocks.map((each) => <li key={each.key} className="ai-item" data-kind={each.kind} data-tone={blockTone(each)}><StreamBlockBody entry={each} /></li>)}
        </ol>
      </div>
      <button className="button secondary small ai-latest" type="button" hidden={!follow.unread} onClick={follow.latest}>{'Show the latest (' + plural(follow.unread, 'new update') + ')'}</button>
    </>
  );
}

const focus = (id: string): void => document.getElementById(id)?.focus({ preventScroll: true });
const CANCEL = {
  id: 'ai-delegate-cancel', open: 'Cancel session', keep: 'Keep it running', yes: 'Cancel the session',
  question: 'Cancel this delegated session? The agent stops, and requests that wait are rejected. Files it already changed stay as they are, and so do the worktree and its branch.',
};

export function DelegateView({ controller: c }: { controller: DelegateController }) {
  useObserved(c);
  const area = useRef<HTMLElement>(null);
  // Keyboard focus never stays on a control that went away: a row hands it to the view's title, a block of the stream to the stream, any other part of the selected delegation to its title.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const held = useRef<Element | null>(null), inItem = useRef(false), inStream = useRef<HTMLElement | null>(null);
  held.current = area.current && active && area.current.contains(active) ? active : null;
  inItem.current = Boolean(held.current?.closest('#ai-delegate-item'));
  inStream.current = held.current?.closest<HTMLElement>('.ai-stream') ?? null;
  useLayoutEffect(() => {
    const was = held.current;
    if (!(was instanceof HTMLElement) || was.isConnected) return;
    if (inStream.current?.isConnected) inStream.current.focus({ preventScroll: true });
    else focus(inItem.current ? 'ai-delegate-item-title' : 'ai-delegate-title');
  });

  // Before the first state the view is on the page, hidden, with every part in place.
  const state = c.state, items = state?.items ?? [], offers = state?.offers ?? true;
  const any = items.length > 0, running = c.running, waiting = c.waiting, now = Date.now(), entry = c.item(), session = entry?.session ?? null, cards = c.cards;
  const windows = c.windows, live = Boolean(entry?.view.live);
  // A card's Copy buttons copy only when the card has stood still for a moment, as the answer buttons of the sessions page do.
  const still = useStandStill(cards.length > 0 && c.visible && Boolean(entry?.waiting));
  const onCopy = (key: string) => (event: MouseEvent<HTMLLIElement>): void => {
    if (!(event.target instanceof Element) || !event.target.closest('.ai-command button')) return;
    if (!still.settle().has(key)) return;
    event.stopPropagation();
    event.preventDefault();
    announce('The requests moved, so nothing was copied. Check the command, then press Copy again.');
  };
  const hidden = (entry?.waiting ?? 0) - cards.length;
  const who = !entry ? '' : entry.startedBy === 'agent' ? 'An agent' + (session?.client ? ' (' + session.client + ')' : '') : entry.startedBy === 'person' ? 'You' : 'Not reported';
  const ended = session?.state === 'ended', changed = session?.changed ?? [];
  const over = Boolean(entry && !live && entry.state !== 'discarded');
  // A failed delegation may have created nothing: the page does not say that a worktree exists.
  const part = entry?.state === 'failed';
  const summary = [plural(items.length, 'delegation')];
  if (running) summary.push(running + ' running');
  if (waiting) summary.push(plural(waiting, 'request waits', 'requests wait') + ' for an answer in another repository');
  return (
    <section id="ai-delegate" className="panel ai-delegate" aria-labelledby="ai-delegate-title" hidden={!state} ref={area}>
      <div className="section-heading"><h2 id="ai-delegate-title" tabIndex={-1}>Delegated sessions</h2></div>
      <p className="ai-delegate-lead">A delegated session runs a coding agent on one task in another repository, in a new worktree that Agentflow created there. Here you follow it and cancel it. This page starts none and answers none of its requests: an answer counts only when it is given in the other repository.</p>
      <p id="ai-delegate-none" className="live-note" hidden={offers}>{offers ? '' : "This console's daemon does not show delegated sessions. Update Agentflow, then stop the console and open it again with agentflow ui."}</p>
      <p id="ai-delegate-summary" className="muted ai-summary" hidden={!any}>{any ? summary.join(' · ') + '.' + (state?.full ? ' Only the 20 newest are shown.' : '') : ''}</p>
      <div id="ai-delegate-results" className="ai-layout ai-delegate-results" hidden={!any}>
        <section className="ai-sessions" aria-labelledby="ai-delegate-list-title">
          <h3 id="ai-delegate-list-title">Delegations</h3>
          <ul id="ai-delegate-list" className="ai-session-list" aria-labelledby="ai-delegate-list-title">
            {items.map((each) => <Row key={each.id} entry={each} selected={each.id === c.selected} now={now} onSelect={() => c.select(each.id, true)} />)}
          </ul>
        </section>
        <article id="ai-delegate-item" className="ai-delegate-item" aria-labelledby="ai-delegate-item-title" hidden={!entry}>
          <header className="ai-session-head">
            <h3 id="ai-delegate-item-title" tabIndex={-1}><span id="ai-delegate-item-name" dir="auto">{entry ? 'Delegation to ' + where(entry) : ''}</span></h3>
            <StateTag id="ai-delegate-item-state" label={entry?.view.label ?? ''} tone={entry?.view.tone ?? 'neutral'} />
          </header>
          <p id="ai-delegate-item-detail" className="ai-session-detail">{entry?.view.detail ?? ''}</p>
          <div id="ai-delegate-item-body" className="ai-delegate-item-body">
            <p className="ai-ask-offline" hidden={!(live && c.offline)}>Live updates are offline, so this delegation may have moved on.</p>
            <Canceller flow={c.cancel} names={CANCEL} onLeave={() => focus('ai-delegate-item-title')} />
            <p className="muted ai-hint" hidden={!live || Boolean(entry?.cancel) || session?.state === 'cancelling'}>Cancel appears here once the session has started.</p>
            <section className="ai-asks ai-delegate-asks" aria-labelledby="ai-delegate-asks-title" hidden={!entry?.waiting}>
              <h4 id="ai-delegate-asks-title">{entry?.waiting ? plural(entry.waiting, 'request waits', 'requests wait') + ' for an answer' : ''}</h4>
              <p className="ai-asks-lead">This page cannot answer. An answer counts only when it is given in the other repository, and only you can allow a request. Use a terminal:</p>
              <div>{entry?.waiting ? <GoThere key={entry.id} entry={entry} lead="1. Go to the delegation's worktree:" windows={windows} /> : null}</div>
              <p className="ai-delegate-step" hidden={!cards.length}>2. Answer there, with the command under each request.</p>
              <ul className="ai-ask-list" hidden={!cards.length}>
                {cards.map((card) => <AskItem key={card.key} card={card} now={now} waits={still.off.has(card.key)} bind={still.bind(card.key)} onCopy={onCopy(card.key)} />)}
              </ul>
              <div>
                {entry && hidden > 0 ? <Offer key={entry.id} lead={(cards.length ? 'This page cannot show ' + plural(hidden, 'more request') + '. ' : '2. This page cannot show ' + (hidden === 1 ? 'the request' : 'the requests') + '. ') + 'In the worktree, this lists every waiting request with the commands that answer it:'}
                  line="agentflow ai status" what="Command that lists the waiting requests" /> : null}
              </div>
            </section>
            <dl className="ai-facts">
              {entry ? (
                <>
                  <Term label="Repository"><code>{where(entry)}</code></Term>
                  <Term label="Started by">{who}</Term>
                  <Term label="Limits">Agentflow asks before anything a delegated session does through it, except reading inside its worktree, whoever started it. Only you can allow, in the other repository. A harness can also act with its own tools, which Agentflow cannot stop.</Term>
                  <Term label="Worktree"><code><Marked text={entry.worktree || 'not reported'} /></code></Term>
                  {entry.branch ? <Term label="Branch"><code>{entry.branch}</code></Term> : null}
                  {entry.start ? <Term label="Starts from"><code>{entry.start}</code> in the other repository. Agentflow fetched nothing, so the commit can be old.</Term> : null}
                </>
              ) : null}
            </dl>
            {/* Another delegation starts with its details closed. */}
            <details key={entry?.id ?? ''} className="ai-more ai-session-more">
              <summary>Delegation details</summary>
              <dl className="ai-facts">
                {entry ? (
                  <>
                    <Term label="Delegation"><code>{entry.id}</code></Term>
                    <Term label="Harness">{entry.name + (entry.harness && entry.harness !== entry.name ? ' (' + entry.harness + ')' : '')}</Term>
                    {session ? <Term label="Session"><code>{session.id}</code></Term> : null}
                    {session?.home ? <Term label="Home folder">{session.home === 'real' ? 'Your own home folder, so the harness uses your sign-in.' : 'A separate, empty home folder.'}</Term> : null}
                    {entry.created ? <Term label="Started">{clock(entry.created, now)}</Term> : null}
                    {session?.ended ? <Term label="Ended">{clock(session.ended, now)}</Term> : null}
                  </>
                ) : null}
              </dl>
            </details>
            <section className="ai-part" aria-labelledby="ai-delegate-task-title" hidden={!session?.prompt}>
              <h4 id="ai-delegate-task-title">Task</h4>
              <p className="muted ai-hint">The task as Agentflow sent it to the harness.</p>
              {/* The task is the words of whoever delegated it, marked as the sessions page marks the same prompt: an agent's has the dashed line of the agent's text. */}
              <div>{entry && session?.prompt ? <PromptBox key={entry.id} value={session.prompt} what="Task" author={entry.startedBy === 'person' ? 'task' : promptAuthor(entry.startedBy, false, false)} /> : null}</div>
            </section>
            <section className="ai-part" aria-labelledby="ai-delegate-stream-title" hidden={!session}>
              <h4 id="ai-delegate-stream-title">What the agent did</h4>
              <Stream key={entry?.id ?? ''} entry={entry} session={session} opened={c.opened} />
            </section>
            <section className="ai-part" aria-labelledby="ai-delegate-changed-title" hidden={!ended}>
              <h4 id="ai-delegate-changed-title">Changed files</h4>
              <div>
                {!ended ? null : !changed.length ? <p className="muted">No file in the worktree differed from its last commit when the session ended.</p> : (
                  <>
                    <p className="muted ai-hint">{plural(changed.length, 'file') + ' in the worktree differed from the last commit when the session ended. A harness can change files without telling Agentflow, so review them before you use them.' + (changed.length >= 200 ? ' The list stops at 200 files.' : '')}</p>
                    <ul className="ai-paths ai-changed-list" aria-labelledby="ai-delegate-changed-title">{changed.map((path, index) => <li key={index}><code>{path}</code></li>)}</ul>
                  </>
                )}
              </div>
            </section>
            <section className="ai-part" aria-labelledby="ai-delegate-keep-title" hidden={!over}>
              <h4 id="ai-delegate-keep-title">{part ? 'What was created is kept' : 'The worktree is kept'}</h4>
              <div>
                {entry && over ? (
                  <>
                    <p className="ai-delegate-step">{part ? 'Agentflow removes nothing by itself. A worktree and a branch that were created before the failure stay in the other repository until you discard them. The failure may have come before either was created.'
                      : 'Agentflow removes nothing by itself. The worktree and its branch stay in the other repository until you discard them.'}</p>
                    <GoThere entry={entry} lead={part ? 'To look at the files, if the folder was created:' : 'To look at the files:'} windows={windows} />
                    <Offer key={entry.id} lead={part ? 'To remove what was created and this record, in a terminal in this repository:' : 'To remove the worktree, its branch and this record, in a terminal in this repository:'}
                      line={'agentflow ai discard ' + entry.id} what="Command that discards the delegation" effect={discardEffect('')} />
                  </>
                ) : null}
              </div>
            </section>
          </div>
        </article>
      </div>
      <section className="ai-delegate-start" aria-labelledby="ai-delegate-start-title">
        <h3 id="ai-delegate-start-title">Delegate a task in a terminal</h3>
        <p id="ai-delegate-empty" hidden={any || !offers || !state}>No session has been delegated from this repository yet.</p>
        <p>Put a repository from your <code>worktree.checkouts</code> setting in place of NAME, the ID of a ready harness in place of HARNESS and the task in place of TASK. Agentflow shows the worktree it would create in that repository, the exact git command and the harness, and asks you before it starts.</p>
        <Command line={'agentflow delegate --repo NAME --harness HARNESS "TASK"'} what="Command" />
        <p className="muted ai-hint">The <a href="#harnesses">Harnesses page</a> lists the harnesses that are ready. This page starts no delegation.</p>
      </section>
    </section>
  );
}
