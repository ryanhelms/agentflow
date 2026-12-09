/**
 * The rows of an assistant chat (docs/design/ui/assistant.md, "The chat view"). Everything the
 * agent wrote is untrusted: its answer is markdown read into a tree and drawn as elements
 * (`Markdown`), never as markup, and everything else is text. A hidden or disguising character
 * is shown as a mark (`Untrusted`).
 */
import { useId, useLayoutEffect, useState } from 'react';
import type { ToolStatus } from '../../../sdk/assistant';
import { Glyph, Spinner } from '../../../sdk/ui/atoms';
import { cx } from '../../../sdk/ui/cx';
import { Untrusted } from '../../atoms/Marked';
import { shown } from '../../text/untrusted';
import { useCopy } from '../ai/parts';
import { Markdown } from './Markdown';
import { usePaced } from './usePaced';

/** What the person sent. */
export function UserMessage({ text }: { text: string }) {
  return <div className="as-msg as-user"><span className="sr-only">You: </span><Untrusted text={text} block /></div>;
}

/**
 * What the agent said, as markdown. While it arrives the text is paced and a caret follows it.
 * It is not a live region: a screen reader hears the answer once, when the turn ends. `flush`
 * shows what arrived at once (a turn that was stopped or failed). `final` is the answer that
 * ends a turn: it gets a Copy button, once it is all shown.
 */
export function AgentText({ text, streaming, flush = false, final = false, latest = false, onDraw }: {
  text: string; streaming: boolean; flush?: boolean; final?: boolean; latest?: boolean;
  /** Called with every draw, before the frame: the log follows text that grows on its own frames. */
  onDraw?: () => void;
}) {
  const paced = usePaced(text, streaming, flush);
  useLayoutEffect(() => { onDraw?.(); });
  const { label, copy } = useCopy('Copy');
  // the caret stays until the last character is shown, a moment after the message ended
  const arriving = streaming || paced.length < text.length;
  return (
    <div className={cx('as-msg as-agent', arriving && 'caret')} aria-live="off">
      <span className="sr-only">Assistant: </span>
      <Markdown text={paced} open={arriving} caret={arriving} />
      {final && !arriving ? (
        <div className={cx('as-msg-acts', latest && 'latest')}>
          <button type="button" className="as-act" aria-label={label === 'Copy' ? 'Copy the answer' : 'Copied'} data-tip={label === 'Copy' ? 'Copy the answer' : 'Copied'}
            onClick={() => { void copy(text, 'Answer', 'The browser did not allow copying. Select the text to copy it.'); }}>
            <Glyph name={label === 'Copy' ? 'copy' : 'check'} size={13} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The turn runs and no words arrive yet: three dots hold the place of the next row. */
export function ChatWaiting() {
  return <div className="as-wait" aria-hidden="true"><span /><span /><span /></div>;
}

/** The agent's reasoning, folded away under one quiet line. */
export function ThinkingBlock({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <details className={cx('as-think', streaming && 'now')}>
      <summary><Glyph name="right" size={11} /><span>{streaming ? 'Thinking…' : 'Thought'}</span></summary>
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
      <p>Your message starts a Claude Agent session in this checkout. It can read the repository, and it asks before it changes a file or runs a command.</p>
      <ul className="as-starts" aria-label="Ways to begin">
        {prompts.map((p) => <li key={p}><button type="button" onClick={() => onPick(p)}><Glyph name="right" size={11} />{p}</button></li>)}
      </ul>
    </div>
  );
}

const STATUS: Record<ToolStatus, string> = { running: 'Running', done: 'Done', failed: 'Failed', stopped: 'Stopped' };

/** One line on what a tool call is about: the title, path or command of its input. */
export function toolSummary(args: string): string {
  let input: unknown;
  try { input = JSON.parse(args); } catch { return ''; }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return '';
  const o = input as Record<string, unknown>;
  for (const key of ['title', 'path', 'file_path', 'command', 'pattern', 'query', 'url']) if (typeof o[key] === 'string' && o[key]) return shown(o[key], 120);
  const first = Array.isArray(o.locations) ? o.locations[0] as Record<string, unknown> | undefined : undefined;
  return first && typeof first.path === 'string' ? shown(first.path, 120) : '';
}

/** A tool call: one quiet line (state, tool, what it is about); its input and result open below it. */
export function ToolCallRow({ name, status, args, result }: { name: string; status: ToolStatus; args: string; result: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const about = toolSummary(args);
  return (
    <div className={cx('as-tool', status, open && 'open')}>
      <button type="button" className="as-tool-hd" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="as-tool-ic" aria-hidden="true">{status === 'running' ? <Spinner /> : <Glyph name={status === 'done' ? 'check' : status === 'failed' ? 'bad' : 'stop'} size={12} />}</span>
        <span className="as-tool-name"><Untrusted text={name} /></span>
        {about ? <span className="as-tool-sum"><Untrusted text={about} /></span> : null}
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
