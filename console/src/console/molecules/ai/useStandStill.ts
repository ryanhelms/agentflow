import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

interface Card { place?: string; armed: number; off: boolean }
const NONE: ReadonlySet<string> = new Set();

/** Where a card stands on the page, whatever is scrolled. */
function place(node: HTMLElement): string {
  const rect = node.getBoundingClientRect();
  let left = rect.left + window.scrollX, top = rect.top + window.scrollY;
  for (let box = node.parentElement; box; box = box.parentElement) { left += box.scrollLeft; top += box.scrollTop; }
  return Math.round(left) + ':' + Math.round(top) + ':' + Math.round(rect.width);
}

export interface StandStill {
  /** The ref of the card with this key. */
  bind(key: string): (node: HTMLElement | null) => void;
  /** The cards that moved a moment ago: their buttons wait. */
  off: ReadonlySet<string>;
  /** Look now. It answers with the cards that wait. */
  settle(): ReadonlySet<string>;
}

/**
 * A card that moved waits a moment before its buttons act: a card that moved up could put the
 * button of another request under a click. While `watching`, the cards are looked at once a
 * frame. A card's first place arms nothing, since nothing was there before it, unless `first`
 * is set: then a card that just appeared waits too, so a click aimed at what stood there before
 * it does not answer it.
 */
export function useStandStill(watching: boolean, armFor = 1200, first = false): StandStill {
  const nodes = useRef(new Map<string, HTMLElement>()), cards = useRef(new Map<string, Card>());
  const [off, setOff] = useState<ReadonlySet<string>>(NONE);
  const settle = useCallback((atOnce = false): ReadonlySet<string> => {
    const at = Date.now(), next = new Set<string>();
    let changed = false;
    for (const key of [...cards.current.keys()]) if (!nodes.current.has(key)) cards.current.delete(key);
    for (const [key, node] of nodes.current) {
      const card = cards.current.get(key) ?? { armed: 0, off: false };
      cards.current.set(key, card);
      const where = place(node);
      if (card.place === undefined ? first : card.place !== where) card.armed = at + armFor;
      card.place = where;
      const waits = at < card.armed;
      if (waits !== card.off) changed = true;
      card.off = waits;
      if (waits) next.add(key);
    }
    // Seen from a frame, the buttons wait before anything else runs: a click in the same frame finds them waiting.
    if (changed && atOnce) flushSync(() => setOff(next));
    else if (changed) setOff(next);
    return next;
  }, [armFor, first]);
  // The cards that moved with this draw wait again before they act.
  useLayoutEffect(() => { if (watching) settle(); });
  useEffect(() => {
    if (!watching) return undefined;
    let frame = 0;
    const watch = (): void => { settle(true); frame = requestAnimationFrame(watch); };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [watching, settle]);
  const bind = useCallback((key: string) => (node: HTMLElement | null): void => {
    if (node) nodes.current.set(key, node);
    else nodes.current.delete(key);
  }, []);
  return { bind, off, settle };
}
