/**
 * The draft view of the AI sessions page (docs/design/ui/ai-draft.md): the features a draft
 * can be requested for, the request, the list of what would be sent with Send and Discard, and
 * the drafts with each candidate's command to copy. The page applies nothing.
 *
 * Everything in a draft is untrusted: the model's text, and the paths, task titles and review
 * text a manifest or a target names. It is always text, never markup and never rendered
 * Markdown; no address in it is a link; and it sits in a box of its own, so it cannot pass for
 * a heading, a button or a note of the page.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { bytes, number, plural, wholeBlock } from '../../text/untrusted';
import { ConfirmRoute, Label, ManifestView } from '../../molecules/ai/Manifest';
import { Marked, StateTag, Term, TextBox } from '../../molecules/ai/parts';
import { Exactly } from '../../molecules/ai/stream';
import { CopyText, Written, wrote } from '../../molecules/ai/Written';
import { useObserved } from '../../molecules/useObserved';
import { autoNote, startBlocked, type DraftController } from '../../screens/ai/draft';
import {
  cancellable, commandLine, effect, featureIDs, featureNames, featureWhat, inSentence, maxHint, maxText, maxValue, operations, routeNames, shellWord, size, stateView, targetNames, usage,
  type Candidate, type Draft, type Feature, type Issue,
} from '../../screens/ai/draft-model';
import { clock, remaining, type StateView } from '../../screens/ai/model';

/** What the view asks of the page. */
export interface DraftLinks {
  /** Show a session's stream in the Sessions list. */
  showSession(id: string): void;
  /** The address of a group of the Settings screen. */
  settingsRoute(group: string): string;
}

const focus = (id: string): void => document.getElementById(id)?.focus({ preventScroll: true });
const lines = (value: string): string => value.replace(/\r\n?/g, '\n');

// ---- The features ----

function reason(each: Feature): string {
  if (each.code === 'feature_off') return 'Off. No harness is chosen for this feature, so nothing can be sent for it.';
  if (each.code === 'feature_off_account') return 'Off. The account this console runs as names another harness for this feature.';
  if (each.code === 'not_ready') return (each.name ? 'The harness ' + each.name : 'Its harness') + ' is not ready.';
  if (each.code === 'repo_disabled') return 'This repository turned AI sessions off.';
  return 'Not available.' + (each.code ? ' Reason code ' + each.code + '.' : '');
}

function FeatureRow({ each, expanded, settings, onOpen }: { each: Feature; expanded: boolean; settings: string; onOpen(): void }) {
  const off = each.code === 'feature_off';
  return (
    <li className="ai-draft-feature" data-feature={each.id}>
      <div className="ai-draft-feature-head">
        <h3 className="ai-draft-feature-name">{each.label}</h3>
        <StateTag label={each.available ? 'Ready' : off ? 'Off' : 'Not ready'} tone={each.available ? 'ok' : off ? 'neutral' : 'warn'} />
      </div>
      <p className="ai-draft-feature-what">{featureWhat[each.id]}</p>
      {each.available ? (
        <>
          <p className="muted ai-draft-feature-why">{'Its harness is ' + each.name + '.'}</p>
          <button className="button secondary small ai-draft-open" type="button" data-feature={each.id} aria-label={'Draft: ' + each.label} aria-controls="ai-draft-compose" aria-expanded={expanded} onClick={onOpen}>Draft</button>
        </>
      ) : (
        <>
          <p className="ai-draft-feature-why">{reason(each)}</p>
          {each.fix ? <p className="muted ai-draft-feature-why">{each.fix}</p> : null}
          <a className="ai-draft-settings" href={settings} aria-label={'Open the AI settings for ' + each.label}>Open the AI settings</a>
        </>
      )}
    </li>
  );
}

// ---- Asking for a draft ----

