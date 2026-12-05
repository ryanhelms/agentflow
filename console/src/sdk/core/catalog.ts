/**
 * The contract catalog: where every part of agentflow announces what it offers.
 *
 * A contract has three kinds of entries, and `typesOf(owner)` returns them all (the standard
 * "get types" call):
 *   events    others may listen
 *   commands  others may call and get an answer
 *   seams     others may plug in: add an item, fill a slot, or join a step
 *
 * The bus refuses an event, a command or a contribution that is not announced, so the catalog is
 * always the truth about who can talk to whom. In the daemon this is `bus.registry` (types) plus
 * `command.Spec` (commands) plus `manifest.Point` (extension points); here they share one registry
 * that plugins can add to at run time (GoF: Registry).
 */
import type { AfEvent } from './envelope';
import { matchesAny, validPattern, validType } from './topic';

export type OwnerKind = 'core' | 'sdk' | 'plugin' | 'daemon' | 'app';
export type Visibility = 'public' | 'private';
export type Delivery = 'stored' | 'transient';
/** The type language covers anything that can be serialized: every JSON shape, nested to any depth. */
export type FieldType = 'string' | 'number' | 'boolean' | 'list' | 'object' | 'map' | 'enum' | 'union' | 'any';
export type Stability = 'stable' | 'experimental';
/** contribution: add an item to a registry. slot: render into a place. hook: join a step, and only ever make it stricter. */
export type SeamKind = 'contribution' | 'slot' | 'hook';

export interface FieldSpec {
  readonly type: FieldType;
  readonly required?: boolean;
  readonly desc?: string;
  /** list: the shape of each item. map: the shape of each value. Left out, any serializable value fits. */
  readonly items?: FieldSpec;
  /** object: its fields. Left out, any object fits. */
  readonly fields?: Readonly<Record<string, FieldSpec>>;
  /** enum: the allowed values. */
  readonly values?: ReadonlyArray<string | number>;
  /** union: the allowed shapes. */
  readonly anyOf?: ReadonlyArray<FieldSpec>;
  /** The value may also be null. */
  readonly nullable?: boolean;
}

export interface EventSpec {
  type: string;
  title: string;
  desc?: string;
  /** Payloads only gain fields. A breaking change needs a new type. */
  version?: string;
  /** `private` events reach only their owner. */
  visibility?: Visibility;
  /** `stored` events go to the message store and can be replayed. `transient` ones are live only. */
  delivery?: Delivery;
  fields?: Record<string, FieldSpec>;
  example?: Record<string, unknown>;
}

export interface CommandSpec {
  name: string;
  title: string;
  desc?: string;
  /** A write changes something. Reads are not logged as operations. */
  write?: boolean;
  /** The CLI command and MCP tool that do the same thing: parity is part of the contract. */
  cli?: string;
  mcp?: string;
  fields?: Record<string, FieldSpec>;
  /** The exact CLI line that does what one call did, for the CLI log. */
  line?: (input: any) => string | null | undefined;
}

export interface SeamSpec {
  id: string;
  title: string;
  desc?: string;
  seam: SeamKind;
  version?: string;
  stability?: Stability;
  /** Shape of one contributed item. */
  fields?: Record<string, FieldSpec>;
  example?: Record<string, unknown>;
}

export interface Announcement {
  owner: string;
  kind: OwnerKind;
  title: string;
  events?: EventSpec[];
  commands?: CommandSpec[];
  seams?: SeamSpec[];
  /** Patterns this owner listens to. Shown before install; checked on subscribe. */
  subscribes?: string[];
  /** Seams of other owners this one plugs into. Shown before install; checked on contribute. */
  implements?: string[];
}

export interface CatalogEvent extends EventSpec { owner: string; kind: OwnerKind; version: string; visibility: Visibility; delivery: Delivery }
export interface CatalogCommand extends CommandSpec { owner: string; kind: OwnerKind }
export interface CatalogSeam extends SeamSpec { owner: string; kind: OwnerKind; version: string; stability: Stability }

export interface CatalogOwner {
  owner: string;
  kind: OwnerKind;
  title: string;
  events: string[];
  commands: string[];
  seams: string[];
  subscribes: string[];
  implements: string[];
}

