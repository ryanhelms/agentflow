import { createContext, createElement, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Rows that change live (docs/design/ui/live-stream.md, "Live panels"). A list keeps the rows
 * that stay, so focus and a running highlight survive an update. A value that changes with an
 * update from the stream is highlighted for two seconds; the first values, a new row's own
 * values and a change made by the clock are shown quietly.
 */

/** The update the rows are drawn from. `flash` says whether it replaced values already on screen. */
export interface LiveUpdate { readonly version: unknown; readonly flash: boolean }
const QUIET: LiveUpdate = { version: null, flash: false };
const Update = createContext<LiveUpdate>(QUIET);
export const LiveUpdateProvider = Update.Provider;

/**
 * Follow a value from the stream: `flash` is true for an update that replaces an earlier one,
 * and stays as it was while the same update is drawn again.
 */
export function useLiveUpdate(version: unknown): LiveUpdate {
  const last = useRef<LiveUpdate>(QUIET);
  if (last.current.version !== version) last.current = { version, flash: last.current.version !== null && version !== null };
  return last.current;
}

const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
/** Highlight a node for two seconds, restarting the highlight when it is already running. */
function mark(node: HTMLElement): void {
  clearTimeout(timers.get(node));
  node.classList.remove('live-changed');
  void node.offsetWidth;
  node.classList.add('live-changed');
  timers.set(node, setTimeout(() => node.classList.remove('live-changed'), 2000));
}

type FactTag = 'span' | 'p' | 'code' | 'strong' | 'time';

/**
 * One named value of a row. An empty value hides it. `state` selects the mark shape or the tag
 * tone. `shape` adds the state mark before the text. `quiet` values are never highlighted.
 */
export function Fact({ name, value, state, as = 'span', className = 'fact', shape = false, quiet = false, dateTime }: {
  name: string; value: string; state?: string; as?: FactTag; className?: string; shape?: boolean; quiet?: boolean; dateTime?: string;
}) {
  const update = useContext(Update);
  const node = useRef<HTMLElement>(null);
  const shown = useRef<{ value: string; version: unknown } | null>(null);
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { value, version: update.version };
    if (was && was.version !== update.version && update.flash && !quiet && was.value !== value && value && node.current) mark(node.current);
  });
  return createElement(as, { ref: node, 'data-fact': name, className: className || undefined, hidden: !value, 'data-state': state, dateTime },
    shape ? <><span className="state-mark" aria-hidden="true" /><span className="fact-text">{value}</span></> : value);
}

/** One row of a live list. A row that arrives with an update that replaced earlier values is highlighted whole. */
export function LiveRow({ id, children }: { id: string; children: ReactNode }) {
  const update = useContext(Update);
  const node = useRef<HTMLLIElement>(null);
  const arrived = useRef(update.flash);
  useLayoutEffect(() => { if (arrived.current && node.current) mark(node.current); }, []);
  return <li ref={node} className="live-row" data-key={id}>{children}</li>;
}

/**
 * A keyed list of live rows. When the list is empty it says so. A row that goes away does not
 * take keyboard focus with it: focus moves to the heading of the section. A row that moves keeps
 * its focus.
 */
export function LiveList({ id, labelledBy, empty, children }: { id: string; labelledBy: string; empty: string; children: ReactNode[] }) {
  const list = useRef<HTMLUListElement>(null);
  // The element that has focus before React changes the list.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const focused = useRef<Element | null>(null);
  focused.current = list.current && active && list.current.contains(active) ? active : null;
  useLayoutEffect(() => {
    const was = focused.current, target = list.current;
    if (!was || !target || was === document.activeElement || !(was instanceof HTMLElement)) return;
    if (target.contains(was)) was.focus({ preventScroll: true });
    else target.closest('section')?.querySelector('h2')?.focus({ preventScroll: true });
  });
  return (
    <ul className="ov-rows live-list" id={id} aria-labelledby={labelledBy} ref={list}>
      {children.length ? children : <li className="muted live-empty">{empty}</li>}
    </ul>
  );
}

/** A terminal command the reader copies: the text and one Copy button. Copying reports success or failure. */
export function CommandBox({ command, what, onSaid }: { command: string; what: string; onSaid(message: string): void }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useLayoutEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      onSaid(what + ' copied.');
      clearTimeout(timer.current);
      setCopied(true);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      onSaid('The browser did not allow copying. Select the command to copy it.');
    }
  };
  return (
    <div className="pg-command">
      <pre><code>{command}</code></pre>
      <button type="button" className="btn btn-sm" aria-label={'Copy the command: ' + command} onClick={() => void copy()}><span className="pg-copy-label">{copied ? 'Copied' : 'Copy'}</span></button>
    </div>
  );
}