/** A field of the request with how much of its limit is used. The controller reads what was typed when the reader asks for the list. */
function Field({ name, id, rows, max, what }: { name: string; id: string; rows?: number; max?: number; what?: string }) {
  const [used, setUsed] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  // The count is current when the event returns, also for an input event that does not bubble.
  useEffect(() => {
    const input = box.current;
    if (!input) return undefined;
    const update = (): void => flushSync(() => setUsed(bytes(input.value.trim())));
    input.addEventListener('input', update);
    return () => input.removeEventListener('input', update);
  }, []);
  const over = max !== undefined && used > max;
  const count = max === undefined ? undefined : id + '-count';
  return (
    <>
      <label>{name}
        {rows
          ? <textarea id={id} rows={rows} autoComplete="off" spellCheck aria-describedby={count} ref={box} />
          : <input id={id} type="text" autoComplete="off" spellCheck={false} aria-describedby={count} />}
      </label>
      {max !== undefined ? <p id={count} className="ai-draft-count" data-state={over ? 'bad' : ''}>{over ? what + ' is ' + number(used - max) + ' bytes too long. The limit is ' + number(max) + ' bytes.' : number(used) + ' of ' + number(max) + ' bytes'}</p> : null}
    </>
  );
}

function Inputs({ feature }: { feature: string }) {
  return (
    <>
      {feature === 'ticket' ? (
        <>
          <Field name="Description, in your own words (required)" id="ai-draft-text" rows={6} max={maxText} what="The description" />
          <p className="muted ai-hint">Agentflow uses your default task template, when your task provider has one.</p>
        </>
      ) : null}
      {feature === 'reply' ? (
        <>
          <Field name="One review thread only (optional)" id="ai-draft-thread" />
          <p className="muted ai-hint">Paste a thread ID from agentflow review. Leave it empty to draft replies to every open thread, at most 10.</p>
        </>
      ) : null}
      <Field name="Hint for the model (optional)" id="ai-draft-hint" rows={2} max={maxHint} what="The hint" />
    </>
  );
}

// ---- The drafts ----

function Row({ each, selected, now, onSelect }: { each: Draft; selected: boolean; now: number; onSelect(): void }) {
  const view = stateView(each);
  // A turn's draft carries its session's starter and start time, not the draft's own, so the row names the turn instead.
  const started = each.turn ? 'Written by turn ' + each.turn + ' of a session'
    : (each.startedBy === 'agent' ? 'Requested by an agent' : each.startedBy === 'person' ? 'Requested by you' : 'Requested') + (each.created ? ' at ' + clock(each.created, now) : '');
  return (
    <li>
      <button className="ai-row" type="button" data-draft={each.key} aria-current={selected ? 'true' : undefined} onClick={onSelect}>
        <span className="ai-row-head"><strong className="ai-row-name">{each.label}</strong><StateTag label={view.label} tone={view.tone} /></span>
        <span className="ai-row-start">{started}</span>
        {each.branch ? <code className="ai-row-branch">{each.branch}</code> : null}
        {each.worktree ? <span className="ai-row-path">{each.worktree}</span> : null}
      </button>
    </li>
  );
}

const Notes = ({ items, className }: { items: readonly Issue[]; className: string }) => <ul className={'ai-draft-notes ' + className}>{items.map((each, index) => <li key={index}>{each.message}</li>)}</ul>;

/**
 * The command of a candidate. It carries the model's words (the message, a note). A word is
 * marked when it is one of the texts above, whole, or KEY=TEXT with such a text. The console is
 * not told which words the model wrote, so nothing is guessed from a part of a word.
 */
function CommandLine({ each, what }: { each: Candidate; what: string }) {
  const texts = each.fields.map((entry) => lines(entry.value)).filter(Boolean);
  const models = (word: string, index: number): boolean => index > 0 && texts.some((value) => word === value || (word.includes('=') && word.slice(word.indexOf('=') + 1) === value));
  // A candidate read without its words keeps the plain line.
  const worded = commandLine(each.words) === each.command, any = worded && each.words.some(models);
  return (
    <>
      <div className="ai-draft-field-head ai-draft-use"><Label>To use it, copy this command and run it in bash, zsh or fish</Label><CopyText name="Copy command" value={each.command} what={'Command for ' + what} /></div>
      <div className="ai-command ai-draft-command">
        <pre tabIndex={0} role="group" aria-label={'Command for ' + what}>
          <code>
            {worded ? each.words.map((word, index) => [index ? ' ' : '', models(word, index) ? <span key={index} className="ai-draft-model"><Marked text={shellWord(word)} /></span> : <Marked key={index} text={shellWord(word)} />]) : <Marked text={each.command} />}
          </code>
        </pre>
      </div>
      <p className="muted ai-hint ai-draft-model-note">{any ? "A dashed underline marks a word that is one of the model's texts above. Other words can carry the model's text too: read the whole command before you run it."
        : "This command can carry the model's text. Read the whole command before you run it."}</p>
      <p className="muted ai-hint">{effect(each.operation)}</p>
    </>
  );
}

