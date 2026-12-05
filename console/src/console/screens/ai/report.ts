/**
 * The Reports view of the AI sessions page, without its component: the drafts of the three
 * report features (standup, eod and ci) in the repository's "ai" state, the changed files of
 * the sessions that received the work, and which report is selected. Every value arrives over
 * the stream, and the view sends no request: a report is requested and cancelled in the draft
 * view (docs/design/ui/ai-report.md).
 *
 * The draft view announces a draft that starts or changes state, so this view announces nothing.
 */
import { count, exact, list, record, text } from '../../text/untrusted';
import { Observed } from '../observed';
import { read as draftReaders, stateView, type Draft, type RouteTarget } from './draft-model';
import type { PageFocus } from './history';
import { aiState, raisedNote, sessionForm, type StateView } from './model';
import { maxFiles, reportFeatures, titles } from './written';

/** A report: a draft of a report feature, with its state in the words of this view. */
export interface Report extends Draft { view: StateView; title: string }
/** The changed files of a session the page lists. more counts the paths the page leaves out. */
export interface ChangedFiles { paths: string[]; more: number; ended: boolean }
export interface ReportState {
  items: Report[];
  /** By session ID: the files a listed session changed. */
  files: Map<string, ChangedFiles>;
  /** By session ID: how many files an ended session changed, from the history. */
  counts: Map<string, number>;
  /** Whether the daemon sends drafts at all: an older one does not. */
  offers: boolean;
}

/** Where the work went (aiwork.Route), in Agentflow's words: the name and what it means. */
export const routes: Record<RouteTarget, readonly [string, string]> = {
  draft: ['A fresh draft session', 'It ran in an empty folder with no tools, so it could not change files.'],
  session: ["A turn of this worktree's session", "The session already running in this worktree received it as its next turn. That session has the worktree's files and terminals."],
  new: ['A new session in this worktree', 'Agentflow started a session for it. That session asks you before every write and command.'],
  unknown: ['A place this console does not know', 'Update Agentflow to see what it means.'],
};

/** The session that could change files for this report: the one a routed draft ran in. */
export const worker = (each: Pick<Draft, 'route' | 'id'>): string => each.route.target === 'session' || each.route.target === 'new' ? each.route.session || each.id : '';

/** The part of AIState this view shows: the report drafts as the draft view reads them, and the changed files of the sessions the page knows. */
export function reportState(value: unknown): ReportState | null {
  const raw = record(value);
  if (!raw) return null;
  const items: Report[] = [], seen = new Set<string>(), files = new Map<string, ChangedFiles>(), counts = new Map<string, number>();
  for (const each of list(raw.drafts)) {
    const next = draftReaders.draft(each);
    if (!next || !reportFeatures.includes(next.feature) || seen.has(next.key)) continue;
    seen.add(next.key);
    // A session that received the work has the worktree's files, so in no state does a report it wrote, or is
    // writing, say that nothing is applied: the draft view's words for routed work, and where to look.
    const routed = next.route.target !== 'draft', view = stateView(next, routed);
    items.push({ ...next, view: routed ? { ...view, detail: view.detail + ' See where the work went, below.' } : view, title: titles[next.feature] ?? next.label });
  }
  for (const each of list(raw.sessions).map(record)) {
    const id = text(each?.id);
    if (!each || !sessionForm.test(id)) continue;
    const paths = list(each.changed_files).filter((path): path is string => typeof path === 'string' && path !== '');
    files.set(id, { paths: paths.slice(0, maxFiles).map((path) => exact(path, 1024)), more: Math.max(0, paths.length - maxFiles), ended: each.state === 'ended' });
  }
  for (const each of list(raw.history).map(record)) {
    const id = text(each?.session);
    if (each && sessionForm.test(id)) counts.set(id, count(each.changed_files));
  }
  return { items, files, counts, offers: Array.isArray(raw.drafts) };
}

/** What a report's route part needs to know of the session that received the work. */
export interface Where {
  /** The session, or "" when a draft session wrote the report. */
  id: string;
  /** Whether the Sessions list shows that session's stream. */
  listed: boolean;
  /** The turn whose note raised the report's own session's ceiling, or 0 when unknown. */
  raisedAt: number;
  files: ChangedFiles | undefined;
  /** How many files the ended session changed, when the history says. */
  kept: number | undefined;
}

export interface ReportOptions extends PageFocus {
  /** Bring the element with this ID into view. */
  reveal(id: string): void;
}

export class ReportController extends Observed {
  private current: ReportState | null = null;
  private chosen = '';
  /** By session ID: the turn whose note raised a listed session's ceiling, or 0. */
  private raised = new Map<string, number>();

  constructor(private readonly options: ReportOptions) { super(); }

  get state(): ReportState | null { return this.current; }
  get selected(): string { return this.chosen; }
  item(): Report | null { return this.current?.items.find((each) => each.key === this.chosen) ?? null; }
  /** How many reports are being written. */
  get running(): number { return this.current?.items.filter((each) => each.view.live).length ?? 0; }

  where(each: Report): Where {
    const id = worker(each);
    return { id, listed: Boolean(id) && this.raised.has(id), raisedAt: this.raised.get(each.id) ?? 0, files: this.current?.files.get(id), kept: this.current?.counts.get(id) };
  }

  /** Keep the selection on a report that is listed: the one being written, else the newest. */
  private settle(): void {
    if (!this.current || this.current.items.some((each) => each.key === this.chosen)) return;
    if (this.chosen && this.options.holds('ai-report-item')) this.options.focus('ai-report-title');
    this.chosen = (this.current.items.find((each) => each.view.live) ?? this.current.items[0])?.key ?? '';
  }

  /** Show the ai state. A value that is no state keeps the last one. */
  show(raw: unknown): ReportState | null {
    const next = reportState(raw);
    if (!next) return this.current;
    this.current = next;
    this.raised = new Map((aiState(raw)?.sessions ?? []).map((each) => {
      const note = each.items.map((entry) => entry.kind === 'info' ? raisedNote.exec(entry.text) : null).find(Boolean);
      return [each.id, note ? Number(note[1]) : 0] as const;
    }));
    this.settle();
    this.changed();
    return this.current;
  }
  select(key: string, byReader = false): void {
    if (!this.current?.items.some((each) => each.key === key)) return;
    this.chosen = key;
    this.changed();
    if (byReader) {
      this.options.focus('ai-report-item-title');
      this.options.reveal('ai-report-item');
    }
  }
}