export interface Contribution<C = any> {
  seam: string;
  owner: string;
  id: string;
  item: C;
}

/** One entry of a contract, with its type erased: what "get types" returns. */
export interface TypeDescriptor {
  entry: 'event' | 'command' | 'seam';
  name: string;
  title: string;
  version: string;
  fields: Record<string, FieldSpec>;
  detail: string;
}

export interface Seen {
  count: number;
  time: string;
}

export class CatalogError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

/** Where a value does not fit its shape, as a path such as `jobs[2].timeout`, or null when it fits. */
export function misfit(value: unknown, spec: FieldSpec, path = ''): string | null {
  if (value === null) return spec.nullable || spec.type === 'any' ? null : path || 'value';
  switch (spec.type) {
    case 'any': return null;
    case 'string': case 'number': case 'boolean': return typeof value === spec.type ? null : path || 'value';
    case 'enum': return (spec.values || []).includes(value as string | number) ? null : path || 'value';
    case 'union': return (spec.anyOf || []).some((s) => misfit(value, s, path) === null) ? null : path || 'value';
    case 'list': {
      if (!Array.isArray(value)) return path || 'value';
      if (spec.items) for (let i = 0; i < value.length; i++) { const m = misfit(value[i], spec.items, `${path}[${i}]`); if (m) return m; }
      return null;
    }
    case 'map': case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return path || 'value';
      const o = value as Record<string, unknown>;
      if (spec.type === 'map') {
        if (spec.items) for (const k of Object.keys(o)) { const m = misfit(o[k], spec.items, path ? `${path}.${k}` : k); if (m) return m; }
        return null;
      }
      return spec.fields ? misfitShape(o, spec.fields, path) : null;
    }
  }
}

/** The same for a table of fields. A missing required field is reported as `missing:<path>`. */
export function misfitShape(o: Record<string, unknown>, fields: Readonly<Record<string, FieldSpec>>, path = ''): string | null {
  for (const [k, f] of Object.entries(fields)) {
    const at = path ? `${path}.${k}` : k;
    const v = o[k];
    if (v === undefined || (v === null && !f.nullable && f.type !== 'any')) { if (f.required) return 'missing:' + at; continue; }
    const m = misfit(v, f, at);
    if (m) return /^(missing|type):/.test(m) ? m : 'type:' + m;
  }
  return null;
}

/** The language-neutral copy of a shape: JSON Schema, as baked into a plugin package at build time. */
export function toJsonSchema(spec: FieldSpec): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const nul = (type: string) => (spec.nullable ? [type, 'null'] : type);
  switch (spec.type) {
    case 'any': break;
    case 'string': case 'number': case 'boolean': out.type = nul(spec.type); break;
    case 'enum': out.enum = spec.nullable ? [...(spec.values || []), null] : [...(spec.values || [])]; break;
    case 'union': out.anyOf = [...(spec.anyOf || []).map(toJsonSchema), ...(spec.nullable ? [{ type: 'null' }] : [])]; break;
    case 'list': out.type = nul('array'); if (spec.items) out.items = toJsonSchema(spec.items); break;
    case 'map': out.type = nul('object'); if (spec.items) out.additionalProperties = toJsonSchema(spec.items); break;
    case 'object': Object.assign(out, shapeSchema(spec.fields || {}), { type: nul('object') }); if (!spec.fields) delete out.properties; break;
  }
  if (spec.desc) out.description = spec.desc;
  return out;
}

export function shapeSchema(fields: Readonly<Record<string, FieldSpec>>): Record<string, unknown> {
  const required = Object.keys(fields).filter((k) => fields[k]?.required);
  const out: Record<string, unknown> = { type: 'object', properties: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, toJsonSchema(f)])) };
  if (required.length) out.required = required;
  return out;
}

/** A short reading of a shape for tables: `list of {job: string, minutes: number}`. */
export function describeType(spec: FieldSpec): string {
  const q = spec.nullable ? ' or null' : '';
  switch (spec.type) {
    case 'enum': return (spec.values || []).map((v) => JSON.stringify(v)).join(' | ') + q;
    case 'union': return (spec.anyOf || []).map(describeType).join(' | ') + q;
    case 'list': return `list of ${spec.items ? describeType(spec.items) : 'any'}` + q;
    case 'map': return `map of ${spec.items ? describeType(spec.items) : 'any'}` + q;
    case 'object': return (spec.fields ? `{${Object.entries(spec.fields).map(([k, f]) => `${k}${f.required ? '' : '?'}: ${describeType(f)}`).join(', ')}}` : 'object') + q;
    default: return spec.type + q;
  }
}

