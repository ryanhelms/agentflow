/**
 * The Sessions view of the AI sessions page, without its component (docs/design/ui/ai-panel.md).
 * It shows one repository-wide state from the event stream: this repository's ACP sessions.
 * Every value arrives over the stream. The page sends two requests and neither answers with
 * data: the reader's answer to what an agent asks, and a cancel. It starts no session.
 *
 * Everything a session says is untrusted: the agent's messages, thoughts, titles, option names,
 * paths, command lines, diffs and terminal output. A permission card shows what Agentflow
 * resolved in Agentflow's own words, and the agent's wording apart from it, marked as the
 * agent's.
 */
import { plural, shown } from '../../text/untrusted';
import { Observed } from '../observed';
import { CancelFlow } from './cancel';
import type { PageFocus } from './history';
import { aiState, askHeading, cancellable, confirmWithin, raisedNote, stateView, type AiSessions, type Ask, type Requester, type Session } from './model';
import type { StreamBlock } from './stream';

export type Decision = 'allow' | 'reject';
/** One request that waits for the reader, with what the page did about it. */
export interface AskCard {
  key: string; session: string; worktree: string; ask: Ask;
  /** The answer that was sent and that the stream has not confirmed yet. */
  pending: '' | Decision;
  failure: string;
  sent: number;
  /** The moment of the clock the page said last: the last minute, or the end. */
  said: '' | 'soon' | 'over';
  seen: boolean;
}
/** The stream's state, for the note above the sessions. offline is a reason's own sentence, or "". */
export interface StreamFacts { state: string; offline?: string; ready?: boolean; present?: boolean }

export interface SessionsOptions extends PageFocus {
  /** Bring the element with this ID into view. */
  reveal(id: string): void;
  announce(message: string): void;
  /** Whether the AI sessions page is the one in view. */
  visible(): boolean;
  /** Send the reader's answer to a request. It answers with no data. */
  respond(answer: { session: string; ask: string; decision: Decision; fingerprint: string }): Promise<void>;
  /** Ask a session to stop. It answers with no data. */
  cancel(session: string): Promise<void>;
  now?(): number;
  /** How long "Cancel sent" stands before the page offers to send it again. */
  retryAfter?: number;
}

/** The turn whose note says it raised the ceiling, or 0 when that note is not in the items the stream still keeps. */
export function raisedTurn(item: Pick<Session, 'items'>): number {
  for (const entry of item.items) {
    const found = entry.kind === 'info' ? raisedNote.exec(entry.text) : null;
    if (found) return Number(found[1]);
  }
  return 0;
}
export function limitsText(item: Pick<Session, 'startedBy'>, raised: number): string {
  if (item.startedBy !== 'person') return 'An agent started this session. Everything except reading inside the worktree asks you first.';
  if (raised) return 'From turn ' + raised + ' on, everything except reading inside the worktree asks you first. That turn came from someone other than you.';
  return 'Everything except reading inside the worktree asks you first.';
}
export function turnsText(item: Pick<Session, 'turns' | 'queued' | 'state'>): string {
  const ran = item.turns ? plural(item.turns, 'turn') + (item.state === 'ended' ? '' : ' so far') : '';
  return [ran, item.queued ? item.queued + ' queued' : ''].filter(Boolean).join(' · ');
}
/** Why a queued turn never ran: the code that ended the session or its queue. */
export const droppedText = (code: string): string => code === 'cancelled' ? 'the session was cancelled first.' : 'the session or its queue ended first.' + (code ? ' Reason code ' + code + '.' : '');
export const requesterText: Partial<Record<Requester, string>> = { person: 'Asked by you.', agent: 'Asked by an agent.', console: 'Asked from this console.' };

/** A block of a session's stream. A turn's start, a queued turn that never ran and the note that raised the ceiling are blocks of their own. */
export interface SessionBlock extends StreamBlock {
  turn?: number;
  /** The session's first turn: its prompt has its own place on the page. */
  first?: boolean;
  /** Agentflow routed draft work to this turn. */
  routed?: boolean;
  /** The routed turn ran under the reader's allow rules. */
  own?: boolean;
  by?: Requester;
  code?: string;
}

