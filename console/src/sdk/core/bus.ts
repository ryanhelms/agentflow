/**
 * The bus: how every part of agentflow talks to every other part. No part calls another directly.
 *
 * Patterns, with the same names as the daemon's `internal/bus`:
 *   Publish-Subscribe Channel (GoF Observer)   publish / subscribe
 *   Message Filter                             topic patterns
 *   Pipes and Filters                          interceptors
 *   Wire Tap                                   taps (audit, the CLI log, the catalog's "last seen")
 *   Invalid Message Channel                    refused events
 *   Dead Letter Channel                        failed handlers
 *   Durable Subscriber, Idempotent Receiver    cursor per consumer, replay on resume, no repeats
 *   Command Message, Request-Reply             handle / request, with a correlation identifier
 *   Point-to-Point Channel                     queue
 *
 * A part never holds the bus itself. It holds a `Port` (GoF Facade; `plugin.Env` in the daemon):
 * the bus as seen by one owner, with that owner's name on everything it sends.
 */
import type { Catalog, CatalogCommand, Contribution } from './catalog';
import type { AfEvent, EventDraft } from './envelope';
import { newId, newOperationId } from './envelope';
import { JobQueue, type Job, type MessageStore } from './store';
import { matchesAny } from './topic';
import { isEventType, type EventType, type SeamType } from './types';

export interface Letter {
  event: AfEvent;
  consumer: string;
  reason: string;
  time: string;
}

export interface Refusal {
  event: AfEvent;
  owner: string;
  reason: string;
}

export interface CommandCall {
  /** The operation ID. Every event published while the command runs carries it as correlation_id. */
  id: string;
  name: string;
  input: unknown;
  owner: string;
  source: string;
  time: string;
}

export interface SubscribeOptions {
  /** Name of the consumer in logs, dead letters and cursors. Default: the owner. */
  consumer?: string;
  /** Keep a cursor in the message store, so a paused consumer replays what it missed. */
  durable?: boolean;
}

export interface Subscription {
  readonly consumer: string;
  readonly patterns: readonly string[];
  readonly durable: boolean;
  /** Events replayed from the store when this subscription was made: what the consumer missed while it was off. */
  readonly replayed: number;
  paused(): boolean;
  pause(): void;
  /** Resume delivery. A durable subscription first replays what it missed and returns how many. */
  resume(): number;
  close(): void;
}

export type Handler<P = Record<string, unknown>> = (e: AfEvent<P>) => void;
export type Interceptor = (e: AfEvent) => AfEvent;
export type Tap = (e: AfEvent) => void;
/** `out` is what the handler returned, so a tap can tell a call that changed nothing from one that did. */
export type CommandTap = (call: CommandCall, spec: CatalogCommand, ok: boolean, out?: unknown) => void;
export type CommandHandler<I = any, O = any> = (input: I, call: CommandCall) => O;

export class BusError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export interface Port {
  readonly owner: string;
  readonly source: string;
  /** Publish an event. Returns null when the bus refused it: not announced, not yours, or a bad payload. */
  publish<P extends Record<string, unknown>>(type: EventType<P>, payload: P, extra?: Omit<EventDraft<P>, 'type' | 'payload'>): AfEvent<P> | null;
  publish<P extends Record<string, unknown>>(draft: EventDraft<P>, source?: string): AfEvent<P> | null;
  /** Subscribe with a typed entry, or with one or more patterns. */
  subscribe<P extends Record<string, unknown>>(type: EventType<P>, handler: Handler<P>, opts?: SubscribeOptions): Subscription;
  subscribe(patterns: string | string[], handler: Handler, opts?: SubscribeOptions): Subscription;
  /** Plug an item into a seam. Returns the function that removes it. */
  contribute<C>(seam: SeamType<C> | string, id: string, item: C): () => void;
  /** What is plugged into a seam now. */
  contributions<C>(seam: SeamType<C> | string): Contribution<C>[];
  /** Register the handler of a command this owner announced. */
  handle<I, O>(name: string, fn: CommandHandler<I, O>): () => void;
  /** Send a command to whichever part handles it, and get its answer. */
  request<O = unknown>(name: string, input?: unknown): O;
  queue(name: string): JobQueue;
}

interface Sub {
  owner: string;
  consumer: string;
  patterns: string[];
  handler: Handler<any>;
  durable: boolean;
  paused: boolean;
  cursor: number;
}

export class Bus {
  /** Set by the store part. Without it delivery is live only and nothing can be replayed. */
  store: MessageStore | null = null;