const plain = (owner: string) => owner.replace(/^plugin:/, '');

export class Catalog {
  private owners = new Map<string, CatalogOwner>();
  private eventSpecs = new Map<string, CatalogEvent>();
  private commandSpecs = new Map<string, CatalogCommand>();
  private seamSpecs = new Map<string, CatalogSeam>();
  private items: Contribution[] = [];
  private seen = new Map<string, Seen>();
  private listeners = new Set<() => void>();
  private rev = 0;

  /** Announce an owner's contract. Returns the function that withdraws it. */
  announce(a: Announcement): () => void {
    const mine = (held: { owner: string } | undefined) => !held || held.owner === a.owner;
    for (const e of a.events || []) {
      if (!validType(e.type)) throw new CatalogError('type', `${a.owner}: "${e.type}" is not a valid event type`);
      if (!mine(this.eventSpecs.get(e.type))) throw new CatalogError('taken', `${a.owner}: event "${e.type}" belongs to ${this.eventSpecs.get(e.type)?.owner}`);
      if (a.kind === 'plugin' && !e.type.startsWith(`plugin.${plain(a.owner)}.`)) throw new CatalogError('namespace', `${a.owner}: a plugin's events start with plugin.<its id>.`);
    }
    for (const c of a.commands || []) {
      if (!mine(this.commandSpecs.get(c.name))) throw new CatalogError('taken', `${a.owner}: command "${c.name}" belongs to ${this.commandSpecs.get(c.name)?.owner}`);
    }
    for (const s of a.seams || []) {
      if (!mine(this.seamSpecs.get(s.id))) throw new CatalogError('taken', `${a.owner}: seam "${s.id}" belongs to ${this.seamSpecs.get(s.id)?.owner}`);
    }
    for (const p of a.subscribes || []) {
      if (!validPattern(p)) throw new CatalogError('pattern', `${a.owner}: "${p}" is not a valid pattern`);
    }
    if (this.owners.has(a.owner)) this.drop(a.owner, false);
    for (const e of a.events || []) {
      this.eventSpecs.set(e.type, { ...e, owner: a.owner, kind: a.kind, version: e.version || '1.0', visibility: e.visibility || 'public', delivery: e.delivery || 'stored' });
    }
    for (const c of a.commands || []) this.commandSpecs.set(c.name, { ...c, owner: a.owner, kind: a.kind });
    for (const s of a.seams || []) this.seamSpecs.set(s.id, { ...s, owner: a.owner, kind: a.kind, version: s.version || '1.0', stability: s.stability || 'stable' });
    this.owners.set(a.owner, {
      owner: a.owner, kind: a.kind, title: a.title,
      events: (a.events || []).map((e) => e.type),
      commands: (a.commands || []).map((c) => c.name),
      seams: (a.seams || []).map((s) => s.id),
      subscribes: [...(a.subscribes || [])],
      implements: [...(a.implements || [])],
    });
    this.changed();
    return () => this.withdraw(a.owner);
  }

  /** Remove an owner's contract and everything it plugged into other owners' seams. */
  withdraw(owner: string): void { this.drop(owner, true); }

  private drop(owner: string, withItems: boolean): void {
    const o = this.owners.get(owner);
    if (!o) return;
    o.events.forEach((t) => this.eventSpecs.delete(t));
    o.commands.forEach((c) => this.commandSpecs.delete(c));
    o.seams.forEach((s) => this.seamSpecs.delete(s));
    this.owners.delete(owner);
    if (withItems) {
      this.items = this.items.filter((c) => c.owner !== owner && !o.seams.includes(c.seam));
      this.changed();
    }
  }