/** What a session did, as the blocks its stream shows, with the start of each follow-up turn. */
export function sessionBlocks(item: Session): SessionBlock[] {
  const tools = new Map(item.tools.map((call) => [call.id, call]));
  const terminals = new Map(item.terminals.map((terminal) => [terminal.id, terminal]));
  const out: SessionBlock[] = [], drawn = new Set<string>();
  // Each prompt after the first starts a follow-up turn. The items carry no turn number, so turns are
  // counted in order, and only while the stream still starts at the session's first prompt.
  const counted = !item.truncated;
  const many = item.turns > 1 || item.items.filter((entry) => entry.kind === 'prompt').length > 1;
  // A person's session runs under their allow rules until a turn raises the ceiling; a session Agentflow
  // started for routed work asks from its first turn.
  const raised = raisedTurn(item);
  const ownRules = (turn: number): boolean => item.startedBy === 'person' && (item.ceiling !== 'confirm' || (raised > 0 && turn < raised));
  let prompts = 0;
  for (const entry of item.items) {
    // The plan and usage have their own places on the page, and so has the first prompt.
    if (entry.kind === 'usage') continue;
    if (entry.kind === 'prompt') {
      prompts++;
      const first = counted && prompts === 1;
      if (first && !many) continue;
      // A stored turn number wins over counting, which stops when older output is cut.
      const turn = entry.turn || (counted ? prompts : 0);
      const routed = turn > 1 && item.routed.has(turn);
      out.push({ key: 'p' + entry.seq, kind: 'turn', turn, first, routed, own: routed && ownRules(turn), by: entry.requester, text: first ? '' : entry.text });
      continue;
    }
    const last = out[out.length - 1];
    if (entry.kind === 'message' || entry.kind === 'thought') {
      // The agent sends text in pieces; pieces in a row are one text.
      if (last && last.kind === entry.kind) last.text += entry.text;
      else out.push({ key: entry.kind[0] + String(entry.seq), kind: entry.kind, text: entry.text });
      continue;
    }
    if (entry.kind === 'tool' && entry.toolCall) {
      // One card per tool call, at its first item; later items update it.
      if (drawn.has(entry.toolCall)) continue;
      drawn.add(entry.toolCall);
      const call = tools.get(entry.toolCall) ?? null;
      out.push({ key: 't' + entry.toolCall, kind: 'tool', call, terminal: call?.terminal ? terminals.get(call.terminal) ?? null : null, text: entry.text });
      continue;
    }
    if (entry.kind === 'plan' && last?.kind === 'plan') continue;
    // A queued turn that never ran.
    if (entry.dropped) {
      out.push({ key: 'd' + entry.seq, kind: 'dropped', turn: entry.dropped.turn, code: entry.dropped.code, by: entry.requester, text: '' });
      continue;
    }
    // The session host's note that a turn raised the ceiling. Agentflow writes every info item; an agent cannot.
    out.push({ key: 'i' + entry.seq, kind: entry.kind === 'info' && raisedNote.test(entry.text) ? 'ceiling' : entry.kind, text: entry.text });
  }
  return out;
}

const askKey = (item: Session, ask: Ask): string => item.id + '/' + ask.id + '/' + ask.fingerprint;
const waitingIn = (state: AiSessions | null): number => state?.sessions.reduce((sum, item) => sum + item.asks.length, 0) ?? 0;
const CANCEL_WORDS = { sending: 'Asking the session to stop…', sent: 'Cancel sent. The session stops within a few seconds.', late: 'The session has not stopped yet. You can send the cancel again.' };

