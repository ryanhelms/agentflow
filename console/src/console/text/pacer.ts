// The pace of streamed text (docs/design/ui/assistant.md, "Pace"). A stream delivers text in
// bursts; the reader sees it arrive steadily. The pacer holds how many characters are shown
// and moves that count toward what was received, a little on every frame. Pure logic without
// DOM, so every level may use it; `usePaced` runs it on animation frames.

/** The slowest reveal, in characters a second. */
export const RATE_MIN = 40;
/** While text arrives, the shown text closes the gap to the received text at `gap / HORIZON` a second. */
export const HORIZON = 0.35;
/** Once the message ended, the rest is shown within this many seconds. */
export const FINISH = 0.15;

export interface Pace {
  /** Characters shown. A fraction is kept, so a slow pace still moves. */
  shown: number;
  /** The fixed rate of a message that ended, or 0 while it still arrives. */
  rate: number;
}

/**
 * The pace after `seconds` more. `total` is the length received; `done` says the message ended.
 * The shown count never passes `total`, never goes back while the text only grows, and a text
 * that became shorter (a stream that went back to a checkpoint) is followed at once.
 */
export function step(pace: Pace, total: number, seconds: number, done: boolean): Pace {
  const gap = total - pace.shown;
  if (gap <= 0) return { shown: total, rate: 0 };
  const dt = Math.max(0, seconds);
  // The message ended: one rate, set once, that shows the rest in FINISH seconds.
  const rate = !done ? 0 : pace.rate || Math.max(RATE_MIN, gap / FINISH);
  const shown = pace.shown + (done ? rate : Math.max(RATE_MIN, gap / HORIZON)) * dt;
  // less than half a character short is the whole text
  return { shown: shown > total - 0.5 ? total : shown, rate };
}

/** Where to cut `text` to show `shown` characters: a whole number that does not split a surrogate pair. */
export function cut(text: string, shown: number): number {
  let n = Math.max(0, Math.min(text.length, Math.floor(shown)));
  const code = n > 0 && n < text.length ? text.charCodeAt(n - 1) : 0;
  if (code >= 0xd800 && code <= 0xdbff) n--;
  return n;
}
