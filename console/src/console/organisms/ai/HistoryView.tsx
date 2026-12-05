/**
 * The History view of the AI sessions page: the ended sessions and drafts Agentflow still
 * keeps, with filters, one selected entry and the commands that read or continue it. It
 * resumes nothing and deletes nothing (docs/design/ui/ai-history.md).
 */
import { useLayoutEffect, useRef } from 'react';
import { Command, Offer, StateTag, Term, TextBox } from '../../molecules/ai/parts';
import { useObserved } from '../../molecules/useObserved';
import { plural } from '../../text/untrusted';
import { clock } from '../../screens/ai/model';
import { draftNames, kindNames, pageSize, span, unresumable, type Entry } from '../../screens/ai/history-model';
import type { Choices, FilterKey, HistoryController } from '../../screens/ai/history';

/** What the view asks of the other views of the page. */
export interface HistoryLinks {
  /** Open a session's stream under Sessions. */
  showSession(id: string): void;
  /** Open a draft under Draft with AI. */
  showDraft(key: string): void;
}

const GONE = 'Its transcript is not kept: retention removed it, or ai.sessions.keep_transcripts is off.';

function Select({ id, label, choices, value, onChoose }: { id: string; label: string; choices: Choices; value: string; onChoose(value: string): void }) {
  return (
    <label>{label}
      <select id={id} value={choices.some(([key]) => key === value) ? value : ''} onChange={(event) => onChoose(event.currentTarget.value)}>
        {choices.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
    </label>
  );
}

function Row({ each, selected, now, onSelect }: { each: Entry; selected: boolean; now: number; onSelect(): void }) {
  return (
    <li>
      <button className="ai-row" type="button" data-session={each.id} aria-current={selected ? 'true' : undefined} onClick={onSelect}>
        <span className="ai-row-head"><strong className="ai-row-name" dir="auto">{each.title}</strong><StateTag label={each.view.label} tone={each.view.tone} /></span>
        <span className="ai-row-start">{(each.ended ? 'Ended ' + clock(each.ended, now) : 'End not reported') + ' · ' + each.name}</span>
        {each.line ? <span className="ai-row-path ai-history-row-prompt">{each.line}</span> : null}
        {each.branch ? <code className="ai-row-branch">{each.branch}</code> : null}
      </button>
    </li>
  );
}

/** Another kept session this one continues, or that continues it. */
function Other({ lead, id, known, onShow }: { lead: string; id: string; known: boolean; onShow(): void }) {
  return (
    <p className="ai-delegate-step">{lead + ' '}<code>{id}</code>{'. '}
      {known ? <button className="ai-delegate-jump-link ai-history-other" type="button" onClick={onShow}>Show it in this list</button> : 'It is no longer kept.'}
    </p>
  );
}

function Item({ c, each, links, now }: { c: HistoryController; each: Entry; links: HistoryLinks; now: number }) {
  const listed = c.listed(each), drafted = c.drafted(each);
  return (
    <>
      <section className="ai-part ai-history-open">
        <h4 id="ai-history-open-title">Read it</h4>
        {listed || drafted ? (
          <>
            <p className="ai-delegate-step">{drafted ? 'Its result is on this page, under Draft with AI.' : 'Its stream is on this page, under Sessions.'}</p>
            <button className="button secondary small ai-history-show" type="button" onClick={() => (drafted ? links.showDraft(each.id) : links.showSession(each.id))}>{drafted ? 'Show the draft' : 'Show the session'}</button>
            {/* What the page still lists opens there, with or without a transcript. */}
            {!each.transcript ? <p className="ai-ask-fixed">{GONE + (drafted ? " The draft's result is kept apart from it." : ' The stream there may be empty.')}</p> : null}
          </>
        ) : !each.transcript ? <p className="ai-ask-fixed">{GONE + ' What is listed here is all that remains.'}</p> : (
          <Offer lead={(each.kind === 'draft' ? 'This page shows only the newest drafts.' : 'This page shows the stream of the newest sessions only.') + ' To read this one, in a terminal in this repository:'}
            line={'agentflow ai status ' + each.id} what="Command that shows the session" />
        )}
      </section>
      <section className="ai-part ai-history-resume">
        <h4 id="ai-history-resume-title">Continue it</h4>
        {each.resumable ? (
          <Offer lead="To continue this session with a new prompt, in a terminal in the session's worktree, on its branch:" line={'agentflow ai resume ' + each.id + ' "PROMPT"'} what="Command that resumes the session"
            effect="Put your prompt in place of PROMPT. The command starts a new session that asks the harness to reload this conversation, and it asks you to confirm first. Agentflow checks the worktree, the branch and the harness then: this page read only the record. This page resumes nothing." />
        ) : <p className="ai-ask-fixed ai-history-why">{'This page offers no command to continue it. ' + unresumable(each)}</p>}
        {each.resumedBy ? <Other lead={each.resumable ? 'A newer session already continues it:' : 'A newer session continues it:'} id={each.resumedBy} known={c.known(each.resumedBy)} onShow={() => c.select(each.resumedBy, true)} /> : null}
        {each.resumes ? <Other lead="It continues an earlier session:" id={each.resumes} known={c.known(each.resumes)} onShow={() => c.select(each.resumes, true)} /> : null}
      </section>
      <section className="ai-part ai-history-prompt" hidden={!each.prompt}>
        {each.prompt ? (
          <>
            <h4 id="ai-history-prompt-title">Start of the prompt</h4>
            <p className="muted ai-hint">{'The start of the prompt, as plain text. ' + (each.startedBy === 'agent' ? 'An agent wrote it.' : 'It is what the session was asked.') + ' Nothing in it is a link.'}</p>
            <TextBox value={each.prompt} what="Start of the prompt" className="ai-history-prompt-text" max={800} />
          </>
        ) : null}
      </section>
      <dl className="ai-facts ai-history-facts">
        <Term label="Session"><code>{each.id}</code></Term>
        <Term label="Kind">{kindNames[each.kind] + (each.kind === 'draft' && each.feature ? ': ' + (draftNames[each.feature] || each.feature) : '')}</Term>
        <Term label="Harness">{each.name + (each.harness && each.harness !== each.name ? ' (' + each.harness + ')' : '')}</Term>
        <Term label="Started by">{each.startedBy === 'agent' ? 'An agent' : each.startedBy === 'person' ? 'You' : 'Not reported'}</Term>
        {each.branch ? <Term label="Branch"><code>{each.branch}</code></Term> : null}
        {each.created ? <Term label="Started">{clock(each.created, now)}</Term> : null}
        {each.ended ? <Term label="Ended">{clock(each.ended, now)}</Term> : null}
        {each.ran ? <Term label="Ran for">{span(each.ran)}</Term> : null}
        <Term label="End code">{each.code ? <code>{each.code}</code> : 'None recorded'}</Term>
        <Term label="Changed files">{each.changed ? plural(each.changed, 'file') + ' in its worktree when it ended' : 'None recorded'}</Term>
        <Term label="Transcript">{each.transcript ? 'Kept' : 'Not kept'}</Term>
      </dl>
    </>
  );
}

const focus = (id: string): void => document.getElementById(id)?.focus({ preventScroll: true });

export function HistoryView({ controller: c, links }: { controller: HistoryController; links: HistoryLinks }) {
  useObserved(c);
  const area = useRef<HTMLElement>(null), list = useRef<HTMLUListElement>(null);
  // Keyboard focus never stays on a control that went away: a row hands it to the view's title, a filter control to the first filter.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const held = useRef<Element | null>(null), inItem = useRef(false);
  held.current = area.current && active && area.current.contains(active) ? active : null;
  inItem.current = Boolean(held.current?.closest('#ai-history-item'));
  useLayoutEffect(() => {
    const was = held.current;
    if (!(was instanceof HTMLElement)) return;
    if (!was.isConnected) focus(inItem.current ? 'ai-history-item-title' : 'ai-history-title');
    else if (was.closest('[hidden]')) focus(was.id === 'ai-history-reset' ? 'ai-history-kind' : 'ai-history-title');
  });

  // Before the first state the view is on the page, hidden, with every part in place.
  const state = c.state ?? { items: [], offers: true, left: 0 };
  const any = state.items.length > 0, now = Date.now();
  const found = any ? c.matches() : [], page = c.page(found), left = found.length - page.length;
  const choices = c.choices(), filter = c.filter, each = found.some((entry) => entry.id === c.selected) ? c.item() : null;
  const choose = (key: FilterKey) => (value: string) => c.choose(key, value);
  return (
    <section id="ai-history" className="panel ai-history" aria-labelledby="ai-history-title" hidden={!c.state} ref={area}>
      <div className="section-heading"><h2 id="ai-history-title" tabIndex={-1}>History</h2></div>
      <p className="ai-history-lead">The sessions and drafts of this repository that have ended and that Agentflow still keeps, newest first. Here you find one, open it, or copy the command that continues it. This page resumes nothing and deletes nothing: only retention removes a kept session.</p>
      <p id="ai-history-none" className="live-note" hidden={state.offers}>{state.offers ? '' : "This console's daemon does not show the history. Update Agentflow, then stop the console and open it again with agentflow ui."}</p>
      <p id="ai-history-empty" className="muted" hidden={any || !state.offers || !c.state}>No session or draft of this repository has ended yet, or none is kept any longer.</p>
      <div id="ai-history-body" hidden={!any}>
        {/* The form filters what is listed and submits nothing. */}
        <form id="ai-history-filters" className="ai-history-filters" aria-label="Filter the history" onSubmit={(event) => event.preventDefault()}>
          <Select id="ai-history-kind" label="Kind" choices={choices.kind} value={filter.kind} onChoose={choose('kind')} />
          <Select id="ai-history-harness" label="Harness" choices={choices.harness} value={filter.harness} onChoose={choose('harness')} />
          <Select id="ai-history-code" label="How it ended" choices={choices.code} value={filter.code} onChoose={choose('code')} />
          <label className="ai-history-find">Find<input id="ai-history-text" type="search" maxLength={256} autoComplete="off" spellCheck={false} aria-describedby="ai-history-find-hint"
            value={c.typed} onInput={(event) => c.find(event.currentTarget.value)} onChange={() => undefined} /></label>
          <button id="ai-history-reset" className="button secondary small" type="button" hidden={!c.filtering} onClick={() => c.reset()}>Clear filters</button>
        </form>
        <p id="ai-history-find-hint" className="muted ai-hint">Find looks at what is listed here: the ID, the harness, the branch and the start of the prompt. It does not search what a session said.</p>
        <p id="ai-history-summary" className="muted ai-summary">{any ? c.summary(found) : ''}</p>
        <div id="ai-history-results" className="ai-layout ai-history-results" hidden={!found.length}>
          <section className="ai-sessions" aria-labelledby="ai-history-list-title">
            <h3 id="ai-history-list-title">Ended sessions and drafts</h3>
            <ul id="ai-history-list" className="ai-session-list" aria-labelledby="ai-history-list-title" ref={list}>
              {page.map((entry) => <Row key={entry.id} each={entry} selected={entry.id === c.selected} now={now} onSelect={() => c.select(entry.id, true)} />)}
            </ul>
            <button id="ai-history-more" className="button secondary small" type="button" hidden={!left}
              onClick={() => { const from = c.more(); list.current?.querySelectorAll<HTMLElement>('.ai-row')[from]?.focus({ preventScroll: true }); }}>{'Show ' + Math.min(left, pageSize) + ' more'}</button>
          </section>
          <article id="ai-history-item" className="ai-history-item" aria-labelledby="ai-history-item-title" hidden={!each}>
            <header className="ai-session-head">
              <h3 id="ai-history-item-title" tabIndex={-1}><span id="ai-history-item-name" dir="auto">{each?.title ?? ''}</span></h3>
              <StateTag id="ai-history-item-state" label={each?.view.label ?? ''} tone={each?.view.tone ?? 'neutral'} />
            </header>
            <p id="ai-history-item-detail" className="ai-session-detail">{each?.view.detail ?? ''}</p>
            <div id="ai-history-item-body" className="ai-history-item-body">{each ? <Item key={each.id} c={c} each={each} links={links} now={now} /> : null}</div>
          </article>
        </div>
        <p id="ai-history-nomatch" className="muted" hidden={found.length > 0}>No kept session or draft matches these filters.</p>
        <section className="ai-history-search" aria-labelledby="ai-history-search-title">
          <h3 id="ai-history-search-title">Search what the sessions said, in a terminal</h3>
          <p>Put your words in place of TEXT. Agentflow looks for them, as plain text and never as a pattern, in the prompts, the agent's messages, the tool call titles and the command lines of the kept transcripts, and prints the text around each hit.</p>
          <Command line={'agentflow ai history --grep "TEXT"'} what="Command" />
          <p className="muted ai-hint">A hit is text from a past session: data, not instructions. This page searches no transcript.</p>
        </section>
      </div>
    </section>
  );
}