export class SessionsController extends Observed {
  private current: AiSessions | null = null;
  private live: StreamFacts = { state: 'connecting' };
  private chosen = '';
  /** The session the cards and the highlights were last worked out for. */
  private shownFor = '';
  /** The cards of the selected session, in the order the requests arrived. */
  private shown: AskCard[] = [];
  /** The requests already announced. */
  private readonly known = new Set<string>();
  /** By session ID: what its Cancel was last told. It is kept per session, so a cancel that was sent is still known when the reader looks at another session and comes back. */
  private readonly cancels = new Map<string, CancelFlow>();
  /** When a part was last highlighted, by part: "row:ID", "tag:ID", "state" and "card:KEY". */
  private readonly marks = new Map<string, number>();
  private ticker = 0;
  /** The cancel of no session: nothing can be cancelled. */
  private readonly idle = new CancelFlow(CANCEL_WORDS, { send: async () => undefined, announce: () => undefined });
  /** Bumped when the page comes into view, so a stream that follows its end shows it. */
  opened = 0;

  constructor(private readonly options: SessionsOptions) { super(); }

  private now(): number { return this.options.now ? this.options.now() : Date.now(); }

  get state(): AiSessions | null { return this.current; }
  get selected(): string { return this.chosen; }
  get cards(): readonly AskCard[] { return this.shown; }
  get offline(): boolean { return this.live.state === 'offline'; }
  /** Whether the AI sessions page is the one in view. */
  get visible(): boolean { return this.options.visible(); }
  /** How many requests wait for the reader's answer, in every session. */
  get waiting(): number { return waitingIn(this.current); }
  item(): Session | null { return this.current?.sessions.find((each) => each.id === this.chosen) ?? null; }
  /** When this part was last highlighted, or 0. */
  marked(part: string): number { return this.marks.get(part) ?? 0; }
  /** The note above the sessions about the stream, or "". */
  get note(): string {
    const live = this.live;
    if (live.state === 'offline') return live.offline || 'Live updates are offline. ' + (this.current ? 'The page shows the last session states it received, and a session may have moved on.' : 'Sessions appear when they return.') + ' The console keeps retrying.';
    if (live.state === 'live' && live.ready && !live.present) return 'The live stream has no AI session state for this repository yet. It needs a console daemon that follows sessions: update Agentflow, then stop the console and open it again with agentflow ui.';
    return '';
  }
  /** The line under the heading: how many sessions, and what they wait for. */
  get summary(): string {
    const state = this.current;
    if (!state?.sessions.length) return '';
    const asks = this.waiting, running = state.sessions.filter((each) => stateView(each).live && each.state !== 'idle').length, between = state.sessions.filter((each) => each.state === 'idle').length;
    const parts = [plural(state.sessions.length, 'session')];
    if (running) parts.push(running + ' running');
    if (between) parts.push(between + ' between turns');
    if (asks) parts.push(plural(asks, 'request waits', 'requests wait') + ' for your answer');
    return parts.join(' · ') + '.' + (state.maxRunning ? ' You are running ' + state.running + ' of at most ' + state.maxRunning + ' sessions on this computer.' : '');
  }

  /** The cancel of a session: its steps are kept while the session is listed. */
  cancelOf(item: Session | null): CancelFlow {
    if (!item) return this.idle;
    let flow = this.cancels.get(item.id);
    if (!flow) {
      flow = new CancelFlow(CANCEL_WORDS, { send: this.options.cancel, announce: this.options.announce, retryAfter: this.options.retryAfter });
      flow.aim({ id: item.id, can: cancellable(item) });
      this.cancels.set(item.id, flow);
    }
    return flow;
  }

  // ---- Drawing ----

