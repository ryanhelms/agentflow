/**
 * The SDK kernel. The SDK is a small core that loads SDK plugins ("parts"), so an application takes
 * one part or all of them: `createSdk([ui, config, diagram])`.
 *
 * The core holds only the bus, the catalog and the loader. Everything else, including the plugin
 * system itself, is a part. Each part names the parts it needs. The kernel starts parts in
 * dependency order, refuses to start one whose needs are missing and says which, and refuses to
 * stop one that a running part still needs (GoF: Microkernel-style Registry, Facade per part).
 */
import { Bus, type CommandHandler, type Handler, type Port, type SubscribeOptions, type Subscription } from './bus';
import { Catalog, type CommandSpec, type EventSpec, type OwnerKind, type SeamSpec, type TypeDescriptor } from './catalog';
import { bindCommands, commandSpecs, type ApiOf, type CommandTable } from './commands';

export interface PartContext {
  readonly sdk: Sdk;
  /** This part's view of the bus. */
  readonly port: Port;
  /** The API of another started part. Name it in `requires`, or check `has` first. */
  use<T>(id: string): T;
  has(id: string): boolean;
  /** Announce this part's commands, register their handlers and get typed callers back. */
  commands<T extends CommandTable>(table: T): ApiOf<T>;
  /** Run when the part stops. Subscriptions and handlers made through `port` are closed for you. */
  onStop(fn: () => void): void;
}

export interface SdkPlugin<Api = unknown> {
  id: string;
  title: string;
  version: string;
  desc: string;
  kind?: OwnerKind;
  /** Event source name. Default `sdk.<id>`. */
  source?: string;
  requires?: string[];
  /** The application cannot run without this part, so it cannot be stopped. */
  fixed?: boolean;
  events?: EventSpec[];
  /** Places where other parts and plugins can plug in. */
  seams?: SeamSpec[];
  subscribes?: string[];
  /** Seams of other parts this one plugs into. A plugin may only contribute to seams listed here. */
  implements?: string[];
  setup(ctx: PartContext): Api;
}

export type PartState = 'started' | 'stopped' | 'blocked' | 'failed';

export interface PartStatus {
  id: string;
  title: string;
  version: string;
  desc: string;
  requires: string[];
  neededBy: string[];
  state: PartState;
  reason?: string;
  fixed: boolean;
  events: number;
  commands: number;
  seams: number;
}

export interface Outcome {
  ok: boolean;
  reason?: string;
}

interface Entry {
  plugin: SdkPlugin<any>;
  state: PartState;
  reason?: string;
  api?: unknown;
  port?: Port;
  stops: Array<() => void>;
  commands: CommandSpec[];
}

const CORE_EVENTS: EventSpec[] = [
  { type: 'sdk.part.started', title: 'A part of the SDK started', fields: { part: { type: 'string', required: true }, version: { type: 'string' } }, example: { part: 'diagram', version: '0.1.0' } },
  { type: 'sdk.part.stopped', title: 'A part of the SDK stopped', fields: { part: { type: 'string', required: true } }, example: { part: 'assistant' } },
  { type: 'sdk.part.blocked', title: 'A part could not start', desc: 'A part it needs is not running.', fields: { part: { type: 'string', required: true }, missing: { type: 'list', required: true } }, example: { part: 'plugin-creator', missing: ['plugins'] } },
  { type: 'bus.message.refused', title: 'The bus refused an event', desc: 'Not announced, not the sender\'s own, or the payload does not fit.', delivery: 'transient', fields: { type: { type: 'string', required: true }, owner: { type: 'string', required: true }, reason: { type: 'string', required: true } }, example: { type: 'plugin.ci-cost.estimate.changed', owner: 'plugin:owners-lens', reason: 'not_owner' } },
  { type: 'bus.delivery.failed', title: 'A subscriber failed on an event', desc: 'The event is in the dead letters.', delivery: 'transient', fields: { consumer: { type: 'string', required: true }, event_type: { type: 'string', required: true }, event_id: { type: 'string' } }, example: { consumer: 'plugin:ci-cost', event_type: 'draft.field.changed' } },
  { type: 'queue.job.queued', title: 'A job is waiting', fields: { queue: { type: 'string', required: true }, job: { type: 'string', required: true } }, example: { queue: 'learning', job: '0193…' } },
  { type: 'queue.job.taken', title: 'A worker took a job', fields: { queue: { type: 'string', required: true }, job: { type: 'string', required: true }, worker: { type: 'string' } }, example: { queue: 'learning', worker: 'plugin:agentflow-developer' } },
  { type: 'queue.job.retried', title: 'A job failed and waits again', fields: { queue: { type: 'string', required: true }, job: { type: 'string', required: true }, attempts: { type: 'number' } }, example: { queue: 'learning', attempts: 1 } },
  { type: 'queue.job.done', title: 'A job is done', fields: { queue: { type: 'string', required: true }, job: { type: 'string', required: true } }, example: { queue: 'learning' } },
  { type: 'queue.job.dead', title: 'A job failed for good', desc: 'It used its last attempt. A person can retry it.', fields: { queue: { type: 'string', required: true }, job: { type: 'string', required: true } }, example: { queue: 'learning' } },
];

