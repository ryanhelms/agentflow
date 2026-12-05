/**
 * What a draft sends and where it runs, in Agentflow's words: the manifest, the route and, for
 * a route that starts a session, that session's plan. The paths, task titles and review text
 * they name are untrusted: always text, with each hidden character drawn as a mark.
 */
import { Fragment, useEffect, useState } from 'react';
import { number, plural } from '../../text/untrusted';
import { duration, maxSent, size, targetNames, type Manifest, type ManifestPart, type Plan, type Route, type RouteTarget } from '../../screens/ai/draft-model';
import { Term, TextBox } from './parts';
import { Exactly } from './stream';

/** A list of files left out scrolls at 38 rem and wider. Only then is it a stop for the Tab key. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 38rem)').matches);
  useEffect(() => {
    const query = matchMedia('(max-width: 38rem)'), update = (): void => setNarrow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return narrow;
}

export const Label = ({ children }: { children: string }) => <p className="ai-ask-label">{children}</p>;

/** The files left out of a part, in a row of their own, as wide as the table. */
function LeftOut({ part, narrow }: { part: ManifestPart; narrow: boolean }) {
  // The list takes focus where it scrolls, so the keyboard can scroll it: with more than five files, and not below 38 rem.
  const long = part.excluded.length > 5, name = 'Files left out of ' + part.label, stop = long && !narrow;
  return (
    <tr>
      <td colSpan={3} className="ai-draft-part-left">
        <p className="ai-draft-part-note">{'Left out of ' + part.label + ', content not sent (' + plural(part.excluded.length + part.more, 'file') + '):'}</p>
        <ul className="ai-draft-excluded" data-label={name} data-long={String(long)} tabIndex={stop ? 0 : undefined} aria-label={stop ? name : undefined}>
          {part.excluded.map((entry, index) => <li key={index}><Exactly value={entry.path} /><span className="ai-draft-reason">{entry.reason}</span></li>)}
          {part.more ? <li className="muted">{'and ' + plural(part.more, 'more file')}</li> : null}
        </ul>
      </td>
    </tr>
  );
}

