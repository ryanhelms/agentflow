/**
 * The draft view of the AI sessions page, without its component (docs/design/ui/ai-draft.md).
 * It shows two parts of the repository's "ai" state from the event stream: the features and the
 * drafts. The page sends three requests: POST api/ai/draft asks Agentflow what a draft would
 * send, POST api/ai/draft/confirm sends it, and the cancel command stops a draft. Only the first
 * answers with data: the manifest, which lists what would be sent and never holds the data.
 *
 * The page applies nothing. A finished draft shows each candidate's command to copy into a
 * terminal, where the command's own checks run.
 *
 * The request moves through five steps (GoF State): nothing open, compose, preparing, confirm
 * and sending. Send answers only where its button has stood still for a moment, so a click that
 * was meant for something else sends nothing.
 */
import { bytes, list, plural, record, shown, text } from '../../text/untrusted';
import { Observed } from '../observed';
import {
  armAfter, cancellable, confirmFor, confirmForm, forgetAfter, forgetTurnAfter, maxHint, maxText, read as draftReaders, startWithin, stateView, threadForm,
  type Draft, type DraftsState, type Feature, type Manifest, type Plan, type Route,
} from './draft-model';
import type { PageFocus } from './history';
import { aiState, raisedNote } from './model';
import { said as wroteWhat } from './written';

export type DraftStep = '' | 'compose' | 'preparing' | 'confirm' | 'sending';
/** The line that says what happened to the request. */
export interface Note { text: string; bad: boolean }
/** The list the reader decides on. over: the time to send ran out, and the page said so. */
export interface Asking {
  id: string; manifest: Manifest | null; route: Route | null; warning: string; start: Plan | null;
  until: number; armedAt: number; place: string; said: string; over: boolean;
}
/** A draft this page sent that the stream has not shown yet. host and gone: the session a turn is queued on, and the newest record of a dropped turn it had then. */
interface Pending { feature: string; at: number; known: Set<string>; auto: boolean; session: boolean; host: string; gone: number }
export interface DraftCancel { session: string; state: '' | 'sending' | 'sent' | 'failed'; message: string }

export interface DraftOptions extends PageFocus {
  /** Bring the element with this ID into view. */
  reveal(id: string): void;
  announce(message: string): void;
  /** Whether the AI sessions page is the one in view. */
  visible(): boolean;
  /** Whether keyboard focus is on no control at all. */
  idle(): boolean;
  /** Send a request to the console. A refusal rejects with the console's code, message and fix. */
  request(path: string, body: unknown): Promise<unknown>;
  /** Ask a draft to stop. It answers with no data. */
  cancel(session: string): Promise<void>;
  /** What the reader typed into the field with this ID. */
  value(id: string): string;
  /** Where the element with this ID is on the page, or "" when it is not shown. */
  place(id: string): string;
  /** Whether the reader's browser runs on Windows. */
  windows: boolean;
  now?(): number;
  /** How long Send waits after it appeared or moved. */
  arm?: number;
}

export const autoNote = 'The draft started without a question, because your autonomy settings allow that. What it sent is listed on the draft.';

/** Where the draft would run, said once in the announcement and shown next to Send. */
export function goingSentence(route: Route, start: Plan | null): string {
  if (route.target === 'session') return 'It would run as a turn of the agentflow session in this worktree.';
  if (route.target === 'new') return start ? 'Send starts a new session in this worktree, not only a draft. Read what that session may use.' : 'It would run in a new session in this worktree, which asks before every write and command.';
  if (route.target === 'draft') return 'It would run in a fresh draft session that cannot change files.';
  return 'It would run in a place this console does not know.';
}

/** Why Send is not offered for a route that starts a session: the page must show all that the session may use. */
export function startBlocked(route: Route | null, start: Plan | null, feature: string): string {
  if (!start && route?.target !== 'new') return '';
  if (!start) return 'The console did not say what the new session may use, so this page cannot start it. Run agentflow ai draft ' + feature + ' in a terminal instead: it shows the session before it asks you.';
  // A plan without a route has no place on the page, so it is not shown: the same answer.
  if (!start.complete || !route) return 'This page cannot show all of what the new session may use as it is (marked �), so it cannot start it. Run agentflow ai draft ' + feature + ' in a terminal instead.';
  return '';
}

/** What the console said about a request it refused: its own code, message and fix, or the error's text. */
function refusal(error: unknown): Note {
  const fields = record(error), body = record(fields?.body);
  const message = shown(body?.message, 400) || shown(fields?.message, 300) || 'The console did not say why.';
  const fix = shown(body?.fix, 400);
  return { text: 'Nothing was sent. ' + message + (fix ? ' ' + fix : ''), bad: true };
}

