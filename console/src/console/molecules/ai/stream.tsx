/**
 * What the stream of a session is drawn with. The agent's own words stand in a container of
 * their own, with a dashed line that no note of Agentflow has. Everything is text: nothing the
 * agent wrote becomes markup, and no address in it is a link.
 */
import { createElement, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { block, quoted, shown } from '../../text/untrusted';
import { itemLabels, lineDiff, toolNames, toolStatus, type Terminal, type ToolDiff } from '../../screens/ai/model';
import { promptBy, type PromptAuthor, type StreamBlock } from '../../screens/ai/stream';
import { Marked, StateTag } from './parts';

/** The agent's own words. label, when given, says so in words at the start. */
export function AgentData({ tag = 'div', label = '', className = '', children }: { tag?: 'div' | 'p' | 'span'; label?: string; className?: string; children: ReactNode }) {
  return createElement(tag, { className: ('ai-agent-data ' + className).trim(), 'data-author': 'agent' }, label ? <><span className="ai-agent-by">{label}</span>{' '}</> : null, children);
}

/** A value shown as it is. Each marker of a hidden character is drawn as a mark; its text stays, so a copy keeps it. */
export function Exactly({ value, className = '' }: { value: string; className?: string }) {
  return <code className={('ai-exact ' + className).trim()}><Marked text={value} /></code>;
}

/** Text of several lines in a box that scrolls. It takes focus so the keyboard can scroll it. */
export function Scroller({ what, className = '', children }: { what: string; className?: string; children: ReactNode }) {
  return <pre className={('ai-text ' + className).trim()} tabIndex={0} role="group" aria-label={what}>{children}</pre>;
}

/** A prompt is the words of whoever asked for the turn, never Agentflow's own. It stands in a box that says who wrote it. */
export function PromptBox({ value, what, author }: { value: string; what: string; author: PromptAuthor }) {
  return (
    <div className={'ai-prompt-box' + (author === 'agent' ? ' ai-agent-data' : '')} data-author={author}>
      <p className="ai-prompt-by">{promptBy[author]}</p>
      <Scroller what={what} className="ai-prompt-text">{block(value, 8192)}</Scroller>
    </div>
  );
}

/** Details whose content is drawn when they are first opened, so a long diff or output costs nothing while it is closed. */
export function Lazy({ name, summary, children }: { name: string; summary: string; children(): ReactNode }) {
  const [filled, setFilled] = useState(false);
  return (
    <details className="ai-more" data-key={name} onToggle={(event) => { if (event.currentTarget.open && !filled) flushSync(() => setFilled(true)); }}>
      <summary>{summary}</summary>
      {filled ? children() : null}
    </details>
  );
}

/** The change a tool call made to one file, line by line. */
export function DiffBody({ diff }: { diff: ToolDiff }) {
  return (
    <>
      <Scroller what={'Changes to ' + diff.path} className="ai-diff">
        {lineDiff(block(diff.before, 70000), block(diff.after, 70000)).map((row, index) => (
          <span key={index} className="ai-diff-row" data-op={row.op === '+' ? 'add' : row.op === '-' ? 'remove' : row.op === '…' ? 'skip' : 'same'}>
            <span className="ai-diff-op">{row.op === ' ' ? '\u00a0' : row.op}</span><span>{row.text === '' ? '\u00a0' : row.text}</span>
          </span>
        ))}
      </Scroller>
      {diff.cut ? <p className="muted">This change is longer than Agentflow keeps. The rest is not shown.</p> : null}
    </>
  );
}

/** A command Agentflow started for the agent: its line, how it ended, and its output when it is opened. */
export function TerminalLines({ terminal, name }: { terminal: Terminal; name: string }) {
  const result = terminal.signal ? 'Stopped by signal ' + terminal.signal : terminal.exit === null ? 'Still running' : terminal.exit === 0 ? 'Exit code 0' : 'Failed with exit code ' + terminal.exit;
  return (
    <>
      <p className="ai-term-line"><Exactly value={terminal.line} />{' '}<span className="muted">{result + (terminal.cwd ? ' · in ' + terminal.cwd : '')}</span></p>
      {terminal.output ? <Lazy name={name} summary="Output">{() => <Scroller what={'Output of ' + shown(terminal.line, 120)} className="ai-output">{block(terminal.output, 70000)}</Scroller>}</Lazy> : null}
    </>
  );
}

/** The tone of a block's edge: a tool call's state, a warning for what ran without asking, bad for a limit. */
export function blockTone(entry: StreamBlock): string | undefined {
  if (entry.kind === 'tool' && entry.call) return entry.call.unasked ? 'warn' : toolStatus[entry.call.status][1];
  return entry.kind === 'unasked' ? 'warn' : entry.kind === 'limit' ? 'bad' : undefined;
}

/** One block of a stream. What the reader opened in it stays open across an update. */
export function StreamBlockBody({ entry, reader = false }: { entry: StreamBlock; /** The reader is the one the harness would have asked. */ reader?: boolean }) {
  if (entry.kind === 'message') return <AgentData label="The agent wrote"><p className="ai-message">{block(entry.text, 300000)}</p></AgentData>;
  if (entry.kind === 'thought') {
    return <details className="ai-more" data-key="thought"><summary>Thought</summary><AgentData label="The agent's thought"><p className="ai-message ai-thought">{block(entry.text, 300000)}</p></AgentData></details>;
  }
  if (entry.kind === 'tool' && entry.call) {
    const call = entry.call, [label, tone] = toolStatus[call.status], terminal = entry.terminal;
    return (
      <>
        <div className="ai-tool-head">
          <span className="ai-kind">{toolNames[call.kind]}</span><StateTag label={label} tone={tone} />
          {call.unasked ? <StateTag label="Ran without asking" tone="warn" className="ai-unasked" /> : call.asked ? <span className="tag">Asked first</span> : null}
        </div>
        {/* The agent's own line, with an emoji written out. */}
        {call.title ? <AgentData tag="p" label="The agent's description:" className="ai-agent-line">{quoted(call.title, 300)}</AgentData> : null}
        {call.unasked ? <p className="ai-warn">The harness did this with its own tools, and Agentflow's checks {reader ? 'would not have allowed it without asking you.' : 'would not have allowed it without asking.'} Agentflow could not stop it. Review the changes in the worktree.</p> : null}
        {call.locations.length ? <ul className="ai-paths">{call.locations.map((path, index) => <li key={index}><code>{path}</code></li>)}</ul> : null}
        {terminal ? <TerminalLines terminal={terminal} name="output" /> : null}
        {call.diffs.map((diff, index) => <Lazy key={index} name={'diff' + index} summary={'Changes to ' + (diff.path || 'a file')}>{() => <DiffBody diff={diff} />}</Lazy>)}
      </>
    );
  }
  // A mode's name, a tool call whose details are gone and an update of an unknown kind carry the agent's words.
  const agents = ['mode', 'tool', 'unknown'].includes(entry.kind) && entry.text;
  return (
    <p className="ai-event">
      <span className="ai-kind">{entry.kind === 'tool' ? 'Tool call' : itemLabels[entry.kind] ?? itemLabels.unknown}</span>{' '}
      {agents ? <AgentData tag="span">{quoted(entry.text, 1000)}</AgentData> : entry.text || (entry.kind === 'plan' ? 'The plan changed.' : entry.kind === 'tool' ? 'Its details are no longer kept.' : '')}
    </p>
  );
}
