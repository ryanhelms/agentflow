/**
 * The subject of the Observer pattern for a screen's controller: components subscribe, every
 * change bumps `version`, and the components draw again. A change the reader made is drawn at
 * once; inside `quiet` (a change React itself started, in an effect) it is drawn with React's
 * next pass.
 */
export class Observed {
  /** Bumped on every change. */
  version = 0;
  private readonly listeners = new Set<(deferred: boolean) => void>();
  private deferred = 0;

  subscribe = (listener: (deferred: boolean) => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  /** Tell the components that something they draw changed. */
  protected changed(): void {
    this.version++;
    for (const listener of this.listeners) listener(this.deferred > 0);
  }
  /** Run a change that React started: the components draw it with their next pass. */
  quiet(run: () => void): void {
    this.deferred++;
    try { run(); } finally { this.deferred--; }
  }
}