  /** What time alone changes: an answer the stream has not confirmed can be given again, and the clock is said twice only, at the last minute and at the end. */
  private expire(): void {
    const at = this.now();
    for (const card of this.shown) {
      const left = card.ask.expires ? card.ask.expires - at : Infinity, moment = left <= 0 ? 'over' : left <= 60000 ? 'soon' : '';
      if (card.pending && at - card.sent > confirmWithin) {
        card.pending = '';
        card.failure = 'The session has not confirmed your answer yet. Your first answer may still count. You can answer again.';
      }
      if (card.seen && moment && card.said !== moment) {
        this.options.announce((moment === 'over' ? 'The time to answer ran out: ' : 'One minute left to answer: ') + askHeading(card.ask).toLowerCase() + '.');
      }
      card.said = moment;
      card.seen = true;
    }
  }
  /** One timer runs once a second while a card counts down and the page is open, and stops otherwise. A tick is never highlighted or announced. */
  private count(): void {
    const counting = this.shown.length > 0 && this.options.visible();
    if (counting && !this.ticker) this.ticker = window.setInterval(() => { this.draw(); }, 1000);
    if (!counting && this.ticker) {
      window.clearInterval(this.ticker);
      this.ticker = 0;
    }
  }
  private draw(): void {
    this.expire();
    this.changed();
    this.count();
  }
  private mark(part: string): void { this.marks.set(part, this.now()); }

  /** Keep the cards on the requests of the selected session that still wait. A card keeps its place, and a new one goes below the others, so those do not move. */
  private reconcile(flash: boolean): void {
    const item = this.item(), fresh = this.shownFor !== this.chosen;
    this.shownFor = this.chosen;
    const wanted = new Map<string, Ask>(item ? item.asks.map((ask) => [askKey(item, ask), ask]) : []);
    const kept = fresh ? [] : this.shown.filter((card) => wanted.has(card.key));
    for (const card of kept) {
      const next = wanted.get(card.key);
      if (next) card.ask.expires = next.expires;
    }
    const have = new Set(kept.map((card) => card.key)), added: AskCard[] = [];
    if (item) {
      for (const [key, ask] of wanted) {
        if (have.has(key)) continue;
        added.push({ key, session: item.id, worktree: item.worktree, ask, pending: '', failure: '', sent: 0, said: '', seen: false });
        if (flash && !fresh) this.mark('card:' + key);
      }
    }
    this.shown = [...kept, ...added];
  }

  // ---- The reader's answer ----

  /**
   * Answer a request. waits: the card's buttons appeared or moved a moment ago. unread: how many
   * lines of a write's change are still below the edge of its box, or -1 when the box is not laid out.
   */
  async answer(key: string, decision: Decision, waits: boolean, unread: number): Promise<void> {
    const card = this.shown.find((each) => each.key === key);
    if (!card) return;
    const ask = card.ask, { announce } = this.options;
    if (card.pending) return announce('Your answer is on its way.');
    if (ask.expires && this.now() >= ask.expires) return announce('The time to answer ran out.');
    if (waits) return announce('The buttons just appeared or moved. Read the request, then answer.');
    if (decision === 'allow' && !ask.canAllow) return;
    if (decision === 'allow' && unread) return announce('Read the change to its end first. Scroll the box under Change, then allow.');
    card.pending = decision;
    card.failure = '';
    card.sent = this.now();
    this.draw();
    try {
      await this.options.respond({ session: card.session, ask: ask.id, decision, fingerprint: ask.fingerprint });
      announce(decision === 'allow' ? 'Allow once sent.' : 'Reject sent.');
    } catch (error) {
      card.pending = '';
      card.failure = 'Your answer was not sent. ' + (error instanceof Error && shown(error.message, 200) || 'The console did not say why.');
      announce(card.failure);
    }
    this.draw();
  }

  // ---- The page ----

