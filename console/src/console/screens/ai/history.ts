/**
 * The History and Usage views of the AI sessions page, without their components: what is kept,
 * which filters the reader chose, which entry is selected and how many rows are listed. The
 * components observe a controller and call its methods (docs/design/ui/ai-history.md).
 *
 * History is never announced: nothing in it waits for the reader. Only the result of a filter
 * the reader changed is said, once they pause.
 */
import { number, plural, record } from '../../text/untrusted';
import { Observed } from '../observed';
import { read as draftReaders } from './draft-model';
import { aiState } from './model';
import { kindFilters, maxFind, pageSize, read, type Entry, type HistoryState, type UsageRow, type UsageState } from './history-model';

/** The page, as far as a controller needs it: where keyboard focus is, and where to put it. */
export interface PageFocus {
  /** Whether keyboard focus is inside the element with this ID. */
  holds(id: string): boolean;
  /** Put keyboard focus on the element with this ID. */
  focus(id: string): void;
}
export interface HistoryOptions extends PageFocus {
  announce(message: string): void;
  /** Bring the element with this ID into view. */
  reveal(id: string): void;
}
export interface Filter { kind: string; harness: string; code: string; text: string }
export type FilterKey = 'kind' | 'harness' | 'code';
/** The options of one filter: [value, name]. */
export type Choices = readonly (readonly [string, string])[];

export class HistoryController extends Observed {
  /** The readers, for the browser fixture. */
  readonly read = read;
  private current: HistoryState | null = null;
  private chosen = '';
  private limit = pageSize;
  private readonly filters: Filter = { kind: '', harness: '', code: '', text: '' };
  /** What the Find field holds, as typed. */
  typed = '';
  /** The sessions and drafts other views of the page list now. */
  private sessions = new Set<string>();
  private drafts = new Set<string>();
  /** The name of each chosen option, so a chosen value stays an option when no kept entry has it any more. */
  private readonly names = new Map<FilterKey, string>();
  private saying = 0;

  constructor(private readonly options: HistoryOptions) { super(); }

  get state(): HistoryState | null { return this.current; }
  get selected(): string { return this.chosen; }
  get filter(): Filter { return { ...this.filters }; }
  get shown(): number { return this.limit; }
  get filtering(): boolean { return Boolean(this.filters.kind || this.filters.harness || this.filters.code || this.filters.text); }

  /** The kept entries the filters let through. */
  matches(): Entry[] {
    const f = this.filters;
    return (this.current?.items ?? []).filter((each) => (!f.kind || (f.kind === 'run' ? each.kind === '' : each.kind === f.kind))
      && (!f.harness || each.harness === f.harness) && (!f.code || (each.code || '-') === f.code) && (!f.text || each.words.includes(f.text)));
  }
  item(): Entry | null { return this.current?.items.find((each) => each.id === this.chosen) ?? null; }
  known(id: string): boolean { return Boolean(id) && Boolean(this.current?.items.some((each) => each.id === id)); }
  /** Whether the Sessions list shows this session's stream. */
  listed(each: Entry): boolean { return each.kind !== 'draft' && this.sessions.has(each.id); }
  /** Whether the draft view shows this draft. */
  drafted(each: Entry): boolean { return each.kind === 'draft' && this.drafts.has(each.id); }

  /** The options of the three selects. A value the reader chose stays an option while it is chosen. */
  choices(): Record<FilterKey, Choices> {
    const harnesses = new Map<string, string>(), codes = new Map<string, string>(), names = new Map<string, Set<string>>();
    for (const each of this.current?.items ?? []) {
      // One harness ID with two names is one option, under the ID.
      if (each.harness) names.set(each.harness, (names.get(each.harness) ?? new Set<string>()).add(each.name));
      codes.set(each.code || '-', each.view.label + (each.code ? ' (' + each.code + ')' : ''));
    }
    for (const [id, seen] of names) harnesses.set(id, seen.size === 1 ? [...seen][0] ?? id : id);
    const byName = (a: readonly [string, string], b: readonly [string, string]): number => a[1].localeCompare(b[1], 'en');
    const keep = (key: FilterKey, entries: Choices): Choices => {
      const value = this.filters[key];
      const all = value && !entries.some(([id]) => id === value) ? [...entries, [value, this.names.get(key) || value] as const] : entries;
      this.names.set(key, all.find(([id]) => id === value)?.[1] ?? '');
      return all;
    };
    return {
      kind: keep('kind', kindFilters),
      harness: keep('harness', [['', 'All harnesses'], ...[...harnesses].sort(byName)]),
      code: keep('code', [['', 'Any ending'], ...[...codes].sort(byName)]),
    };
  }