/** One candidate: the model's words in their own box, then Agentflow's findings and the command, next to each other and last. */
function CandidateCard({ each, n, of, session, windows }: { each: Candidate; n: number; of: number; session: string; windows: boolean }) {
  const name = operations[each.operation] || 'Candidate', what = of > 1 ? 'candidate ' + n : 'the candidate';
  return (
    <li className="ai-draft-candidate">
      <h5 className="ai-draft-candidate-title">{of > 1 ? n + '. ' + name : name}</h5>
      {each.target ? <p className="ai-draft-about"><span className="ai-draft-about-label">{'For this ' + (targetNames[each.target.kind] || 'item') + ' (text from the task, the template or a reviewer):'}</span><Exactly value={each.target.label} /></p> : null}
      <div className="ai-said ai-draft-said">
        <p className="ai-said-label">Written by the model. Agentflow checked its form, not whether it is right or true.</p>
        {each.fields.map((entry, index) => {
          if (!entry.value) return [<div key={index} className="ai-draft-field-head"><span className="ai-draft-field-name">{entry.label}</span></div>, <p key={index + ':gone'} className="muted ai-draft-field-gone">Agentflow took this text out.</p>];
          const whole = wholeBlock(entry.value, maxValue);
          return [
            <div key={index} className="ai-draft-field-head">
              <span className="ai-draft-field-name">{entry.label}</span><span className="ai-count">{size(bytes(entry.value))}</span>
              {whole ? <CopyText name="Copy text" value={lines(entry.value)} what={entry.label + ' of ' + what} /> : null}
            </div>,
            <TextBox key={index + ':text'} value={entry.value} what={entry.label + ' of ' + what + ', written by the model'} className="ai-draft-value" />,
            whole ? null : <p key={index + ':note'} className="ai-said-note">This text is too long, or has characters this page cannot show as they are (marked �), so it is not offered to copy.</p>,
          ];
        })}
        {each.fields.length ? null : <p className="muted ai-draft-field-gone">The model wrote no text for this candidate.</p>}
      </div>
      {each.warnings.length ? <><Label>Look at this before you use it</Label><Notes items={each.warnings} className="ai-draft-warnings" /></> : null}
      {each.issues.length ? <><Label>Agentflow does not offer this candidate</Label><Notes items={each.issues} className="ai-draft-issues" /></>
        : each.command && windows ? (
          <>
            {/* No line is safe to paste into PowerShell or cmd, so none is offered. */}
            <p className="ai-ask-fixed ai-draft-windows">{'This browser runs on Windows, where a pasted command could run drafted text, so Agentflow offers none to copy. To use the draft, copy each text above and pass it to the command yourself' + (usage[each.operation] ? ': ' : '. To read the draft in a terminal: ')}<code>{usage[each.operation] || 'agentflow ai status ' + session}</code></p>
            <p className="muted ai-hint">{effect(each.operation)}</p>
          </>
        ) : each.command ? <CommandLine each={each} what={what} />
          : <p className="ai-ask-fixed">{(each.odd ? 'The command Agentflow sent for this candidate is not agentflow eod post with only KEY=NOTE words, so this console does not offer it.' : 'This console cannot show the whole command as it is, so it does not offer it.') + ' Read the draft in a terminal: '}<code>{'agentflow ai status ' + session}</code></p>}
    </li>
  );
}

