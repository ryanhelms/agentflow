/**
 * The rows of an assistant chat. Everything the agent wrote is untrusted text: it is drawn as
 * text with its line breaks, never as markup, and a hidden or disguising character is shown as a
 * mark (`Untrusted`). Links stay plain text.
 */
import { useId, useState } from 'react';
import type { ToolStatus } from '../../../sdk/assistant';
import { Glyph, Spinner } from '../../../sdk/ui/atoms';
import { cx } from '../../../sdk/ui/cx';
import { Untrusted } from '../../atoms/Marked';

/** What the person sent. */
export function UserMessage({ text }: { text: string }) {
  return <div className="as-msg as-user"><span className="sr-only">You: </span><Untrusted text={text} block /></div>;
}

/** What the agent said. A caret follows the text while it is still arriving. */
export function AgentText({ text, streaming }: { text: string; streaming: boolean }) {
  return <div className={cx('as-msg as-agent', streaming && 'caret')}><span className="sr-only">Assistant: </span><Untrusted text={text} block /></div>;
}

/** The agent's reasoning, folded away under "Thinking". */
export function ThinkingBlock({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <details className="as-think">
      <summary><Glyph name="right" size={11} /><span>{streaming ? 'Thinking…' : 'Thinking'}</span></summary>
      <div className="as-think-body"><Untrusted text={text} block /></div>
    </details>
  );
}

/** Before the first message: what the assistant is, where it runs, and a few ways to begin. */
export function ChatEmpty({ prompts, onPick }: { prompts: readonly string[]; onPick: (prompt: string) => void }) {
  return (
    <div className="as-empty">
      <span className="as-empty-ic" aria-hidden="true"><Glyph name="chat" size={18} /></span>
      <h3>Ask about this repository</h3>
      <p>A Claude Agent session answers and may use the repository's tools. It starts only after you approve, in a task worktree, never in your checkout.</p>
      <ul className="as-starts" aria-label="Ways to begin">
        {prompts.map((p) => <li key={p}><button type="button" onClick={() => onPick(p)}><Glyph name="right" size={11} />{p}</button></li>)}
      </ul>
    </div>
  );
}

const STATUS: Record<ToolStatus, string> = { running: 'Running', done: 'Done', failed: 'Failed', stopped: 'Stopped' };

/** A tool call: its name and state on one line; its input and result open below it. */
export function ToolCallRow({ name, status, args, result }: { name: string; status: ToolStatus; args: string; result: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={cx('as-tool', status, open && 'open')}>
      <button type="button" className="as-tool-hd" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="as-tool-ic" aria-hidden="true">{status === 'running' ? <Spinner /> : <Glyph name={status === 'done' ? 'check' : status === 'failed' ? 'bad' : 'stop'} size={12} />}</span>
        <span className="as-tool-name"><Untrusted text={name} /></span>
        <span className="as-tool-st">{STATUS[status]}</span>
        <Glyph name={open ? 'up' : 'down'} size={11} />
      </button>
      {open ? (
        <div className="as-tool-body" id={id}>
          <p className="as-tool-lab">Input</p>
          <pre className="as-pre">{args ? <Untrusted text={args} block /> : <span className="su">None</span>}</pre>
          <p className="as-tool-lab">Result</p>
          <pre className="as-pre">{result ? <Untrusted text={result} block /> : <span className="su">{status === 'running' ? 'Not yet' : 'None'}</span>}</pre>
        </div>
      ) : null}
    </div>
  );
}