export class Sdk {
  readonly catalog = new Catalog();
  readonly bus = new Bus(this.catalog);
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private rev = 0;

  constructor(plugins: SdkPlugin<any>[]) {
    this.catalog.announce({ owner: 'core', kind: 'core', title: 'SDK core', events: CORE_EVENTS });
    this.bus.core = this.bus.port('core', 'sdk.core');
    for (const p of plugins) this.entries.set(p.id, { plugin: p, state: 'stopped', stops: [], commands: [] });
  }

  /** Start every part except the ones listed, in dependency order. */
  start(off: string[] = []): this {
    for (const id of this.order()) if (!off.includes(id)) this.startPart(id);
    return this;
  }

  has(id: string): boolean { return this.entries.get(id)?.state === 'started'; }

  use<T>(id: string): T {
    const e = this.entries.get(id);
    if (!e || e.state !== 'started') throw new Error(`SDK part "${id}" is not running`);
    return e.api as T;
  }

  /** The standard "get types" call for one part: every entry of its contract. */
  types(id: string): TypeDescriptor[] { return this.catalog.typesOf(id); }

  /** The bus as seen by one part: for interface components that belong to it. */
  port(id: string): Port {
    const e = this.entries.get(id);
    if (!e || !e.port) throw new Error(`SDK part "${id}" is not running`);
    return e.port;
  }

  parts(): PartStatus[] {
    return [...this.entries.values()].map((e) => {
      const p = e.plugin;
      const owner = this.catalog.owner(p.id);
      return {
        id: p.id, title: p.title, version: p.version, desc: p.desc, requires: p.requires || [],
        neededBy: this.neededBy(p.id), state: e.state, reason: e.reason, fixed: !!p.fixed,
        events: owner ? owner.events.length : (p.events || []).length, commands: owner ? owner.commands.length : 0,
        seams: owner ? owner.seams.length : (p.seams || []).length,
      };
    });
  }