/** The newest record of a dropped queued turn in a session's stream; 0 when it has none. */
function droppedIn(raw: unknown, id: string): number {
  const host = id ? list(record(raw)?.sessions).map(record).find((each) => each?.id === id) : null;
  return Math.max(0, ...list(host?.items).map(record).map((entry) => entry && record(entry.dropped) && typeof entry.seq === 'number' && Number.isSafeInteger(entry.seq) ? entry.seq : 0));
}

const NO_NOTE: Note = { text: '', bad: false };
const NO_CANCEL: DraftCancel = { session: '', state: '', message: '' };

export class DraftController extends Observed {
  /** The readers of the "ai" state, for the fixture. */
  readonly read = draftReaders;
  private current: DraftsState | null = null;
  private raw: unknown = null;
  private offlineNow = false;
  private at: DraftStep = '';
  private chosenFeature = '';
  private line: Note = NO_NOTE;
  private confirm: Asking | null = null;
  private pending: Pending | null = null;
  private chosen = '';
  private stopping: DraftCancel = NO_CANCEL;
  private onWindows: boolean;
  /** Drafts this page sent, and those it started without a question (autonomy "auto"). */
  private readonly mine = new Set<string>();
  private readonly unasked = new Set<string>();
  /** By session ID: the turn whose note raised a listed session's ceiling, or 0. */
  private raised = new Map<string, number>();
  /** Counts the requests, so an answer that arrives after the reader moved on is dropped. */
  private sequence = 0;
  private opened = 0;
  private ticker = 0;
  private armTimer = 0;
  /** What to do once the page shows the change: keyboard focus on a part that is there by then. */
  private after: Array<() => void> = [];

  constructor(private readonly options: DraftOptions) {
    super();
    this.onWindows = options.windows;
  }

  private now(): number { return this.options.now ? this.options.now() : Date.now(); }
  private get armFor(): number { return Number.isFinite(this.options.arm) ? Number(this.options.arm) : armAfter; }

  get state(): DraftsState | null { return this.current; }
  get selected(): string { return this.chosen; }
  get step(): DraftStep { return this.at; }
  /** The feature the open request is for. */
  get feature(): string { return this.chosenFeature; }
  /** Counts the requests the reader opened: the fields of a new one start empty. */
  get request(): number { return this.opened; }
  /** For the browser test and the fixture too: the list the reader decides on. */
  get asking(): Asking | null { return this.confirm; }
  get windows(): boolean { return this.onWindows; }
  set windows(value: boolean) {
    this.onWindows = value === true;
    if (this.current) this.draw();
  }
  get offline(): boolean { return this.offlineNow; }
  get note(): Note {
    if (this.pending && !this.pending.session && !this.line.bad && this.now() - this.pending.at > startWithin) return { text: 'The draft has not shown up yet. The console accepted it, so it may still start.', bad: false };
    return this.line;
  }
  item(): Draft | null { return this.current?.drafts.find((each) => each.key === this.chosen) ?? null; }
  offered(id: string): Feature | null { return this.current?.features.find((each) => each.id === id && each.available) ?? null; }
  /** The cancel of this draft, when the reader asked for one. */
  cancelOf(each: Draft): DraftCancel { return this.stopping.session === each.id ? this.stopping : NO_CANCEL; }
  startedUnasked(each: Draft): boolean { return this.unasked.has(each.key); }
  /** Whether the Sessions list shows the stream of this session. */
  hasSession(id: string): boolean { return this.raised.has(id); }
  raisedAt(id: string): number { return this.raised.get(id) ?? 0; }
  /** Whether Send waits: it appeared or moved a moment ago. */
  get waits(): boolean { return this.at !== 'sending' && Boolean(this.confirm) && this.now() < (this.confirm?.armedAt ?? 0); }

  // ---- Drawing ----