/** The manifest. asking is true before the reader decides, false for a draft that was sent. */
export function ManifestView({ manifest: m, asking }: { manifest: Manifest | null; asking: boolean }) {
  const narrow = useNarrow();
  if (!m) return <p className="ai-ask-fixed">{asking ? 'Agentflow did not say what this draft would send.' : 'Agentflow did not keep the list of what this draft sent.'}</p>;
  // What was held back comes before the list, so it is read first.
  const excluded = m.parts.reduce((sum, part) => sum + part.excluded.length + part.more, 0);
  const redacted = m.parts.reduce((sum, part) => sum + part.redacted, 0);
  const cut = m.parts.filter((part) => part.cut).length;
  const held = [
    excluded ? plural(excluded, 'file is', 'files are') + ' left out: the path is sent, the content is not.' : '',
    redacted ? plural(redacted, 'value that looks like a token is', 'values that look like tokens are') + ' replaced with [redacted].' : '',
    cut ? plural(cut, 'part is', 'parts are') + ' cut to fit.' : '',
  ].filter(Boolean);
  return (
    <>
      <Label>{asking ? 'Where it goes' : 'Where it went'}</Label>
      <dl className="ai-ask-facts">
        <Term label="Harness">{m.name + (m.harness && m.harness !== m.name ? ' (' + m.harness + ')' : '') + (m.version ? ', version ' + m.version : '')}</Term>
        {m.path ? <Term label="Program"><Exactly value={m.path} /></Term> : null}
        <Term label="After that">The harness passes it to its model provider. The provider and the harness may keep it, under their own terms.</Term>
        {m.worktree ? <Term label="Worktree"><Exactly value={m.worktree} /></Term> : null}
        {m.branch ? <Term label="Branch"><Exactly value={m.branch} /></Term> : null}
        {m.limit ? <Term label="Time limit">{'Agentflow stops the draft after ' + duration(m.limit) + '.'}</Term> : null}
        {asking ? <Term label="If it changes">If any part changes before you choose Send, Agentflow sends nothing and you request the draft again.</Term> : null}
      </dl>
      {held.length ? <p className="ai-ask-warn ai-draft-held">{held.join(' ')}</p> : <p className="muted ai-draft-held">Nothing is left out, cut or replaced.</p>}
      <table className="ai-draft-parts">
        <caption>{(asking ? 'What would be sent: ' : 'What was sent: ') + plural(m.parts.length, 'part') + ', ' + size(m.bytes) + " with Agentflow's instructions"}</caption>
        <thead><tr><th scope="col">Part</th><th scope="col">From</th><th scope="col">Size</th></tr></thead>
        <tbody>
          {m.parts.map((part, index) => (
            <Fragment key={index}>
              <tr>
                <th scope="row" className="ai-draft-part">
                  <span className="ai-draft-part-name">{part.label}</span>
                  {part.cut ? <p className="ai-draft-part-note">{'Cut to fit: ' + size(part.bytes) + ' of ' + size(part.original) + ' is sent.'}</p> : null}
                  {part.redacted ? <p className="ai-draft-part-note">{plural(part.redacted, 'value') + ' that ' + (part.redacted === 1 ? 'looks' : 'look') + ' like a token ' + (part.redacted === 1 ? 'is' : 'are') + ' replaced with [redacted].'}</p> : null}
                </th>
                <td>{part.source}</td>
                <td className="ai-draft-size">{size(part.bytes)}</td>
              </tr>
              {part.excluded.length ? <LeftOut part={part} narrow={narrow} /> : null}
            </Fragment>
          ))}
        </tbody>
      </table>
      {/* The list names the parts; it does not show their text. Before Send the page says where to read it. */}
      {asking ? <p className="muted ai-hint ai-draft-read">This list shows each part, where it is from and its size, not its text. To read a part's text before you send, read it at its source: your own git diff, git log and files for a part from git, the pull request or its checks for a part from GitHub. A part from you is what you typed above.</p> : null}
      {m.targets.length ? (
        <div className="ai-said ai-draft-targets">
          <p className="ai-said-label">{(asking ? 'The model is asked about ' : 'The model was asked about ') + plural(m.targets.length, 'item') + '. Their names are text from the task, the template or reviewers; Agentflow did not check it.'}</p>
          <ol className="ai-draft-target-list">
            {m.targets.map((each, index) => <li key={index} value={each.index || 1}><span className="ai-draft-reason">{(targetNames[each.kind] || 'item') + (each.done ? ', already ticked' : '')}</span><Exactly value={each.label} /></li>)}
          </ol>
        </div>
      ) : null}
      {m.hint ? <><Label>Your hint, as it is sent</Label><TextBox value={m.hint} what="Your hint" className="ai-draft-own" max={maxSent} /></> : null}
      {m.text ? <><Label>Your description, as it is sent</Label><TextBox value={m.text} what="Your description" className="ai-draft-own ai-draft-own-long" max={maxSent} /></> : null}
      {m.never.length ? (
        <details className="ai-more ai-draft-never">
          <summary>Never sent, by any draft</summary>
          <ul className="ai-draft-never-list">{m.never.map((each, index) => <li key={index}>{each}</li>)}</ul>
        </details>
      ) : null}
      {m.hash ? (
        <details className="ai-more">
          <summary>Prompt fingerprint</summary>
          <p className="muted ai-hint">{'SHA-256 of the prompt, ' + number(m.bytes) + ' bytes. Agentflow sends only the prompt with this fingerprint.'}</p>
          <Exactly value={m.hash} />
        </details>
      ) : null}
    </>
  );
}

const homes: Record<string, string> = { real: 'Your own home folder, so the harness uses your sign-in.', isolated: 'A separate, empty home folder.' };

/** A long list scrolls, so it takes focus: the keyboard can reach every entry before Send. */
function Codes({ values, name }: { values: readonly string[]; name: string }) {
  return <ul className="ai-paths ai-draft-start-list" aria-label={name} tabIndex={0}>{values.map((value, index) => <li key={index}><Exactly value={value} /></li>)}</ul>;
}

/**
 * The session that Send starts, with the facts "agentflow ai draft" prints in a terminal before
 * it asks, and every other field of the plan.
 */
function StartView({ start }: { start: Plan }) {
  const one = start.files.length === 1;
  const limits = [start.maxDuration ? 'ends after ' + duration(start.maxDuration) : '', start.idle ? 'ends after ' + duration(start.idle) + ' without activity' : '', start.ask ? 'a question waits ' + duration(start.ask) + ' for your answer' : '',
    start.maxRunning ? 'at most ' + plural(start.maxRunning, 'session') + ' at a time' : ''].filter(Boolean);
  return (
    <>
      <h4 className="ai-draft-start-title">The session that Send starts</h4>
      {/* The warning comes first: these files can tell the harness what to do before it asks anything. */}
      {start.files.length ? (
        <div className="ai-warn ai-draft-start-files">
          <p>{'Warning: ' + (one ? 'this control file' : 'these control files') + ' changed. The harness loads ' + (one ? 'it' : 'them') + ' when it starts, before it asks you anything. Read ' + (one ? 'it' : 'them') + ' first.'}</p>
          <Codes values={start.files} name="Changed control files" />
        </div>
      ) : null}
      <dl className="ai-facts ai-draft-start">
        <Term label="Session">{start.ceiling === 'confirm' ? 'A new session in this worktree. Every write and command asks you.' : 'A new session in this worktree. The plan does not say that every write and command asks you.'}</Term>
        <Term label="Ceiling">{start.ceiling ? <Exactly value={start.ceiling} /> : 'Not reported'}</Term>
        <Term label="Program">{start.path ? <Exactly value={start.path} /> : 'Not reported'}</Term>
        <Term label="Arguments">{start.args.length ? <Codes values={start.args} name="Arguments" /> : 'None'}</Term>
        <Term label="Home">{homes[start.home] || (start.home ? <Exactly value={start.home} /> : 'Not reported')}</Term>
        <Term label="Variables">{start.env.length ? <Codes values={start.env} name="Variables the harness gets, by name" /> : 'None'}</Term>
        {start.credentials.length ? <Term label="Sign-in variables passed to the harness"><Codes values={start.credentials} name="Sign-in variables passed to the harness" /></Term> : null}
        <Term label="MCP">{start.mcp ? "Agentflow's read-only tools." : start.mcpSkipped ? <span className="ai-draft-start-mcp">None (<Exactly value={start.mcpSkipped} />)</span> : 'None.'}</Term>
        <Term label="Harness">{(start.name || start.harness || 'Not reported') + (start.harness && start.harness !== start.name ? ' (' + start.harness + ')' : '') + (start.version ? ', version ' + start.version : '')}</Term>
        {start.command ? <Term label="Configured command"><Exactly value={start.command} /></Term> : null}
        {start.identity ? <Term label="Identity"><Exactly value={start.identity} /></Term> : null}
        {start.worktree ? <Term label="Worktree"><Exactly value={start.worktree} /></Term> : null}
        {start.branch ? <Term label="Branch"><Exactly value={start.branch} /></Term> : null}
        <Term label="Started by">{(start.startedBy === 'person' ? 'You' : start.startedBy === 'agent' ? 'An agent' : start.startedBy || 'Not reported') + (start.surface ? ', from the ' + start.surface : '') + (start.client ? ' (' + start.client + ')' : '')}</Term>
        {limits.length ? <Term label="Limits">{limits.join('; ') + '.'}</Term> : null}
        <Term label="Runs">{start.detached ? 'In the background, after this page closes too.' : 'In the foreground.'}</Term>
        {start.resumes ? <Term label="Continues"><Exactly value={start.resumes} /></Term> : null}
        {start.other.map((entry, index) => <Term key={index} label={'Also in the plan: ' + entry.name}><Exactly value={entry.value} /></Term>)}
      </dl>
      {start.prompt ? <><Label>Start of the prompt (text from the request and the data it names)</Label><TextBox value={start.prompt} what="Start of the session's prompt" className="ai-draft-start-prompt" max={8192} /></> : null}
      {start.other.length ? <p className="ai-ask-fixed">This console does not know the fields marked "Also in the plan". Update Agentflow to read them in words.</p> : null}
    </>
  );
}

const confirmRouteNames: Record<RouteTarget, string> = { draft: 'A fresh draft session', session: "A turn of this worktree's session", new: 'A new session in this worktree', unknown: 'A place this console does not know' };

/** Where the draft would run, next to Send. */
export function ConfirmRoute({ route: r, warning, manifest: m, start }: { route: Route; warning: string; manifest: Manifest | null; start: Plan | null }) {
  // A new session's ceiling is the plan's: the page does not promise more than the plan says.
  const asks = r.target === 'new' && start && start.ceiling !== 'confirm' ? 'The plan does not say. Its ceiling is listed below.'
    : r.target === 'draft' ? 'Nothing to ask: a draft session gets no files, commands or tools.' : r.ceiling === 'confirm' || r.target === 'new' ? 'Every write and command.' : 'Anything your allow rules do not allow.';
  return (
    <>
      <dl className="ai-facts">
        <Term label="Where it will run">{confirmRouteNames[r.target]}</Term>
        <Term label="Data goes to">{m?.name || r.harness || 'Not reported'}</Term>
        <Term label="Asks you first">{asks}</Term>
        {r.reason ? <Term label="Why there">{r.reason}</Term> : null}
      </dl>
      {r.target === 'session' ? <p className="ai-ask-fixed">It waits for the session's current turn, so the draft can take as long as that turn. Cancel draft cannot stop it: only Cancel session on that session does.</p> : null}
      {warning ? <p className="ai-warn">{warning}</p> : null}
      {start ? <StartView start={start} /> : null}
    </>
  );
}
