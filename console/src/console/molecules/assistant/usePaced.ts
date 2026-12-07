import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cut, step, type Pace } from '../../text/pacer';

const QUERY = '(prefers-reduced-motion: reduce)';
const watch = (changed: () => void) => { const m = window.matchMedia(QUERY); m.addEventListener('change', changed); return () => m.removeEventListener('change', changed); };

/** Whether the person asked for less motion. It follows the setting while the page is open. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(watch, () => window.matchMedia(QUERY).matches, () => false);
}

/**
 * The part of `text` to show now (docs/design/ui/assistant.md, "Pace"). While the text streams
 * it is revealed steadily, a little on every frame; once it ended the rest follows fast. With
 * `flush`, with reduced motion, and for a message that had ended when it first appeared, it is
 * the whole text.
 */
export function usePaced(text: string, streaming: boolean, flush: boolean): string {
  const reduce = useReducedMotion();
  const pace = useRef<Pace | null>(null);
  if (pace.current === null) pace.current = { shown: streaming && !reduce && !flush ? 0 : text.length, rate: 0 };
  if (reduce || flush || pace.current.shown > text.length) pace.current = { shown: text.length, rate: 0 };
  const [, redraw] = useState(0);
  const now = useRef({ length: text.length, done: !streaming });
  now.current = { length: text.length, done: !streaming };
  const behind = pace.current.shown < text.length;
  // One loop of frames, alive while the shown text is behind. It is looked at after every draw, because
  // text can arrive between the frame that caught up and the draw that follows it.
  const loop = useRef({ frame: 0, last: 0 });

  useEffect(() => {
    if (!behind || loop.current.frame) return;
    const tick = (at: number) => {
      const next = step(pace.current as Pace, now.current.length, (at - loop.current.last) / 1000, now.current.done);
      loop.current.last = at;
      pace.current = next;
      loop.current.frame = next.shown < now.current.length ? requestAnimationFrame(tick) : 0;
      redraw((n) => n + 1);
    };
    loop.current.last = performance.now();
    loop.current.frame = requestAnimationFrame(tick);
  });

  useEffect(() => {
    const frames = loop.current;
    // A page that draws no frame (a hidden tab) must not hold text back: show it all.
    const timer = window.setInterval(() => {
      if (!document.hidden || (pace.current as Pace).shown >= now.current.length) return;
      pace.current = { shown: now.current.length, rate: 0 };
      redraw((n) => n + 1);
    }, 250);
    return () => { cancelAnimationFrame(frames.frame); frames.frame = 0; window.clearInterval(timer); };
  }, []);

  return behind ? text.slice(0, cut(text, pace.current.shown)) : text;
}