  /** What time alone changes: the page stops waiting for a draft, and the time to send runs out. */
  private expire(): void {
    const pending = this.pending;
    if (pending && this.now() - pending.at > (pending.session ? forgetTurnAfter : forgetAfter)) {
      this.pending = null;
      if (!this.line.bad) this.line = NO_NOTE;
    }
    const asking = this.confirm;
    if (asking && (this.at === 'confirm' || this.at === 'sending') && asking.until - this.now() <= 0 && !asking.over) {
      // Said once; focus stays on a control that is still there.
      asking.over = true;
      this.options.announce('The time to send ran out. Nothing was sent.');
      if (this.options.holds('ai-draft-send')) this.options.focus('ai-draft-discard');
    }
  }
  /** One timer runs once a second while the reader decides or the page waits for a draft it sent, and the page is open. */
  private count(): void {
    const counting = this.options.visible() && Boolean((this.at === 'confirm' && this.confirm) || this.pending);
    if (counting && !this.ticker) this.ticker = window.setInterval(() => { this.draw(); }, 1000);
    if (!counting && this.ticker) {
      window.clearInterval(this.ticker);
      this.ticker = 0;
    }
  }
  private draw(then?: () => void): void {
    this.expire();
    if (then) this.after.push(then);
    this.changed();
    this.count();
  }
  /**
   * The page shows the last change. Keyboard focus goes where the change asked, and Send's place
   * is read: a button that moved waits again from now, so only a recent move refuses a click.
   */
  settled(): void {
    for (const run of this.after.splice(0)) run();
    const asking = this.confirm;
    window.clearTimeout(this.armTimer);
    if (!asking || (this.at !== 'confirm' && this.at !== 'sending')) return;
    const place = this.options.place('ai-draft-send'), t = this.now();
    if (place && place !== asking.place) {
      const moved = Boolean(asking.place) && asking.armedAt < t + this.armFor;
      if (asking.place) asking.armedAt = Math.max(asking.armedAt, t + this.armFor);
      asking.place = place;
      if (moved) this.quiet(() => { this.changed(); });
    }
    if (this.waits) this.armTimer = window.setTimeout(() => { this.draw(); }, asking.armedAt - t + 20);
  }

  /** Put keyboard focus on a part and bring it into view. */
  private goTo(id: string): void {
    this.options.focus(id);
    this.options.reveal(id);
  }

  // ---- Asking for a draft ----

  open(id: string): void {
    if (this.at === 'sending' || !this.offered(id)) return;
    this.sequence++;
    this.opened++;
    this.chosenFeature = id;
    this.at = 'compose';
    this.confirm = null;
    this.line = NO_NOTE;
    this.draw();
    this.goTo('ai-draft-compose-title');
  }
  close(): void {
    this.sequence++;
    this.at = '';
    this.confirm = null;
    this.line = NO_NOTE;
    this.draw();
  }
  private fail(message: string, id: string): void {
    this.line = { text: message, bad: true };
    this.draw();
    this.goTo(id);
  }
  async prepare(): Promise<void> {
    if (this.at !== 'compose') return;
    const value = (id: string): string => this.options.value(id).trim();
    const input: { text?: string; thread?: string; hint?: string } = {};
    if (this.chosenFeature === 'ticket') {
      input.text = value('ai-draft-text');
      if (!input.text) return this.fail('Write a description first.', 'ai-draft-text');
      if (bytes(input.text) > maxText) return this.fail('The description is too long.', 'ai-draft-text');
    }
    if (this.chosenFeature === 'reply' && value('ai-draft-thread')) {
      input.thread = value('ai-draft-thread');
      if (!threadForm.test(input.thread)) return this.fail('This does not look like a thread ID.', 'ai-draft-thread');
    }
    if (value('ai-draft-hint')) {
      input.hint = value('ai-draft-hint');
      if (bytes(input.hint) > maxHint) return this.fail('The hint is too long.', 'ai-draft-hint');
    }
    const turn = ++this.sequence, asked = this.chosenFeature;
    const known = new Set((this.current?.drafts ?? []).map((each) => each.key));
    this.at = 'preparing';
    this.line = { text: 'Agentflow is gathering what this draft would send. Nothing is sent yet.', bad: false };
    this.draw();
    let answer: unknown = null, failed: Note | null = null;
    try { answer = await this.options.request('api/ai/draft', { feature: asked, input }); }
    catch (error) { failed = refusal(error); }
    if (turn !== this.sequence) return; // the reader closed the request or began another
    if (failed) {
      this.at = 'compose';
      this.line = failed;
      this.draw();
      return;
    }
    const fields = record(answer), id = text(fields?.confirm);
    if (!fields || !id) {
      // 202: the reader's autonomy settings start drafts without a question.
      this.pending = { feature: asked, at: this.now(), known, auto: true, session: false, host: '', gone: 0 };
      this.at = '';
      this.line = { text: autoNote, bad: false };
      this.draw();
      this.options.focus('ai-draft-title');
      this.options.reveal('ai-draft-status');
      return;
    }
    // Where the draft would run, and for a session a person started the allow-rules warning, both Agentflow's
    // words. An older console sends neither: the draft then runs in a fresh draft session.
    const going = record(fields.route) ? draftReaders.route(fields.route, '') : null;
    const warning = shown(fields.warning, 600);
    // A New route starts a session, and "start" is that session's plan.
    const start = draftReaders.plan(fields.start);
    this.confirm = { id: confirmForm.test(id) ? id : '', manifest: draftReaders.manifest(fields.manifest), route: going, warning, start, until: this.now() + confirmFor, armedAt: this.now() + this.armFor, place: '', said: '', over: false };
    this.at = 'confirm';
    this.line = NO_NOTE;
    this.draw();
    this.goTo('ai-draft-confirm-title');
    const blocked = startBlocked(going, start, asked);
    this.options.announce('Nothing has been sent yet. Read what this draft would send, then choose Send or Discard.' + (going ? ' ' + goingSentence(going, start) : '') + (warning ? ' ' + warning : '')
      + (start?.files.length ? ' Warning: ' + plural(start.files.length, 'control file') + ' changed. The harness loads ' + (start.files.length === 1 ? 'it' : 'them') + ' when it starts.' : '')
      + (blocked ? ' ' + blocked : ''));
  }

