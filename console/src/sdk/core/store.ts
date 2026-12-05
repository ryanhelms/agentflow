/**
 * The message store and the job queues.
 *
 * `MessageStore` (EIP: Message Store) is the browser-side stand-in for the daemon's per-repository
 * store: an ordered log where only the store assigns `seq`. A subscriber that keeps its place in
 * the log (EIP: Durable Subscriber) can be switched off and still miss nothing: on return it reads
 * from its cursor.
 *
 * `JobQueue` (EIP: Point-to-Point Channel with Competing Consumers) carries work items. Each job
 * goes to exactly one worker, is retried when the worker fails, and ends in the dead letter state
 * after the last attempt. A job waits while no worker is running.
 */
import type { AfEvent } from './envelope';
import { newId } from './envelope';

export interface ReadResult {
  events: AfEvent[];
  /** The cursor points before the oldest retained event: the reader missed events for good. */
  expired: boolean;
}

export class MessageStore {
  private log: AfEvent[] = [];
  private next = 1;
  private cursors = new Map<string, number>();

  constructor(private readonly max = 400) {}

  append(e: AfEvent): AfEvent {
    const stored = { ...e, seq: this.next++ };
    this.log.push(stored);
    if (this.log.length > this.max) this.log.splice(0, this.log.length - this.max);
    return stored;
  }

  head(): number { return this.next - 1; }
  oldest(): number { const first = this.log[0]; return first ? (first.seq as number) : this.next; }
  size(): number { return this.log.length; }

  readFrom(seq: number): ReadResult {
    return { events: this.log.filter((e) => (e.seq as number) > seq), expired: seq > 0 && seq + 1 < this.oldest() };
  }

  cursor(consumer: string): number | undefined { return this.cursors.get(consumer); }
  setCursor(consumer: string, seq: number): void {
    if (seq > (this.cursors.get(consumer) || 0)) this.cursors.set(consumer, seq);
  }
  cursors_(): Array<{ consumer: string; seq: number; behind: number }> {
    return [...this.cursors.entries()].map(([consumer, seq]) => ({ consumer, seq, behind: this.head() - seq }));
  }
}

export type JobState = 'waiting' | 'taken' | 'done' | 'dead';

export interface Job<T = Record<string, unknown>> {
  id: string;
  queue: string;
  body: T;
  state: JobState;
  attempts: number;
  worker?: string;
  source: string;
  time: string;
  note?: string;
}

export type Worker<T = Record<string, unknown>> = (job: Job<T>) => void | Promise<void>;

interface Registered { consumer: string; fn: Worker<any>; busy: boolean }

export class JobQueue {
  private list: Job<any>[] = [];
  private workers: Registered[] = [];
  private turn = 0;

  constructor(
    readonly name: string,
    private readonly onChange: (job: Job<any>) => void,
    private readonly maxAttempts = 3,
    private readonly retryMs = 700,
  ) {}

  send<T extends Record<string, unknown>>(body: T, source: string): Job<T> {
    const job: Job<T> = { id: newId(), queue: this.name, body, state: 'waiting', attempts: 0, source, time: new Date().toISOString() };
    this.list.unshift(job);
    if (this.list.length > 40) this.list.pop();
    this.onChange(job);
    this.pump();
    return job;
  }

  /** Register a worker. Returns the function that stops it. Jobs wait while no worker runs. */
  work<T extends Record<string, unknown>>(consumer: string, fn: Worker<T>): () => void {
    const w: Registered = { consumer, fn, busy: false };
    this.workers.push(w);
    this.pump();
    return () => { this.workers = this.workers.filter((x) => x !== w); };
  }

  jobs(): Job<any>[] { return this.list; }
  waiting(): number { return this.list.filter((j) => j.state === 'waiting').length; }
  hasWorker(): boolean { return this.workers.length > 0; }

  retry(id: string): void {
    const job = this.list.find((j) => j.id === id);
    if (!job || job.state !== 'dead') return;
    job.state = 'waiting'; job.attempts = 0; job.note = undefined;
    this.onChange(job);
    this.pump();
  }

  private pump(): void {
    for (;;) {
      const free = this.workers.filter((w) => !w.busy);
      const job = [...this.list].reverse().find((j) => j.state === 'waiting');
      if (!free.length || !job) return;
      const w = free[this.turn++ % free.length];
      if (!w) return;
      this.take(job, w);
    }
  }

  private take(job: Job<any>, w: Registered): void {
    w.busy = true;
    job.state = 'taken'; job.attempts++; job.worker = w.consumer;
    this.onChange(job);
    const settle = (err?: unknown) => {
      w.busy = false;
      if (err === undefined) { job.state = 'done'; job.note = undefined; this.onChange(job); this.pump(); return; }
      job.note = err instanceof Error ? err.message : String(err);
      if (job.attempts >= this.maxAttempts) { job.state = 'dead'; this.onChange(job); this.pump(); return; }
      job.state = 'waiting';
      this.onChange(job);
      setTimeout(() => this.pump(), this.retryMs * job.attempts);
    };
    try {
      const r = w.fn(job);
      if (r && typeof (r as Promise<void>).then === 'function') (r as Promise<void>).then(() => settle(), (e) => settle(e ?? 'failed'));
      else settle();
    } catch (e) {
      settle(e ?? 'failed');
    }
  }
}