  private subs: Sub[] = [];
  private handlers = new Map<string, { owner: string; fn: CommandHandler }>();
  private taps: Tap[] = [];
  private commandTaps: CommandTap[] = [];
  private interceptors: Interceptor[] = [];
  private pending: AfEvent[] = [];
  private scheduled = false;
  private operations: string[] = [];
  private queues = new Map<string, JobQueue>();
  private deadLetters: Letter[] = [];
  private refusals: Refusal[] = [];
  /** The core's own port, used for the bus's own events. Set by the kernel. */
  core: Port | null = null;

  constructor(readonly catalog: Catalog) {}

  port(owner: string, source: string): Port {
    const seamId = (s: SeamType<any> | string) => (typeof s === 'string' ? s : s.id);
    return {
      owner,
      source,
      publish: (a: any, b?: any, c?: any) => (isEventType(a) ? this.publish(owner, source, { ...(c || {}), type: a.type, payload: b }) : this.publish(owner, b || source, a)),
      subscribe: (a: any, handler: any, opts?: SubscribeOptions) => this.subscribe(owner, isEventType(a) ? a.type : a, handler, opts),
      contribute: (s, id, item) => this.catalog.contribute(owner, seamId(s), id, item),
      contributions: (s) => this.catalog.contributions(seamId(s)),
      handle: (name, fn) => this.handle(owner, name, fn),
      request: (name, input) => this.request(owner, source, name, input),
      queue: (name) => this.queue(name),
    };
  }

  intercept(fn: Interceptor): () => void { this.interceptors.push(fn); return () => { this.interceptors = this.interceptors.filter((x) => x !== fn); }; }
  tap(fn: Tap): () => void { this.taps.push(fn); return () => { this.taps = this.taps.filter((x) => x !== fn); }; }
  tapCommands(fn: CommandTap): () => void { this.commandTaps.push(fn); return () => { this.commandTaps = this.commandTaps.filter((x) => x !== fn); }; }

  letters(): Letter[] { return this.deadLetters; }
  refused(): Refusal[] { return this.refusals; }
  consumers(): Array<{ consumer: string; owner: string; patterns: string[]; durable: boolean; paused: boolean }> {
    return this.subs.map((s) => ({ consumer: s.consumer, owner: s.owner, patterns: s.patterns, durable: s.durable, paused: s.paused }));
  }
  queueNames(): string[] { return [...this.queues.keys()]; }

  /* Publish order, as in the daemon: normalize, validate, interceptors, store (assigns seq), taps, delivery. */
  private publish<P extends Record<string, unknown>>(owner: string, source: string, draft: EventDraft<P>): AfEvent<P> | null {
    let e: AfEvent = {
      id: newId(),
      type: draft.type,
      source,
      time: draft.time || new Date().toISOString(),
      schema_version: 1,
      payload: (draft.payload || {}) as Record<string, unknown>,
    };
    if (draft.repo) e.repo = draft.repo;
    if (draft.worktree) e.worktree = draft.worktree;
    const op = draft.correlation_id || this.operations[this.operations.length - 1];
    if (op) e.correlation_id = op;
    if (draft.causation_id) e.causation_id = draft.causation_id;

    const problem = this.catalog.check(owner, e);
    if (problem) {
      this.refusals.unshift({ event: e, owner, reason: problem });
      if (this.refusals.length > 50) this.refusals.pop();
      if (this.core && e.type !== 'bus.message.refused') this.core.publish({ type: 'bus.message.refused', payload: { type: e.type, owner, reason: problem } });
      return null;
    }
    for (const fn of this.interceptors) e = fn(e);
    const spec = this.catalog.event(e.type);
    if (spec && spec.delivery === 'stored' && this.store) e = this.store.append(e);
    this.catalog.noteSeen(e);
    for (const tap of this.taps) tap(e);
    this.pending.push(e);
    if (!this.scheduled) {
      this.scheduled = true;
      queueMicrotask(() => this.drain());
    }
    return e as AfEvent<P>;
  }

  private drain(): void {
    this.scheduled = false;
    while (this.pending.length) this.deliver(this.pending.shift() as AfEvent);
    this.catalog.touch();
  }

  private deliver(e: AfEvent): void {
    const spec = this.catalog.event(e.type);
    for (const s of [...this.subs]) {
      if (s.paused || !matchesAny(s.patterns, e.type)) continue;
      if (spec && spec.visibility === 'private' && s.owner !== spec.owner) continue;
      if (s.durable && e.seq !== undefined && e.seq <= s.cursor) continue;
      this.run(s, e);
    }
  }