  // ---- The reader's decision ----

  discard(): void {
    if (this.at !== 'confirm') return;
    this.sequence++;
    const late = Boolean(this.confirm?.over);
    this.confirm = null;
    this.at = 'compose';
    this.line = { text: late ? 'The time to send ran out. Nothing was sent.' : 'Discarded. Nothing was sent.', bad: false };
    this.draw();
    this.goTo('ai-draft-compose-title');
  }
  async send(): Promise<void> {
    const asking = this.confirm;
    if (this.at !== 'confirm' || !asking || !asking.id || !asking.manifest?.complete || startBlocked(asking.route, asking.start, this.chosenFeature)) return;
    const t = this.now();
    if (asking.until - t <= 0) return this.draw();
    const place = this.options.place('ai-draft-send');
    if (place !== asking.place || t < asking.armedAt) {
      // The button appeared or moved a moment ago: this click may not be meant for it.
      const moved = place !== asking.place;
      asking.place = place;
      if (moved) asking.armedAt = t + this.armFor;
      asking.said = 'The button just ' + (moved ? 'moved' : 'appeared') + '. Read the list, then choose again.';
      return this.draw();
    }
    const turn = ++this.sequence, asked = this.chosenFeature, name = asking.manifest.name, route = asking.route, toSession = route?.target === 'session';
    const known = new Set((this.current?.drafts ?? []).map((each) => each.key));
    this.at = 'sending';
    asking.said = 'Sending…';
    this.draw();
    let failed: Note | null = null;
    try { await this.options.request('api/ai/draft/confirm', { confirm: asking.id }); }
    catch (error) { failed = refusal(error); }
    if (turn !== this.sequence) return;
    this.confirm = null;
    if (failed) {
      // The form is still filled in, so the reader can ask for the list again.
      this.at = 'compose';
      this.line = failed;
      this.draw();
      this.goTo('ai-draft-compose-title');
      return;
    }
    const host = toSession ? text(route?.session) : '';
    this.pending = { feature: asked, at: this.now(), known, auto: false, session: toSession, host, gone: droppedIn(this.raw, host) };
    this.at = '';
    // A turn's draft is listed only when the turn ends (the console's answer to a queued turn is 202 with nothing in it).
    this.line = { text: toSession
      ? 'Sent to ' + name + ' as a queued turn of the session in this worktree. Its draft appears under Drafts when that turn ends, which can take as long as the session\'s current turn. Cancel draft cannot stop it: only Cancel session on that session does.'
      : 'Sent to ' + name + '. The draft appears under Drafts when it starts.', bad: false };
    this.draw();
    this.options.focus('ai-draft-title');
    // After Send the list goes away and the page gets shorter. The line that says what happened stays in view.
    this.options.reveal('ai-draft-status');
  }

  // ---- The drafts ----

