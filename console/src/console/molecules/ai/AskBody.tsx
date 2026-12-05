/**
 * What a permission card says about its request, by the kind of request. A request Agentflow
 * performs itself (read a file, write a file, run a command) shows what Agentflow resolved, in
 * Agentflow's own words, next to the buttons, and the agent's wording apart from it. A request
 * about one of the harness's own tools shows only what the agent says: Agentflow cannot check it.
 */
import type { ReactNode } from 'react';
import { foreign, marksIn, number, program } from '../../text/untrusted';
import { askEffect, optionNames, reasonText, toolSays, type Ask } from '../../screens/ai/model';
import { Marked, Term } from './parts';
import { Exactly } from './stream';

/** What the body of a card is given. change is the box that shows a write's change, when the request has one. */
export interface AskBodyProps { ask: Ask; worktree: string; change: ReactNode }

/** The agent's words on a request. The reader decides on them, so they are shown whole and as they are: never cut, never folded away. */
const Quote = ({ value }: { value: string }) => <blockquote className="ai-quote"><Marked text={value} /></blockquote>;
const Codes = ({ values }: { values: readonly string[] }) => <ul className="ai-paths">{values.map((value, index) => <li key={index}><Exactly value={value} /></li>)}</ul>;

/** A path that is a link reaches another place than its name says. */
const moved = (ask: Ask, n: number): boolean => Boolean(ask.resolved[n]) && ask.resolved[n] !== ask.paths[n];
const LeadsTo = ({ to }: { to: string }) => <div className="ai-ask-leads"><p className="ai-ask-leads-label">This path is a link. It leads to another place:</p><Exactly value={to} /></div>;

/** What to look at twice: hidden characters the host marked, and letters that can pass for other letters. */
function Cautions({ ask }: { ask: Ask }) {
  const values = [...ask.paths, ...ask.resolved, ask.cwd, ask.line, ask.program, ...ask.env.flatMap((entry) => [entry.name, entry.value])];
  const marks = marksIn(values), odd = foreign(values.join(''));
  return (
    <>
      {marks.length ? (
        <p className="ai-ask-odd ai-ask-marks">Look closely: this request has hidden or unusual characters. Each one is shown as a mark like <span className="ai-mark">{'<' + (marks[0] ?? '').split(' ')[0] + '>'}</span>
          {' at the place where it is. They are part of the real ' + (ask.line ? 'command, program, folder or value' : 'path') + ': ' + marks.slice(0, 12).join(', ') + (marks.length > 12 ? ', and ' + (marks.length - 12) + ' more' : '') + '.'}</p>
      ) : null}
      {odd.length ? <p className="ai-ask-odd">{'Look closely: the ' + (ask.line ? 'command' : 'path') + ' has characters that are not plain English letters, digits or signs, and some look like other letters: ' + odd.join(', ') + '.'}</p> : null}
    </>
  );
}

/** The variables a command sets, each with its whole value: it never scrolls on its own. */
function Variables({ ask }: { ask: Ask }) {
  return (
    <ul className="ai-env">
      {ask.env.map((entry, index) => (
        <li key={index}>
          <p className="ai-env-name">
            <Exactly value={entry.name || '�'} className="ai-env-key" />
            <span>{entry.value === '' ? ' is set to nothing (an empty value).' : entry.value.length > 80 ? ' is set to this value of ' + number(entry.value.length) + ' characters:' : ' is set to:'}</span>
          </p>
          {entry.value === '' ? null : <code className="ai-exact ai-env-value" role="group" aria-label={'The value of ' + entry.name}><Marked text={entry.value} /></code>}
        </li>
      ))}
    </ul>
  );
}

