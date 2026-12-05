/**
 * What every view of the AI sessions page draws with. Untrusted text is always text: a hidden
 * character that Agentflow wrote out as "<U+XXXX>" is drawn as a mark, and nothing is a link.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { block, codeName, markName, parts } from '../../text/untrusted';
import type { Tone } from '../../screens/ai/model';
import { announce } from '../../live/announce';

/** A tag with a state mark. The label carries the meaning; the tone and the mark's shape repeat it. */
export function StateTag({ id, label, tone, className = '' }: { id?: string; label: string; tone: Tone; className?: string }) {
  return (
    <span id={id} className={('tag ai-state ' + className).trim()} data-tone={tone}>
      <span className="state-mark" aria-hidden="true" /><span className="ai-state-text">{label}</span>
    </span>
  );
}

/** Untrusted text, as text. Each marker of a hidden character is drawn as a mark; its text stays, so a copy keeps it. */
export function Marked({ text }: { text: string }) {
  return (
    <>
      {parts(text).map((part, index) => part.code === undefined ? part.text
        : <span key={index} className="ai-mark" title={'Hidden character ' + codeName(part.code) + ': ' + markName(part.code)}>{part.text}</span>)}
    </>
  );
}

/** Text of several lines in a box that scrolls. It takes focus so the keyboard can scroll it. */
export function TextBox({ value, what, className = '', max = 70000 }: { value: string; what: string; className?: string; max?: number }) {
  return <pre className={('ai-text ' + className).trim()} tabIndex={0} role="group" aria-label={what}><Marked text={block(value, max)} /></pre>;
}

/** Copy a text and say so. The button's label reads "Copied" for two seconds. */
export function useCopy(idle: string): { label: string; copy(value: string, what: string, failed: string): Promise<void> } {
  const [label, setLabel] = useState(idle);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    label,
    async copy(value, what, failed) {
      try {
        await navigator.clipboard.writeText(value);
        announce(what + ' copied.');
        window.clearTimeout(timer.current);
        setLabel('Copied');
        timer.current = window.setTimeout(() => setLabel(idle), 2000);
      } catch {
        announce(failed);
      }
    },
  };
}

/** A terminal command the reader copies: the text and one Copy button. It is shown, never run. */
export function Command({ line, what, waits = false }: { line: string; what: string; /** The button waits: it stays in the tab order, and pressing it says why. */ waits?: boolean }) {
  const { label, copy } = useCopy('Copy');
  return (
    <div className="ai-command">
      <pre tabIndex={0} role="group" aria-label={what}><code>{line}</code></pre>
      <button className="button secondary small" type="button" aria-label={'Copy the command: ' + line} aria-disabled={waits ? 'true' : undefined}
        onClick={() => { void copy(line, what, 'The browser did not allow copying. Select the command to copy it.'); }}>
        <span className="ai-copy-label">{label}</span>
      </button>
    </div>
  );
}

/** A command to copy with what running it does. The words under it are Agentflow's. */
export function Offer({ lead, line, what, effect, waits }: { lead?: string; line: string; what: string; effect?: string; waits?: boolean }) {
  return (
    <>
      {lead ? <p className="ai-delegate-step">{lead}</p> : null}
      <Command line={line} what={what} waits={waits} />
      {effect ? <p className="muted ai-hint">{effect}</p> : null}
    </>
  );
}

/** One fact of a list of facts. */
export function Term({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}