  select(key: string, byReader = false): void {
    if (!this.current?.drafts.some((each) => each.key === key)) return;
    this.chosen = key;
    this.draw();
    if (byReader) this.options.focus('ai-draft-item-title');
  }
  async stopDraft(each: Draft): Promise<void> {
    if (!cancellable(each)) return;
    this.stopping = { session: each.id, state: 'sending', message: 'Asking the draft to stop…' };
    this.draw();
    try {
      await this.options.cancel(each.id);
      this.stopping = { session: each.id, state: 'sent', message: 'Cancel sent. The draft stops within a few seconds.' };
    } catch (error) {
      this.stopping = { session: each.id, state: 'failed', message: 'The cancel was not sent. ' + (shown(record(error)?.message, 200) || 'The console did not say why.') };
    }
    this.draw();
  }

  // ---- The view ----

  /** Show the ai state. With flash, changes are announced. A value that is no state keeps the last one. */
  show(raw: unknown, flash = false): DraftsState | null {
    const next = draftReaders.state(raw);
    if (!next) return this.current;
    this.raw = raw;
    this.raised = new Map((aiState(raw)?.sessions ?? []).map((each) => {
      const note = each.items.map((entry) => entry.kind === 'info' ? raisedNote.exec(entry.text) : null).find(Boolean);
      return [each.id, note ? Number(note[1]) : 0] as const;
    }));
    const before = flash ? this.current : null, pending = this.pending;
    // The session dropped its queue after this page queued a turn on it: the turn never runs, so the page stops
    // waiting for its draft and says so. Every queued turn is dropped together.
    if (pending?.host && droppedIn(raw, pending.host) > pending.gone) {
      this.pending = null;
      // The status line is a live region: it says this once. The announcer would say it again.
      this.line = { text: 'The queued turn never ran: the session ended or dropped its queue first. No draft was written. The session\'s stream says why.', bad: true };
    }
    // A draft this page sent arrives as one the page has not seen, for the feature it asked.
    const waiting = this.pending;
    const born = waiting ? next.drafts.find((each) => !waiting.known.has(each.key) && each.feature === waiting.feature) : undefined;
    if (waiting && born) {
      this.mine.add(born.key);
      // The note that it started without a question moves to the draft, where it stays.
      if (waiting.auto) this.unasked.add(born.key);
      this.chosen = born.key;
      this.pending = null;
      if (!this.line.bad) this.line = NO_NOTE;
    }
    const old = new Map((before?.drafts ?? []).map((each) => [each.key, each]));
    const said: Array<{ text: string; always: boolean }> = [];
    if (before) {
      for (const each of next.drafts) {
        const was = old.get(each.key), view = stateView(each);
        // A report feature's result is said as what it is, not as "0 candidates".
        const ending = each.state === 'ready' && each.result ? ', ' + (wroteWhat(each.result.written) || plural(each.result.candidates.length, 'candidate')) : '';
        // A turn's draft is listed once it is written, so it never "starts" here.
        if (!was && each.turn) said.push({ text: each.label + ' draft from turn ' + each.turn + ': ' + view.label.toLowerCase() + ending, always: false });
        else if (!was) said.push({ text: each.label + ' draft started', always: false });
        else if (was.state !== each.state) said.push({ text: each.label + ' draft: ' + view.label.toLowerCase() + ending, always: this.mine.has(each.key) && !view.live });
      }
    }
    this.current = next;
    if ((this.at === 'compose' || this.at === 'preparing') && !this.offered(this.chosenFeature)) {
      this.sequence++;
      this.at = '';
      this.line = { text: 'This feature is no longer available, so the request was closed.', bad: true };
    }
    // Keep the selection on a draft that is listed: the one being written, else the newest.
    if (!next.drafts.some((each) => each.key === this.chosen)) this.chosen = (next.drafts.find((each) => stateView(each).live) ?? next.drafts[0])?.key ?? '';
    this.draw(born ? () => { if (this.options.holds('ai-draft-title') || this.options.idle()) this.options.focus('ai-draft-item-title'); } : undefined);
    const open = this.options.visible(), audible = said.filter((each) => each.always || open);
    if (audible.length) {
      const first = audible.slice(0, 3).map((each) => each.text);
      if (audible.length > first.length) first.push('and ' + plural(audible.length - first.length, 'more change'));
      this.options.announce(first.join('. ') + '.' + (open ? '' : ' Read it on the AI sessions page.'));
    }
    return this.current;
  }
  /** The stream's state. */
  status(next: { state: string }): void {
    this.offlineNow = next.state === 'offline';
    if (this.current) this.draw();
  }
  /** The page came into view or left it. */
  tick(): void {
    if (this.current) this.draw();
    else this.count();
  }
  stop(): void {
    window.clearInterval(this.ticker);
    window.clearTimeout(this.armTimer);
    this.ticker = 0;
  }
}