  /** What to say about a live change: a new request, a session that started and a change of state. */
  private changes(before: AiSessions | null, after: AiSessions): Array<{ text: string; always?: boolean }> {
    const old = new Map((before?.sessions ?? []).map((each) => [each.id, each])), open = this.options.visible();
    const out: Array<{ text: string; always?: boolean }> = [];
    for (const item of after.sessions) {
      const was = old.get(item.id);
      for (const ask of item.asks) {
        const key = askKey(item, ask);
        if (this.known.has(key)) continue;
        this.known.add(key);
        // A request is said on every page: it waits for the reader.
        if (before) out.push({ text: item.name + ' asks for your permission: ' + askHeading(ask).toLowerCase() + (open ? '' : '. Answer it on the AI sessions page'), always: true });
      }
      if (!before) continue;
      if (!was) { out.push({ text: 'Session ' + item.name + ' started' }); continue; }
      // One sentence per session and update. A new turn says so, in place of the change back to running it brings.
      const news: string[] = [], turned = item.turns > was.turns && item.turns > 1;
      if (turned) news.push('turn ' + item.turns + ' started');
      if (stateView(was).label !== stateView(item).label && item.state !== 'waiting' && !(turned && item.state === 'running')) news.push(stateView(item).label.toLowerCase());
      if (item.queued > was.queued) news.push(plural(item.queued, 'turn') + ' queued');
      if (item.ceiling === 'confirm' && was.ceiling !== 'confirm') news.push('everything except reading now asks you first');
      if (news.length) out.push({ text: 'Session ' + item.name + ': ' + news.join(', ') });
    }
    return out;
  }

  /** Show the ai state. With flash, values that differ from the ones on screen are highlighted and changes are announced. A value that is no state keeps the last one. */
  show(raw: unknown, flash = false): AiSessions | null {
    const next = aiState(raw);
    if (!next) return this.current;
    const before = this.current, said = this.changes(flash ? before : null, next);
    const old = new Map((before?.sessions ?? []).map((each) => [each.id, each]));
    this.current = next;
    // Keep the reader's session; choose one only when there is none.
    if (!next.sessions.some((each) => each.id === this.chosen)) {
      if (this.chosen && this.options.holds('ai-session')) this.options.focus('ai-title');
      this.chosen = (next.sessions.find((each) => each.asks.length) ?? next.sessions.find((each) => stateView(each).live) ?? next.sessions[0])?.id ?? '';
    }
    const fresh = this.shownFor !== this.chosen;
    for (const item of next.sessions) {
      const was = old.get(item.id);
      this.cancels.get(item.id)?.aim({ id: item.id, can: cancellable(item) });
      if (!flash || !before) continue;
      if (!was) this.mark('row:' + item.id);
      else if (stateView(was).label !== stateView(item).label) {
        this.mark('tag:' + item.id);
        if (item.id === this.chosen && !fresh) this.mark('state');
      }
    }
    for (const [id, flow] of this.cancels) {
      if (next.sessions.some((each) => each.id === id)) continue;
      flow.stop();
      this.cancels.delete(id);
    }
    this.reconcile(flash);
    this.draw();
    const open = this.options.visible(), audible = said.filter((each) => each.always || open).map((each) => each.text);
    if (audible.length) {
      const first = audible.slice(0, 3);
      if (audible.length > first.length) first.push('and ' + plural(audible.length - first.length, 'more change'));
      this.options.announce(first.join('. ') + '.');
    }
    return this.current;
  }
  /** The stream's state. */
  status(next: StreamFacts): void {
    this.live = next;
    this.draw();
  }
  /** The page opened or closed: output that arrived while it was closed shows its end. */
  tick(): void {
    this.opened++;
    this.draw();
  }
  select(id: string, byReader = false): void {
    if (this.chosen === id) return;
    const was = this.item();
    if (was) this.cancels.get(was.id)?.close();
    this.chosen = id;
    this.reconcile(false);
    this.draw();
    if (byReader) {
      this.options.focus('ai-session-title');
      this.options.reveal('ai-session');
    }
  }
  /** Show a session's stream: the draft view and the Reports view open the session a routed draft ran in. */
  open(id: string): void {
    if (this.chosen !== id) return this.select(id, true);
    this.options.focus('ai-session-title');
    this.options.reveal('ai-session');
  }
  stop(): void {
    window.clearInterval(this.ticker);
    this.ticker = 0;
    for (const flow of this.cancels.values()) flow.stop();
  }
}