  /** The page of the list that is shown. The selected entry is always on it. */
  page(found: readonly Entry[]): Entry[] {
    this.limit = Math.max(this.limit, found.findIndex((each) => each.id === this.chosen) + 1);
    return found.slice(0, this.limit);
  }
  summary(found: readonly Entry[]): string {
    const all = this.current?.items.length ?? 0, left = this.current?.left ?? 0;
    if (left) return (this.filtering ? 'The filters show ' + found.length + ' of the ' + all + ' newest.' : 'The ' + all + ' newest ended sessions and drafts are listed.') + ' ' + number(left) + ' older ones are kept and not listed here.';
    return this.filtering ? 'The filters show ' + found.length + ' of ' + all + ' kept.' : plural(all, 'ended session or draft', 'ended sessions and drafts') + ' kept.';
  }

  /** Keep the selection on an entry the filters show. Focus leaves a part that goes away first. */
  private settle(): void {
    const any = Boolean(this.current?.items.length);
    if (!any) {
      if (this.options.holds('ai-history-body')) this.options.focus('ai-history-title');
      this.chosen = '';
      return;
    }
    const found = this.matches();
    if (!found.some((each) => each.id === this.chosen)) {
      if (this.chosen && this.options.holds('ai-history-item')) this.options.focus('ai-history-title');
      this.chosen = found[0]?.id ?? '';
    }
  }

  /** Show the ai state. A value that is no state keeps the last one. */
  show(raw: unknown): HistoryState | null {
    const next = read.state(raw);
    if (!next) return this.current;
    this.current = next;
    this.sessions = new Set((aiState(raw)?.sessions ?? []).map((each) => each.id));
    this.drafts = new Set((draftReaders.state(raw)?.drafts ?? []).map((each) => each.key));
    this.settle();
    this.changed();
    return this.current;
  }
  select(id: string, byReader = false): void {
    if (!this.known(id)) return;
    // A session the filters hide is shown by clearing them: the reader asked for it.
    if (!this.matches().some((each) => each.id === id)) this.clear();
    this.chosen = id;
    this.settle();
    this.changed();
    if (byReader) {
      this.options.focus('ai-history-item-title');
      this.options.reveal('ai-history-item');
    }
  }
  private clear(): void {
    Object.assign(this.filters, { kind: '', harness: '', code: '', text: '' });
    this.typed = '';
    this.limit = pageSize;
  }
  /** The reader changed a filter: the list starts again at its first page, and the count is said once they pause. */
  private refilter(): void {
    this.limit = pageSize;
    this.settle();
    this.changed();
    window.clearTimeout(this.saying);
    this.saying = window.setTimeout(() => { if (this.current) this.options.announce(this.summary(this.matches())); }, 400);
  }
  choose(key: FilterKey, value: string): void {
    this.filters[key] = value;
    this.refilter();
  }
  find(value: string): void {
    this.typed = value;
    this.filters.text = value.slice(0, maxFind).trim().toLowerCase();
    this.refilter();
  }
  reset(): void {
    this.clear();
    this.refilter();
    this.options.focus('ai-history-kind');
  }
  /** Show the next page. It answers with the place of the first new row. */
  more(): number {
    const from = this.limit;
    this.limit += pageSize;
    this.changed();
    return from;
  }
  stop(): void { window.clearTimeout(this.saying); }
}

export interface UsageTotals { sessions: number; failed: number; duration: number; costs: { currency: string; amount: number; sessions: number }[] }

export class UsageController extends Observed {
  readonly read = read;
  private current: UsageState | null = null;
  get state(): UsageState | null { return this.current; }
  /** Show the ai state. A value that is no state keeps the last one. Usage is never announced. */
  show(raw: unknown): UsageState | null {
    const next = record(raw) ? read.usage(raw) : null;
    if (!next) return this.current;
    this.current = next;
    this.changed();
    return this.current;
  }
}

/** The sums of the rows: a line per currency, never a sum across currencies. */
export function totals(rows: readonly UsageRow[]): UsageTotals {
  const total = { sessions: 0, failed: 0, duration: 0 }, costs = new Map<string, { currency: string; amount: number; sessions: number }>();
  for (const each of rows) {
    total.sessions += each.sessions; total.failed += each.failed; total.duration += each.duration;
    for (const cost of each.costs) {
      const sum = costs.get(cost.currency) ?? { currency: cost.currency, amount: 0, sessions: 0 };
      sum.amount += cost.amount; sum.sessions += cost.sessions;
      costs.set(cost.currency, sum);
    }
  }
  return { ...total, costs: [...costs.values()] };
}