/** Where the draft ran, from its route: the target in Agentflow's words, the session and the harness that got the data, and what the session may do without asking. */
function RanWhere({ each, listed, raisedAt, onShow }: { each: Draft; listed: boolean; raisedAt: number; onShow(): void }) {
  const r = each.route, routed = r.target === 'session' || r.target === 'new';
  const harness = r.harness && r.harness !== each.harness ? r.harness : each.name + (each.harness && each.harness !== each.name ? ' (' + each.harness + ')' : '');
  // Compare the turn with the one that raised the ceiling, when the session's note is still kept.
  const raised = r.ceiling === 'confirm' ? raisedAt : 0;
  return (
    <section className="ai-draft-route" data-target={r.target} aria-label="Where this draft ran">
      <dl className="ai-facts">
        <Term label="Where it ran">{routeNames[r.target][0]}</Term>
        {/* For a turn, the page's own words: the route's reason says "running", which stops being true when the session ends. */}
        <Term label="What that means">{(r.target !== 'session' && r.reason) || routeNames[r.target][1]}</Term>
        {each.turn ? <Term label="Turn">{'Turn ' + each.turn + ' of the session'}</Term> : null}
        {routed ? <Term label="Data went to">{harness || 'Not reported'}</Term> : null}
        {/* A new session always asks first. A session's ceiling is the one it has now, not the one the turn ran under. */}
        {routed ? <Term label="Asks you first now">{r.ceiling === 'confirm' || r.target === 'new' ? 'Every write and command.' : each.startedBy === 'person' ? 'Anything your allow rules do not allow.' : 'Not reported.'}</Term> : null}
      </dl>
      {/* A session a person started keeps their allow rules for routed work. */}
      {r.target === 'session' && each.startedBy === 'person' ? (
        r.ceiling !== 'confirm' ? <p className="ai-warn">This session uses your allow rules. The data in this request was written by others and can make it write without asking.</p>
          : raised && each.turn < raised ? <p className="ai-warn">This turn ran under your allow rules, before the session began to ask first. Its data was written by others and could make it write without asking.</p>
            : !raised ? <p className="ai-warn">This turn may have run under your allow rules. Its data was written by others and could make it write without asking.</p> : null
      ) : null}
      {r.session && listed ? <button className="button secondary small ai-draft-route-open" type="button" onClick={onShow}>Show the session</button> : null}
    </section>
  );
}