  event(type: string): CatalogEvent | undefined { return this.eventSpecs.get(type); }
  command(name: string): CatalogCommand | undefined { return this.commandSpecs.get(name); }
  seam(id: string): CatalogSeam | undefined { return this.seamSpecs.get(id); }
  owner(id: string): CatalogOwner | undefined { return this.owners.get(id); }
  events(): CatalogEvent[] { return [...this.eventSpecs.values()]; }
  commands(): CatalogCommand[] { return [...this.commandSpecs.values()]; }
  seams(): CatalogSeam[] { return [...this.seamSpecs.values()]; }
  allOwners(): CatalogOwner[] { return [...this.owners.values()]; }

  /** The standard "get types" call: every entry of one owner's contract. */
  typesOf(owner: string): TypeDescriptor[] {
    const o = this.owners.get(owner);
    if (!o) return [];
    const out: TypeDescriptor[] = [];
    for (const t of o.events) { const e = this.eventSpecs.get(t); if (e) out.push({ entry: 'event', name: e.type, title: e.title, version: e.version, fields: e.fields || {}, detail: `${e.visibility}, ${e.delivery}` }); }
    for (const n of o.commands) { const c = this.commandSpecs.get(n); if (c) out.push({ entry: 'command', name: c.name, title: c.title, version: '1.0', fields: c.fields || {}, detail: c.write ? 'write' : 'read' }); }
    for (const id of o.seams) { const s = this.seamSpecs.get(id); if (s) out.push({ entry: 'seam', name: s.id, title: s.title, version: s.version, fields: s.fields || {}, detail: `${s.seam}, ${s.stability}` }); }
    return out;
  }

  /** Owners whose announced patterns match this type. Private events have their owner only. */
  subscribersOf(type: string): string[] {
    const spec = this.eventSpecs.get(type);
    const out: string[] = [];
    for (const o of this.owners.values()) {
      if (!o.subscribes.length || !matchesAny(o.subscribes, type)) continue;
      if (spec && spec.visibility === 'private' && o.owner !== spec.owner) continue;
      out.push(o.owner);
    }
    return out;
  }

  /** May this owner subscribe to this pattern? A plugin hears only what it announced. */
  maySubscribe(owner: string, pattern: string): boolean {
    const o = this.owners.get(owner);
    if (!o) return false;
    return o.kind !== 'plugin' || o.subscribes.includes(pattern);
  }

  /** Why the bus must refuse this event, or null when it is fine (feeds the Invalid Message Channel). */
  check(owner: string, e: AfEvent): string | null {
    const spec = this.eventSpecs.get(e.type);
    if (!spec) return 'unannounced';
    if (spec.owner !== owner) return 'not_owner';
    return misfitShape(e.payload as Record<string, unknown>, spec.fields || {});
  }

  /** Plug an item into a seam. A plugin may only use seams it announced under `implements`. */
  contribute<C>(owner: string, seam: string, id: string, item: C): () => void {
    const spec = this.seamSpecs.get(seam);
    if (!spec) throw new CatalogError('unannounced', `${owner}: there is no seam "${seam}"`);
    const o = this.owners.get(owner);
    if (o && o.kind === 'plugin' && !o.implements.includes(seam)) throw new CatalogError('not_granted', `${owner} did not announce that it implements "${seam}"`);
    const entry: Contribution<C> = { seam, owner, id, item };
    this.items = [...this.items.filter((c) => !(c.seam === seam && c.id === id)), entry];
    this.changed();
    return () => { this.items = this.items.filter((c) => c !== entry); this.changed(); };
  }

  contributions<C = any>(seam: string): Contribution<C>[] {
    return this.items.filter((c) => c.seam === seam);
  }

  implementersOf(seam: string): string[] {
    return [...new Set(this.items.filter((c) => c.seam === seam).map((c) => c.owner))];
  }

  noteSeen(e: AfEvent): void {
    const s = this.seen.get(e.type);
    this.seen.set(e.type, { count: (s ? s.count : 0) + 1, time: e.time });
  }
  lastSeen(type: string): Seen | undefined { return this.seen.get(type); }

  /* Observer: React reads the catalog through useSyncExternalStore. */
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  version = (): number => this.rev;
  private changed(): void { this.rev++; this.listeners.forEach((fn) => fn()); }
  /** Called by the bus after traffic, so "last seen" columns refresh. */
  touch(): void { this.changed(); }
}