  private run(s: Sub, e: AfEvent): void {
    try {
      s.handler(e);
      if (s.durable && e.seq !== undefined) {
        s.cursor = e.seq;
        if (this.store) this.store.setCursor(s.consumer, e.seq);
      }
    } catch (err) {
      const letter: Letter = { event: e, consumer: s.consumer, reason: err instanceof Error ? err.message : 'handler failed', time: new Date().toISOString() };
      this.deadLetters.unshift(letter);
      if (this.deadLetters.length > 256) this.deadLetters.pop();
      if (this.core && e.type !== 'bus.delivery.failed') this.core.publish({ type: 'bus.delivery.failed', payload: { consumer: s.consumer, event_type: e.type, event_id: e.id }, causation_id: e.id });
    }
  }

  private subscribe(owner: string, patterns: string | string[], handler: Handler<any>, opts: SubscribeOptions = {}): Subscription {
    const list = Array.isArray(patterns) ? patterns : [patterns];
    for (const p of list) {
      if (!this.catalog.maySubscribe(owner, p)) throw new BusError('not_granted', `${owner} did not announce a subscription to "${p}"`);
    }
    const consumer = opts.consumer || owner;
    const durable = !!opts.durable;
    const known = durable && this.store ? this.store.cursor(consumer) : undefined;
    const s: Sub = { owner, consumer, patterns: list, handler, durable, paused: false, cursor: known ?? (this.store ? this.store.head() : 0) };
    if (durable && this.store && known === undefined) this.store.setCursor(consumer, s.cursor);
    this.subs.push(s);
    // a durable consumer that returns after a stop reads what it missed first
    const replayed = durable && known !== undefined ? this.replay(s) : 0;
    return {
      consumer,
      replayed,
      patterns: list,
      durable,
      paused: () => s.paused,
      pause: () => { s.paused = true; },
      resume: () => { if (!s.paused) return 0; s.paused = false; return this.replay(s); },
      close: () => { this.subs = this.subs.filter((x) => x !== s); },
    };
  }

  private replay(s: Sub): number {
    if (!s.durable || !this.store) return 0;
    const spec = (t: string) => this.catalog.event(t);
    let n = 0;
    for (const e of this.store.readFrom(s.cursor).events) {
      if (!matchesAny(s.patterns, e.type)) { s.cursor = e.seq as number; continue; }
      const sp = spec(e.type);
      if (sp && sp.visibility === 'private' && s.owner !== sp.owner) continue;
      this.run(s, e);
      n++;
    }
    if (this.store) this.store.setCursor(s.consumer, s.cursor);
    return n;
  }

  private handle(owner: string, name: string, fn: CommandHandler): () => void {
    const spec = this.catalog.command(name);
    if (!spec || spec.owner !== owner) throw new BusError('not_owner', `${owner} did not announce the command "${name}"`);
    this.handlers.set(name, { owner, fn });
    return () => { if (this.handlers.get(name)?.fn === fn) this.handlers.delete(name); };
  }

  private request<O>(owner: string, source: string, name: string, input: unknown): O {
    const spec = this.catalog.command(name);
    const h = this.handlers.get(name);
    if (!spec || !h) throw new BusError('no_handler', `no part handles the command "${name}"`);
    const call: CommandCall = { id: newOperationId(), name, input, owner, source, time: new Date().toISOString() };
    this.operations.push(call.id);
    try {
      const out = h.fn(input, call) as O;
      for (const tap of this.commandTaps) tap(call, spec, true, out);
      return out;
    } catch (err) {
      for (const tap of this.commandTaps) tap(call, spec, false);
      throw err;
    } finally {
      this.operations.pop();
    }
  }

  queue(name: string): JobQueue {
    let q = this.queues.get(name);
    if (!q) {
      q = new JobQueue(name, (job) => this.jobChanged(job));
      this.queues.set(name, q);
    }
    return q;
  }

  private jobChanged(job: Job): void {
    if (!this.core) return;
    const type = job.state === 'waiting' ? (job.attempts ? 'queue.job.retried' : 'queue.job.queued') : job.state === 'taken' ? 'queue.job.taken' : job.state === 'done' ? 'queue.job.done' : 'queue.job.dead';
    this.core.publish({ type, payload: { queue: job.queue, job: job.id, attempts: job.attempts, worker: job.worker || '', source: job.source } });
  }
}