  startPart(id: string): Outcome {
    const e = this.entries.get(id);
    if (!e) return { ok: false, reason: `There is no part named ${id}.` };
    if (e.state === 'started') return { ok: true };
    const p = e.plugin;
    const missing = (p.requires || []).filter((r) => !this.has(r));
    if (missing.length) {
      e.state = 'blocked';
      e.reason = `Needs ${missing.join(' and ')}.`;
      this.bus.core?.publish({ type: 'sdk.part.blocked', payload: { part: id, missing } });
      this.changed();
      return { ok: false, reason: e.reason };
    }
    const base = this.bus.port(p.id, p.source || `sdk.${p.id}`);
    e.stops = [];
    e.commands = [];
    const announce = () => this.catalog.announce({ owner: p.id, kind: p.kind || 'sdk', title: p.title, events: p.events, seams: p.seams, subscribes: p.subscribes, implements: p.implements, commands: e.commands });
    announce();
    // Facade: closes what the part opened when it stops
    const port: Port = {
      owner: base.owner,
      source: base.source,
      publish: base.publish,
      request: base.request,
      queue: base.queue,
      contributions: base.contributions,
      contribute: (seam, id, item) => {
        const off = base.contribute(seam, id, item);
        e.stops.push(off);
        return off;
      },
      subscribe: (patterns: any, handler: Handler<any>, opts?: SubscribeOptions): Subscription => {
        const s = base.subscribe(patterns, handler, opts);
        e.stops.push(() => s.close());
        return s;
      },
      handle: <I, O>(name: string, fn: CommandHandler<I, O>) => {
        const off = base.handle(name, fn);
        e.stops.push(off);
        return off;
      },
    };
    e.port = port;
    try {
      e.api = p.setup({
        sdk: this,
        port,
        use: <T,>(other: string) => this.use<T>(other),
        has: (other) => this.has(other),
        commands: (table) => {
          e.commands = [...e.commands, ...commandSpecs(p.id, table)];
          announce();
          return bindCommands(port, p.id, table);
        },
        onStop: (fn) => { e.stops.push(fn); },
      });
    } catch (err) {
      this.teardown(e);
      e.state = 'failed';
      e.reason = err instanceof Error ? err.message : 'Setup failed.';
      this.changed();
      return { ok: false, reason: e.reason };
    }
    e.state = 'started';
    e.reason = undefined;
    this.bus.core?.publish({ type: 'sdk.part.started', payload: { part: id, version: p.version } });
    // a part that waited for this one can start now
    for (const other of this.entries.values()) {
      if (other.state === 'blocked' && (other.plugin.requires || []).every((r) => this.has(r))) this.startPart(other.plugin.id);
    }
    this.changed();
    return { ok: true };
  }

  /** Register a part after start: a plugin installed from the console, or one built in the plugin creator. It starts stopped. */
  add(plugin: SdkPlugin<any>): Outcome {
    if (this.entries.has(plugin.id)) return { ok: false, reason: `A part named ${plugin.id} already exists.` };
    this.entries.set(plugin.id, { plugin, state: 'stopped', stops: [], commands: [] });
    this.changed();
    return { ok: true };
  }

  /** Unregister a part. It is stopped first, so a part that others still need cannot be removed. */
  remove(id: string): Outcome {
    const e = this.entries.get(id);
    if (!e) return { ok: true };
    const out = this.stopPart(id);
    if (!out.ok) return out;
    this.entries.delete(id);
    this.changed();
    return { ok: true };
  }

  stopPart(id: string): Outcome {
    const e = this.entries.get(id);
    if (!e || e.state !== 'started') return { ok: true };
    if (e.plugin.fixed) return { ok: false, reason: `${e.plugin.title} is always on.` };
    const users = this.neededBy(id).filter((u) => this.has(u));
    if (users.length) return { ok: false, reason: `Still needed by ${users.join(' and ')}. Turn ${users.length > 1 ? 'those' : 'that'} off first.` };
    this.teardown(e);
    e.state = 'stopped';
    this.bus.core?.publish({ type: 'sdk.part.stopped', payload: { part: id } });
    this.changed();
    return { ok: true };
  }

  private teardown(e: Entry): void {
    for (const stop of e.stops.reverse()) { try { stop(); } catch { /* a failing stop must not keep the part alive */ } }
    e.stops = [];
    e.api = undefined;
    e.port = undefined;
    this.catalog.withdraw(e.plugin.id);
  }

  private neededBy(id: string): string[] {
    return [...this.entries.values()].filter((e) => (e.plugin.requires || []).includes(id)).map((e) => e.plugin.id);
  }

  /** Dependency order (parts with no needs first). A cycle falls back to the given order. */
  private order(): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const visit = (id: string, trail: string[]) => {
      if (seen.has(id) || trail.includes(id)) return;
      const e = this.entries.get(id);
      if (!e) return;
      for (const r of e.plugin.requires || []) visit(r, [...trail, id]);
      seen.add(id);
      out.push(id);
    };
    for (const id of this.entries.keys()) visit(id, []);
    return out;
  }

  /* Observer, for React */
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  version = (): number => this.rev;
  private changed(): void { this.rev++; this.listeners.forEach((fn) => fn()); }
}

export function createSdk(plugins: SdkPlugin<any>[]): Sdk {
  return new Sdk(plugins);
}

/** Helper that keeps a part's definition typed. */
export function definePart<Api>(plugin: SdkPlugin<Api>): SdkPlugin<Api> {
  return plugin;
}