/** The harness asks about a tool of its own. Everything known about it is what the agent says, so all of it goes in the agent's box. */
export function OwnToolBody({ ask, worktree }: AskBodyProps) {
  return (
    <>
      <p className="ai-ask-warn">{askEffect(ask)}</p>
      <div className="ai-said">
        <p className="ai-said-label">What the agent says it will do. Agentflow cannot check it.</p>
        <dl className="ai-ask-facts ai-claims">
          <Term label="It says it will">{toolSays[ask.toolKind] ?? toolSays.other}</Term>
          {ask.paths.length ? <Term label={ask.paths.length === 1 ? 'On this file' : 'On these files'}><Codes values={ask.paths} /></Term> : null}
        </dl>
        {ask.title ? <Quote value={ask.title} /> : null}
        {ask.options.length ? (
          <>
            <p className="ai-said-note">The agent's names for its choices. Agentflow answers only with “allow once” or “reject”, whatever a name says.</p>
            <ul className="ai-choices">{ask.options.map((option, index) => <li key={index}><q>{option.name ? <Marked text={option.name} /> : 'no name'}</q>{' (' + optionNames[option.kind] + ')'}</li>)}</ul>
          </>
        ) : null}
      </div>
      <dl className="ai-ask-facts ai-ask-about">
        <Term label="Session worktree"><code className="ai-exact">{worktree || 'not reported'}</code></Term>
        {/* The agent named the path; where a link leads is Agentflow's finding. */}
        {ask.paths.some((_, n) => moved(ask, n)) ? (
          <Term label="Links Agentflow found">
            <ul className="ai-paths">{ask.paths.map((path, n) => (moved(ask, n) ? <li key={n}><Exactly value={path} /><LeadsTo to={ask.resolved[n] ?? ''} /></li> : null))}</ul>
          </Term>
        ) : null}
        <Term label="Why it asks">{reasonText(ask.reason)}</Term>
      </dl>
      <Cautions ask={ask} />
    </>
  );
}

/** A request Agentflow performs: the agent's wording first, marked as the agent's; then what Agentflow resolved, next to the buttons. */
export function ResolvedBody({ ask, worktree, change }: AskBodyProps) {
  // A long command hides its program in the crowd: name it first.
  const long = ask.line.length > 80, first = long && !ask.program ? program(ask.line) : '';
  // Names that arrived without a value: the request cannot be allowed.
  const bare = ask.envNames.filter((name) => !ask.env.some((entry) => entry.name === name));
  return (
    <>
      {ask.title ? <div className="ai-said"><p className="ai-said-label">Written by the agent. Agentflow did not check this text.</p><Quote value={ask.title} /></div> : null}
      <div className="ai-ask-resolved">
        <p className="ai-ask-label">What Agentflow checked</p>
        <dl className="ai-ask-facts">
          {first ? <Term label="Program"><Exactly value={first} /></Term> : null}
          {ask.line ? <Term label={long ? 'Command, ' + number(ask.line.length) + ' characters' : 'Command'}><Exactly value={ask.line} /></Term> : null}
          {/* The file the command's first word resolved to: what Agentflow would start. */}
          {ask.program ? <Term label="Program it starts"><Exactly value={ask.program} /></Term> : null}
          {ask.paths.length ? (
            <Term label={ask.paths.length === 1 ? 'File' : 'Files'}>
              <ul className="ai-paths">{ask.paths.map((path, n) => <li key={n}><Exactly value={path} />{moved(ask, n) ? <LeadsTo to={ask.resolved[n] ?? ''} /> : null}</li>)}</ul>
            </Term>
          ) : null}
          {change ? <Term label="Change">{change}</Term> : null}
          {ask.kind === 'terminal' || ask.cwd ? <Term label="Runs in">{ask.cwd ? <Exactly value={ask.cwd} /> : "the worktree's top folder"}</Term> : null}
          {ask.env.length ? (
            <Term label="Sets variables">
              <p className="ai-ask-set">Set by the harness, for this command. Agentflow passes each value on as it is, and a value can change what the command runs.</p>
              <Variables ask={ask} />
            </Term>
          ) : null}
          {bare.length ? <Term label={ask.env.length ? 'Also sets' : 'Sets variables'}><Codes values={bare} /><p className="muted">{'Set by the harness. Agentflow did not send ' + (bare.length === 1 ? 'this value' : 'these values') + '.'}</p></Term> : null}
          <Term label="Worktree"><code className="ai-exact">{worktree || 'not reported'}</code></Term>
          <Term label="Why it asks">{reasonText(ask.reason)}</Term>
        </dl>
        <Cautions ask={ask} />
        <p className="ai-ask-effect">{askEffect(ask)}</p>
      </div>
    </>
  );
}