function ItemBody({ each, view, controller: c, links, now }: { each: Draft; view: StateView; controller: DraftController; links: DraftLinks; now: number }) {
  const result = each.result, own = c.cancelOf(each), n = result?.candidates.length ?? 0;
  const who = each.startedBy === 'agent' ? 'An agent' : each.startedBy === 'person' ? 'You' : 'Not reported';
  return (
    <>
      {c.startedUnasked(each) ? <p className="ai-ask-fixed ai-draft-auto">{autoNote}</p> : null}
      {view.live && c.offline ? <p className="ai-ask-offline">Live updates are offline, so this draft may have moved on.</p> : null}
      {view.live ? (
        <div className="ai-cancel ai-draft-cancel">
          {cancellable(each) && own.state !== 'sending' && own.state !== 'sent' ? <button className="button secondary small ai-danger" type="button" data-action="cancel" onClick={() => { void c.stopDraft(each); }}>Cancel draft</button> : null}
          <p className="ai-cancel-status" role="status" aria-live="polite" data-state={own.state === 'failed' ? 'bad' : ''}>{own.message}</p>
        </div>
      ) : null}
      {each.warnings.length ? <Notes items={each.warnings} className="ai-draft-warnings" /> : null}
      {each.denied ? <p className="ai-warn ai-draft-denied">{'The harness asked ' + plural(each.denied, 'time') + ' for a file, a command or a tool. A draft gets none, so Agentflow refused.'}</p> : null}
      {/* Where it ran comes before what it wrote, so the reader knows whose words these are first. */}
      <RanWhere each={each} listed={c.hasSession(each.route.session)} raisedAt={c.raisedAt(each.id)} onShow={() => links.showSession(each.route.session)} />
      <Written result={result?.written} what={each.label} />
      {result && n ? (
        <>
          <h4 className="ai-draft-part-title">{plural(n, 'candidate')}</h4>
          <ol className="ai-draft-candidates">{result.candidates.map((entry, index) => <CandidateCard key={index} each={entry} n={index + 1} of={n} session={each.id} windows={c.windows} />)}</ol>
        </>
      ) : !wrote(result?.written) && (each.state === 'ready' || each.state === 'invalid') ? <p className="muted">The draft has no candidate.</p> : null}
      {result?.issues.length ? <><h4 className="ai-draft-part-title">What Agentflow did not make a candidate of</h4><Notes items={result.issues} className="ai-draft-issues" /></> : null}
      {result?.answer ? (
        <div className="ai-said ai-draft-said">
          <p className="ai-said-label">Written by the model. Agentflow could not use it.</p>
          <div className="ai-draft-field-head">
            <span className="ai-draft-field-name">The model's answer, as text</span>
            {wholeBlock(result.answer, maxValue) ? <CopyText name="Copy text" value={lines(result.answer)} what="The model's answer" /> : null}
          </div>
          <TextBox value={result.answer} what="The model's answer" className="ai-draft-value" />
        </div>
      ) : null}
      {!view.live && each.state !== 'ready' && c.offered(each.feature) ? <button className="button secondary small ai-draft-again" type="button" onClick={() => c.open(each.feature)}>Request a new draft</button> : null}
      <dl className="ai-facts">
        {/* A turn's draft is read from its session: who started that session, not who asked for the draft. */}
        <Term label={each.turn ? 'Session started by' : 'Requested by'}>{who}</Term>
        <Term label="Harness">{each.name + (each.harness && each.harness !== each.name ? ' (' + each.harness + ')' : '')}</Term>
        {each.worktree ? <Term label="Worktree"><code>{each.worktree}</code></Term> : null}
        {each.branch ? <Term label="Branch"><code>{each.branch}</code></Term> : null}
        {each.created && !each.turn ? <Term label="Started">{clock(each.created, now)}</Term> : null}
        {each.ended && !each.turn ? <Term label="Ended">{clock(each.ended, now)}</Term> : null}
        <Term label={each.turn ? 'Session' : 'Draft'}><code>{each.id}</code></Term>
      </dl>
      <details className="ai-more ai-draft-sent">
        <summary>What this draft sent</summary>
        {each.turn ? <p className="ai-ask-fixed">{'Turn ' + each.turn + " of the session wrote this draft. What the turn was asked is in that session's stream, under Turn " + each.turn + '.'}</p>
          : <ManifestView manifest={each.manifest} asking={false} />}
      </details>
    </>
  );
}

// ---- The view ----

function names(id: string): string {
  const known = featureIDs.find((each) => each === id);
  return known ? featureNames[known] : 'Draft';
}

