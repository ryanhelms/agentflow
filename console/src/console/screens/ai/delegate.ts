/**
 * The delegated-sessions view of the AI sessions page, without its component: one part of the
 * repository's "ai" state (AIState.Delegations), which delegation is selected, the requests
 * that wait in it, the stream's state and what is announced. A delegated session runs in
 * another repository; the view answers none of its requests and sends one request, the
 * cancel, through its CancelFlow (docs/design/ui/ai-delegate.md).
 */
import { plural } from '../../text/untrusted';
import { Observed } from '../observed';
import { CancelFlow, type CancelOptions } from './cancel';
import { onWindows, read, type Delegation, type DelegationsState } from './delegate-model';
import type { PageFocus } from './history';
import type { Ask } from './model';

export interface DelegateOptions extends PageFocus, CancelOptions {
  /** Bring the element with this ID into view. */
  reveal(id: string): void;
  /** Whether the AI sessions page is the one in view. */
  visible(): boolean;
}

/** A request that waits, with the session it waits in. key stays the same while the request is the same. */
export interface AskCard { key: string; session: string; ask: Ask }

export const where = (entry: Pick<Delegation, 'target'>): string => entry.target || 'another repository';

export class DelegateController extends Observed {
  /** The readers, for the browser fixture. */
  readonly read = read;
  readonly cancel: CancelFlow;
  private current: DelegationsState | null = null;
  private chosen = '';
  private lost = false;
  private platform = onWindows(globalThis.navigator);
  /** The cards of the selected delegation, in the order the requests arrived. */
  private shown: AskCard[] = [];
  private shownFor = '';
  /** By delegation ID: the waiting requests already announced. */
  private readonly told = new Map<string, number>();
  /** Bumped when the page comes into view, so a stream that follows its end shows it. */
  opened = 0;

  constructor(private readonly options: DelegateOptions) {
    super();
    this.cancel = new CancelFlow({ sending: 'Asking the session to stop…', sent: 'Cancel sent. The session stops within a few seconds.' }, options);
  }

  get state(): DelegationsState | null { return this.current; }
  get selected(): string { return this.chosen; }
  get offline(): boolean { return this.lost; }
  get cards(): readonly AskCard[] { return this.shown; }
  /** Whether the AI sessions page is the one in view. */
  get visible(): boolean { return this.options.visible(); }
  /** For the browser test and the fixture: the platform. */
  get windows(): boolean { return this.platform; }
  set windows(value: boolean) { this.platform = value === true; if (this.current) this.changed(); }
  item(): Delegation | null { return this.current?.items.find((entry) => entry.id === this.chosen) ?? null; }
  get running(): number { return this.current?.items.filter((entry) => entry.view.live).length ?? 0; }
  get waiting(): number { return this.current?.items.reduce((sum, entry) => sum + entry.waiting, 0) ?? 0; }

  /** Keep the selection on a delegation that is listed, and the cards on the requests that still wait. */
  private settle(): void {
    const items = this.current?.items ?? [];
    if (this.current && !items.some((entry) => entry.id === this.chosen)) {
      if (this.chosen && this.options.holds('ai-delegate-item')) this.options.focus('ai-delegate-title');
      this.chosen = (items.find((entry) => entry.waiting) ?? items.find((entry) => entry.view.live) ?? items[0])?.id ?? '';
    }
    const entry = this.item(), session = entry?.session;
    this.cancel.aim(entry ? { id: entry.cancel || entry.id, can: Boolean(entry.cancel) } : { id: '', can: false });
    // A card keeps its place while its request waits, and a new one goes below the others.
    const wanted = new Map<string, AskCard>();
    if (entry?.waiting && entry.view.live && session) for (const ask of session.asks) wanted.set(session.id + '/' + ask.id + '/' + ask.fingerprint, { key: '', session: session.id, ask });
    const kept = this.shownFor === this.chosen ? this.shown.filter((card) => wanted.has(card.key)) : [];
    const have = new Set(kept.map((card) => card.key));
    this.shown = [...kept, ...[...wanted].filter(([key]) => !have.has(key)).map(([key, card]) => ({ ...card, key }))];
    this.shownFor = this.chosen;
  }

  /** Show the ai state. With flash, changes are announced. A value that is no state keeps the last one. */
  show(raw: unknown, flash = false): DelegationsState | null {
    const next = read.state(raw);
    if (!next) return this.current;
    const before = flash ? this.current : null, open = this.options.visible();
    const old = new Map((before?.items ?? []).map((entry) => [entry.id, entry]));
    const said: { text: string; always?: boolean }[] = [];
    for (const entry of next.items) {
      const was = old.get(entry.id), heard = this.told.get(entry.id) ?? 0;
      this.told.set(entry.id, entry.waiting);
      if (!before) continue;
      // A request that waits is said on every page: nobody else answers it.
      if (entry.waiting > heard) said.push({ text: 'The session delegated to ' + where(entry) + ' waits for an answer. It can be answered only in that repository' + (open ? '' : '. The AI sessions page shows the command'), always: true });
      if (!was) said.push({ text: 'Delegation to ' + where(entry) + ' started' });
      else if (was.view.label !== entry.view.label && entry.view.label !== 'Waiting for an answer') said.push({ text: 'Delegation to ' + where(entry) + ': ' + entry.view.label.toLowerCase() });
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
  /** The page opened or closed: output that arrived while it was closed shows its end. */
  tick(): void {
    this.opened++;
    if (this.current) this.changed();
  }
  select(id: string, byReader = false): void {
    if (!this.current?.items.some((entry) => entry.id === id)) return;
    this.chosen = id;
    this.settle();
    this.changed();
    if (byReader) {
      this.options.focus('ai-delegate-item-title');
      this.options.reveal('ai-delegate-item');
    }
  }
  stop(): void { this.cancel.stop(); }
}
