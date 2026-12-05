import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

const atEnd = (box: HTMLElement): boolean => box.scrollHeight - box.scrollTop - box.clientHeight < 24;
const toEnd = (box: HTMLElement): void => { box.scrollTop = box.scrollHeight; };

export interface Follow {
  box: RefObject<HTMLDivElement>;
  /** How many blocks arrived while the reader was not at the end. */
  unread: number;
  onScroll(): void;
  /** Go to the newest output and take focus there. */
  latest(): void;
  /** Show the end when the reader follows it: the page opened, and output arrived while it was closed. */
  catchUp(): void;
}

/**
 * A stream follows the newest output while the reader is at its end. A reader who scrolled up
 * is left there and told how much is new. subject names what the stream shows: another subject
 * starts at the end again. keys are the blocks it shows now.
 */
export function useFollow(subject: string, keys: readonly string[]): Follow {
  const box = useRef<HTMLDivElement>(null), follow = useRef(true);
  const seen = useRef<{ subject: string; keys: ReadonlySet<string> }>({ subject: '', keys: new Set() });
  const [unread, setUnread] = useState(0);
  const fresh = seen.current.subject !== subject;
  // Read before the new blocks are drawn: where the reader is now.
  if (!fresh && box.current?.clientHeight) follow.current = atEnd(box.current);
  useLayoutEffect(() => {
    const before = seen.current, added = keys.filter((key) => !before.keys.has(key)).length;
    seen.current = { subject, keys: new Set(keys) };
    if (fresh) follow.current = true;
    if (follow.current) {
      if (box.current) toEnd(box.current);
      setUnread(0);
    } else if (!fresh && added) setUnread((count) => count + added);
  });
  return {
    box, unread: follow.current ? 0 : unread,
    onScroll() {
      if (!box.current) return;
      follow.current = atEnd(box.current);
      if (follow.current) setUnread(0);
    },
    latest() {
      if (!box.current) return;
      toEnd(box.current);
      follow.current = true;
      setUnread(0);
      box.current.focus({ preventScroll: true });
    },
    catchUp() { if (follow.current && box.current) toEnd(box.current); },
  };
}