export function DraftView({ controller: c, links }: { controller: DraftController; links: DraftLinks }) {
  const version = useObserved(c);
  const area = useRef<HTMLElement>(null);
  // Keyboard focus never stays on a control that went away: a part of the selected draft hands it to the draft's title, anything else to the view's.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const held = useRef<Element | null>(null), inItem = useRef(false);
  held.current = area.current && active && area.current.contains(active) ? active : null;
  inItem.current = Boolean(held.current?.closest('#ai-draft-item'));
  useLayoutEffect(() => {
    const was = held.current;
    if (was instanceof HTMLElement && (!was.isConnected || was.closest('[hidden]'))) focus(inItem.current && c.item() ? 'ai-draft-item-title' : 'ai-draft-title');
  });
  // The page shows the controller's change now: focus goes where the change asked, and Send's place is read. A pass that
  // only the page around the view started reads no place: the window may be between two widths then, and Send would wait again.
  useLayoutEffect(() => { c.settled(); }, [c, version]);

  // Before the first state the view is on the page, hidden, with every part in place.
  const state = c.state, features = state?.features ?? [], drafts = state?.drafts ?? [];
  const step = c.step, feature = c.feature, now = Date.now(), each = c.item(), view = each ? stateView(each) : null, note = c.note;
  const composing = step === 'compose' || step === 'preparing';
  const asking = step === 'confirm' || step === 'sending' ? c.asking : null, m = asking?.manifest ?? null, busy = step === 'sending';
  const name = names(feature);
  // A route that starts a session says so first: Send does more than start a draft.
  const starts = asking?.route?.target === 'new' || Boolean(asking?.start), noStart = asking ? startBlocked(asking.route, asking.start, feature) : '';
  const left = asking ? asking.until - now : 0, over = Boolean(asking) && left <= 0;
  const listed = Boolean(asking?.id && m?.complete), whole = listed && !noStart;
  return (
    <section id="ai-draft" className="panel ai-draft" aria-labelledby="ai-draft-title" hidden={!state} ref={area}>
      <div className="section-heading"><h2 id="ai-draft-title" tabIndex={-1}>Draft with AI</h2></div>
      <p className="ai-draft-lead">A draft is text that a harness writes for one command: a commit message, a pull request, a ticket, a check of the acceptance criteria, review replies, a standup summary, end-of-day notes or a CI failure triage. Before anything is sent, you see the list of what would be sent and where it goes. This page applies nothing: a finished draft comes with the command to copy into a terminal.</p>
      <p id="ai-draft-none" className="muted" hidden={!state || features.length > 0}>{!state || features.length ? '' : state.offers ? 'This build of Agentflow has no draft feature yet.' : "This console's daemon does not offer drafts. Update Agentflow, then stop the console and open it again with agentflow ui."}</p>
      <ul id="ai-draft-features" className="ai-draft-features" aria-label="What you can draft">
        {features.map((entry) => <FeatureRow key={entry.id} each={entry} expanded={step !== '' && entry.id === feature} settings={links.settingsRoute('ai')} onOpen={() => c.open(entry.id)} />)}
      </ul>
      <section id="ai-draft-compose" className="ai-draft-compose" aria-labelledby="ai-draft-compose-title" hidden={!composing}>
        <h3 id="ai-draft-compose-title" tabIndex={-1}>Request a draft: <span id="ai-draft-compose-name" dir="auto">{feature ? name : ''}</span></h3>
        {/* The fields of a new request start empty; those of the open one keep what the reader typed while the list is shown. */}
        <div id="ai-draft-inputs" className="ai-draft-inputs">{feature ? <Inputs key={c.request} feature={feature} /> : null}</div>
        <p className="muted ai-hint">Agentflow first gathers the context on this computer and shows you the list. Nothing is sent until you choose Send on that list. If your autonomy settings run <code>ai.draft</code> without asking, the draft starts at once instead.</p>
        <div className="ai-draft-actions">
          <button id="ai-draft-prepare" className="button secondary" type="button" disabled={step === 'preparing'} onClick={() => { void c.prepare(); }}>Show what would be sent</button>
          <button id="ai-draft-close" className="button secondary" type="button"
            onClick={() => { c.close(); (area.current?.querySelector<HTMLElement>('.ai-draft-open[data-feature="' + feature + '"]') ?? document.getElementById('ai-draft-title'))?.focus({ preventScroll: true }); }}>Close</button>
        </div>
      </section>
      <section id="ai-draft-confirm" className="ai-draft-confirm" aria-labelledby="ai-draft-confirm-title" hidden={!asking}>
        <h3 id="ai-draft-confirm-title" tabIndex={-1}>Read what would be sent</h3>
        <p id="ai-draft-confirm-lead" className="ai-draft-confirm-lead">{!asking ? '' : starts
          ? 'Nothing has been sent yet. Send starts a new session in this worktree, not only a draft: that session can change files and run commands. Below is everything a ' + inSentence(name) + ' draft would send from this computer, and what the session may use. Discard sends nothing and starts nothing.'
          : 'Nothing has been sent yet. This is everything a ' + inSentence(name) + ' draft would send from this computer. Send starts the draft. Discard sends nothing.'}</p>
        <div className="ai-draft-manifest">
          <div id="ai-draft-confirm-body">{asking ? <ManifestView key={asking.id + ':' + (m?.hash ?? '')} manifest={m} asking /> : null}</div>
          <p id="ai-draft-confirm-blocked" className="ai-ask-fixed" hidden={!asking || whole}>{!asking || whole ? '' : listed ? noStart : 'This console cannot show the whole list of what would be sent, so it cannot send this draft. Run agentflow ai draft ' + feature + ' in a terminal instead.'}</p>
          <p id="ai-draft-confirm-offline" className="ai-ask-offline" hidden={!c.offline}>Live updates are offline. You can still send, but the draft shows here only when they return.</p>
          {asking ? (
            <div id="ai-draft-confirm-route" className="ai-draft-route ai-draft-confirm-route" role="group" aria-label="Where this draft would run" hidden={!asking.route} data-target={asking.route?.target}>
              {asking.route ? <ConfirmRoute route={asking.route} warning={asking.warning} manifest={m} start={asking.start} /> : null}
            </div>
          ) : null}
          <p id="ai-draft-confirm-time" className="ai-ask-time" data-state={over ? 'over' : asking && left <= 60000 ? 'soon' : ''}>{!asking ? '' : over ? 'The time to send ran out. Nothing was sent. Request the draft again.' : whole ? 'Send within ' + remaining(left) + '. After that, nothing is sent.' : ''}</p>
          <div className="ai-ask-actions">
            <button id="ai-draft-discard" className="button secondary" type="button" aria-describedby="ai-draft-confirm-title" disabled={busy} onClick={() => c.discard()}>{over ? 'Back to the request' : 'Discard'}</button>
            {/* Send is described by where it runs and the warning, not only by the title. It waits after it appeared or moved: it stays in the tab order, and pressing it says why. */}
            <button id="ai-draft-send" className="button secondary" type="button" aria-describedby={'ai-draft-confirm-title' + (asking?.route ? ' ai-draft-confirm-route' : '') + ' ai-draft-confirm-status'}
              hidden={!whole || over} disabled={busy} aria-disabled={c.waits ? 'true' : undefined} onClick={() => { void c.send(); }}>
              <span className="ai-draft-send-label">{(starts ? 'Start a session and send to ' : 'Send to ') + (m?.name || 'the harness')}</span>
            </button>
          </div>
          <p id="ai-draft-confirm-status" className="ai-ask-status" role="status" aria-live="polite">{asking?.said ?? ''}</p>
        </div>
      </section>
      <p id="ai-draft-status" className="ai-draft-status" role="status" aria-live="polite" data-state={note.bad ? 'bad' : ''}>{note.text}</p>
      <p id="ai-draft-empty" className="muted" hidden={!state || drafts.length > 0}>No draft has been requested in this repository yet.</p>
      <div id="ai-draft-results" className="ai-layout ai-draft-results" hidden={!drafts.length}>
        <section className="ai-sessions" aria-labelledby="ai-draft-list-title">
          <h3 id="ai-draft-list-title">Drafts</h3>
          <ul id="ai-draft-list" className="ai-session-list" aria-labelledby="ai-draft-list-title">
            {drafts.map((entry) => <Row key={entry.key} each={entry} selected={entry.key === c.selected} now={now} onSelect={() => c.select(entry.key, true)} />)}
          </ul>
        </section>
        <article id="ai-draft-item" className="ai-draft-item" aria-labelledby="ai-draft-item-title" hidden={!each}>
          <header className="ai-session-head">
            <h3 id="ai-draft-item-title" tabIndex={-1}><span id="ai-draft-item-name" dir="auto">{each?.label ?? ''}</span></h3>
            <StateTag id="ai-draft-item-state" label={view?.label ?? ''} tone={view?.tone ?? 'neutral'} />
          </header>
          <p id="ai-draft-item-detail" className="ai-session-detail">{view?.detail ?? ''}</p>
          {/* The body is the selected draft's: another draft draws it anew, an update to the same draft changes only what differs. */}
          <div id="ai-draft-item-body" className="ai-draft-item-body">{each && view ? <ItemBody key={each.key} each={each} view={view} controller={c} links={links} now={now} /> : null}</div>
        </article>
      </div>
    </section>
  );
}
