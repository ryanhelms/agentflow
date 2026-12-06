import { createContext, createElement, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Untrusted } from '../atoms/Marked';

/**
 * Rows that change live (docs/design/ui/live-stream.md, "Live panels"). A list keeps the rows
 * that stay, so focus and a running highlight survive an update. A value that changes with an
 * update from the stream is highlighted for two seconds; the first values, a new row's own
 * values and a change made by the clock are shown quietly.
 */

/** The update the rows are drawn from. `flash` says whether it replaced values already on screen. */
export interface LiveUpdate {
  readonly version: unknown;
  readonly flash: boolean;
  /** Set once the update is on screen: a row that appears later, by a filter or "Show more", is not news. */
  readonly drawn: { done: boolean };
}
const QUIET: LiveUpdate = { version: null, flash: false, drawn: { done: true } };
const Update = createContext<LiveUpdate>(QUIET);
export const LiveUpdateProvider = Update.Provider;
/** The update a part of the page is drawn from. */
export const useUpdate = (): LiveUpdate => useContext(Update);

/**
 * Follow a value from the stream: `flash` is true for an update that replaces an earlier one,
 * and stays as it was while the same update is drawn again.
 */
export function useLiveUpdate(version: unknown): LiveUpdate {
  const last = useRef<LiveUpdate>(QUIET);
  if (last.current.version !== version) last.current = { version, flash: last.current.version !== null && version !== null, drawn: { done: false } };
  const update = last.current;
  // This runs after the rows' own effects, so they still see the update as new.
  useLayoutEffect(() => { update.drawn.done = true; });
  return update;
}

/**
 * Follow several values from the stream that one screen draws together. `flash` is true when
 * one of them replaced an earlier value of its own; a value that arrives for the first time, or
 * after the stream had none, is shown quietly.
 */
export function useJoinedUpdate(parts: readonly unknown[]): LiveUpdate {
  const last = useRef<{ parts: readonly unknown[]; update: LiveUpdate }>({ parts: [], update: QUIET });
  const before = last.current.parts;
  if (before.length !== parts.length || parts.some((part, index) => part !== before[index])) {
    const flash = parts.some((part, index) => part !== before[index] && part !== null && before[index] !== null && before[index] !== undefined);
    last.current = { parts, update: { version: parts, flash, drawn: { done: false } } };
  }
  const update = last.current.update;
  useLayoutEffect(() => { update.drawn.done = true; });
  return update;
}

/**
 * Highlight a part of a row that is not one value (a sublist, a summary) when `signature`
 * changed with an update that replaced earlier values. `when` is asked at that moment.
 */
export function useMarked<T extends HTMLElement>(signature: string, when: (node: T) => boolean = () => true) {
  const update = useContext(Update);
  const node = useRef<T>(null);
  const shown = useRef<{ signature: string; version: unknown } | null>(null);
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { signature, version: update.version };
    if (was && was.version !== update.version && update.flash && was.signature !== signature && node.current && when(node.current)) mark(node.current);
  });
  return node;
}

const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
/** Highlight a node for two seconds, restarting the highlight when it is already running. */
export function mark(node: HTMLElement): void {
  clearTimeout(timers.get(node));
  node.classList.remove('live-changed');
  void node.offsetWidth;
  node.classList.add('live-changed');
  timers.set(node, setTimeout(() => node.classList.remove('live-changed'), 2000));
}

type FactTag = 'span' | 'p' | 'code' | 'strong' | 'time' | 'dd';

/**
 * One named value of a row. An empty value hides it. `state` selects the mark shape or the tag
 * tone. `shape` adds the state mark before the text. `quiet` values are never highlighted.
 */
