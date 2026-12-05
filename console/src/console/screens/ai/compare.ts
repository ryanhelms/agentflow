/**
 * The compare view of the AI sessions page, without its component: one part of the
 * repository's "ai" state (AIState.Compares), which compare is selected, the stream's state
 * and what is announced. A compare runs one prompt on two to four harnesses, each in its own
 * new worktree. The view sends one request, the cancel, through its CancelFlow
 * (docs/design/ui/ai-compare.md).
 */
import { plural } from '../../text/untrusted';
import { Observed } from '../observed';
import { CancelFlow, type CancelOptions } from './cancel';
import { cancellable, read, unaskedRuns, type Compare, type ComparesState } from './compare-model';
import type { PageFocus } from './history';

export interface CompareOptions extends PageFocus, CancelOptions {
  /** Bring the element with this ID into view. */
  reveal(id: string): void;
  /** Whether the AI sessions page is the one in view. */
  visible(): boolean;
}

export const title = (entry: Pick<Compare, 'state' | 'runs'>): string => entry.state === 'invalid' ? 'Compare with an invalid record' : 'Compare of ' + plural(entry.runs.length, 'harness', 'harnesses');

export class CompareController extends Observed {
  /** The readers, for the browser fixture. */
  readonly read = read;
  readonly cancel: CancelFlow;
  private current: ComparesState | null = null;
  private chosen = '';
  private lost = false;
  /** By compare ID: the waiting runs already announced. */
  private readonly told = new Map<string, number>();

  constructor(private readonly options: CompareOptions) {
    super();
    this.cancel = new CancelFlow({ sending: 'Asking the runs to stop…', sent: 'Cancel sent. The runs stop within a few seconds.' }, options);
  }

  get state(): ComparesState | null { return this.current; }
  get selected(): string { return this.chosen; }
  /** Whether live updates are offline, so a running compare may have moved on. */
  get offline(): boolean { return this.lost; }
  item(): Compare | null { return this.current?.items.find((entry) => entry.id === this.chosen) ?? null; }
  get running(): number { return this.current?.items.filter((entry) => entry.view.live).length ?? 0; }
  get waiting(): number { return this.current?.items.reduce((sum, entry) => sum + entry.waiting, 0) ?? 0; }

  /** Keep the selection on a compare that is listed: one that waits, else one that runs, else the newest. */
  private settle(): void {
    const items = this.current?.items ?? [];
    if (this.current && !items.some((entry) => entry.id === this.chosen)) {
      if (this.chosen && this.options.holds('ai-compare-item')) this.options.focus('ai-compare-title');
      this.chosen = (items.find((entry) => entry.waiting) ?? items.find((entry) => entry.view.live) ?? items[0])?.id ?? '';
    }
    const entry = this.item();
    this.cancel.aim(entry ? { id: entry.id, can: cancellable(entry) } : { id: '', can: false });
  }

  /** Show the ai state. With flash, changes are announced. A value that is no state keeps the last one. */
  show(raw: unknown, flash = false): ComparesState | null {
    const next = read.state(raw);
    if (!next) return this.current;
    const before = flash ? this.current : null, open = this.options.visible();
    const old = new Map((before?.items ?? []).map((entry) => [entry.id, entry]));
    const said: { text: string; always?: boolean }[] = [];
    for (const entry of next.items) {
      const was = old.get(entry.id), heard = this.told.get(entry.id) ?? 0;
      this.told.set(entry.id, entry.waiting);
      if (!before) continue;
      // A run that waits is said on every page: it waits for the reader.
      if (entry.waiting > heard) said.push({ text: 'A compare run waits for your answer. Answer it in a terminal' + (open ? '' : '. The AI sessions page shows the command'), always: true });
      if (!was) said.push({ text: title(entry) + ' started' });
      else if (was.view.label !== entry.view.label) said.push({ text: title(entry) + ': ' + entry.view.label.toLowerCase() });
      // A run that acted without asking is said on every page, once per run: the reader should look before relying on it.
      const earlier = new Set(was ? unaskedRuns(was).map((run) => run.harness) : []);
      for (const run of unaskedRuns(entry)) if (was && !earlier.has(run.harness)) said.push({ text: 'Compare run ' + run.name + ' acted without asking Agentflow first', always: true });
    }
    for (const id of [...this.told.keys()]) if (!next.items.some((entry) => entry.id === id)) this.told.delete(id);
    this.current = next;
    this.settle();
    this.changed();
    const audible = said.filter((entry) => entry.always || open).map((entry) => entry.text);
    if (audible.length) {
      const first = audible.slice(0, 3);
      if (audible.length > first.length) first.push('and ' + plural(audible.length - first.length, 'more change'));
      this.options.announce(first.join('. ') + '.');
    }
    return this.current;
  }
  /** The stream's state. */
  status(next: { state: string }): void {
    const lost = next.state === 'offline';
    if (lost === this.lost) return;
    this.lost = lost;
    if (this.current) this.changed();
  }
  select(id: string, byReader = false): void {
    if (!this.current?.items.some((entry) => entry.id === id)) return;
    this.chosen = id;
    this.settle();
    this.changed();
    if (byReader) {
      this.options.focus('ai-compare-item-title');
      this.options.reveal('ai-compare-item');
    }
  }
  stop(): void { this.cancel.stop(); }
}