export function Fact({ name, value, state, tone, as = 'span', className = 'fact', shape = false, quiet = false, dateTime, title, textDir, basis, untrusted = false }: {
  name: string; value: string; state?: string;
  /** A second tone, for a note whose colour does not follow its state. */
  tone?: string; as?: FactTag; className?: string; shape?: boolean; quiet?: boolean; dateTime?: string; title?: string;
  /** The direction of the text itself, for text that is data ("auto"); it needs `shape`. */
  textDir?: 'auto';
  /** What the text rests on, when its words also change with the clock: only a change of this is highlighted. */
  basis?: string;
  /** The value is text that others wrote: a hidden character in it is drawn as a mark. */
  untrusted?: boolean;
}) {
  const update = useContext(Update);
  const node = useRef<HTMLElement>(null);
  const shown = useRef<{ value: string; basis: string | undefined; version: unknown } | null>(null);
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { value, basis, version: update.version };
    if (was && was.version !== update.version && update.flash && !quiet && was.value !== value && (basis === undefined || was.basis !== basis) && value && node.current) mark(node.current);
  });
  return createElement(as, { ref: node, 'data-fact': name, className: className || undefined, hidden: !value, 'data-state': state, 'data-tone': tone, dateTime, title },
    shape ? <><span className="state-mark" aria-hidden="true" /><span className="fact-text" dir={textDir}>{untrusted ? <Untrusted text={value} /> : value}</span></> : untrusted ? <Untrusted text={value} /> : value);
}

/**
 * One row of a live list. A row that arrives with an update that replaced earlier values is
 * highlighted whole, and the values and rows inside it are then not highlighted one by one.
 */
/** The update as a row sees it: the values of a row that arrived with this update are not highlighted one by one. */
export function useRowUpdate(): LiveUpdate {
  const update = useContext(Update);
  const born = useRef(update.version);
  const inner = useRef<LiveUpdate>(update);
  if (inner.current.version !== update.version || inner.current.drawn !== update.drawn) inner.current = born.current === update.version ? { ...update, flash: false } : update;
  return inner.current;
}

export function LiveRow({ id, className = 'live-row', state, level, labelledBy, children }: { id: string; className?: string; state?: string; level?: string; labelledBy?: string; children: ReactNode }) {
  const update = useContext(Update);
  const node = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => { if (update.flash && !update.drawn.done && node.current) mark(node.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const inner = useRowUpdate();
  return <li ref={node} className={className || undefined} data-key={id} data-state={state} data-level={level} aria-labelledby={labelledBy}><Update.Provider value={inner}>{children}</Update.Provider></li>;
}

/**
 * A keyed list of live rows. When the list is empty it says so. A row that goes away does not
 * take keyboard focus with it: focus moves to the heading of the section, or to the element
 * `focusTo` names. A row that moves keeps its focus.
 */
export function LiveList({ as = 'ul', id, className = 'rows live-list', labelledBy, label, hidden, empty, before, focusTo, children }: {
  as?: 'ul' | 'ol'; id?: string; className?: string; labelledBy?: string; label?: string; hidden?: boolean;
  /** What an empty list says; without it an empty list is left empty. */
  empty?: string;
  /** A line before the rows that is not a row. */
  before?: ReactNode;
  /** The ID of the element that takes focus when the focused row goes away. */
  focusTo?: string;
  children: ReactNode[];
}) {
  const list = useRef<HTMLElement>(null);
  // The element that has focus before React changes the list.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const focused = useRef<Element | null>(null);
  focused.current = list.current && active && list.current.contains(active) ? active : null;
  useLayoutEffect(() => {
    const was = focused.current, target = list.current;
    if (!was || !target || was === document.activeElement || !(was instanceof HTMLElement)) return;
    if (target.contains(was)) was.focus({ preventScroll: true });
    else (focusTo ? document.getElementById(focusTo) : target.closest('section')?.querySelector('h2'))?.focus({ preventScroll: true });
  });
  return createElement(as, { ref: list, id, className, 'aria-labelledby': labelledBy, 'aria-label': label, hidden },
    before, children.length || empty === undefined ? children : <li className="muted live-empty">{empty}</li>);
}

/**
 * A terminal command the reader copies: the text and one Copy button. It is shown, never run.
 * Copying reports success or failure. `scrolls` is for a command that may be long: the box
 * scrolls sideways and takes focus, so the keyboard can scroll it.
 */
export function CommandBox({ command, what, onSaid, id, prefix = 'pg', scrolls = false }: { command: string; what: string; onSaid(message: string): void; id?: string; prefix?: 'pg' | 'hn'; scrolls?: boolean }) {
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
    <div className={prefix + '-command'} id={id}>
      <pre tabIndex={scrolls ? 0 : undefined} role={scrolls ? 'group' : undefined} aria-label={scrolls ? what : undefined}><code>{command}</code></pre>
      <button type="button" className="button secondary small" aria-label={'Copy the command: ' + command} onClick={() => void copy()}><span className={prefix + '-copy-label'}>{copied ? 'Copied' : 'Copy'}</span></button>
    </div>
  );
}
