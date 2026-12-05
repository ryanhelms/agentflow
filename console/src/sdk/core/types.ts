/**
 * Typed contract entries. A developer writes each type once:
 *
 *   export const budgetExceeded = event('plugin.ci-cost.budget.exceeded',
 *     { job: t.string, minutes: t.number, runs: t.list(t.object({ id: t.string, ok: t.boolean })) },
 *     { title: '…' });
 *
 * The compiler then checks every publish and subscribe against it, and the same object is the
 * run-time descriptor that the catalog lists and exports as JSON Schema. The type language covers
 * anything that can be serialized: text, numbers, yes or no, choices, lists, objects and maps,
 * nested to any depth, optional or nullable.
 *
 * The type parameter is erased at run time: a list of descriptors cannot keep a different type for
 * each item, so each descriptor carries its own.
 */
import type { EventSpec, FieldSpec, SeamSpec } from './catalog';

/** A shape that also carries its TypeScript type. `_t` is never set. */
export interface Typed<T, R extends boolean = true> extends FieldSpec {
  readonly required: R;
  readonly _t?: T;
}

export type TypeOf<F> = F extends Typed<infer T, boolean> ? T : unknown;
export type Shape = Record<string, Typed<any, boolean>>;

/** The TypeScript type of a payload, from its field table. */
export type Infer<S extends Shape> =
  { [K in keyof S as S[K]['required'] extends true ? K : never]: TypeOf<S[K]> } &
  { [K in keyof S as S[K]['required'] extends true ? never : K]?: TypeOf<S[K]> };

const req = <T,>(spec: Omit<FieldSpec, 'required'>): Typed<T, true> => ({ ...spec, required: true });

function object(): Typed<Record<string, unknown>, true>;
function object<S extends Shape>(fields: S): Typed<Infer<S>, true>;
function object(fields?: Shape): Typed<any, true> {
  return req(fields ? { type: 'object', fields } : { type: 'object' });
}

export const t = {
  string: req<string>({ type: 'string' }),
  number: req<number>({ type: 'number' }),
  boolean: req<boolean>({ type: 'boolean' }),
  /** Any value that can be serialized. */
  any: req<unknown>({ type: 'any' }),
  list: <T = unknown>(items?: Typed<T, boolean>): Typed<T[], true> => req(items ? { type: 'list', items } : { type: 'list' }),
  object,
  /** An object with free keys, such as job name to minutes. */
  map: <T = unknown>(items?: Typed<T, boolean>): Typed<Record<string, T>, true> => req(items ? { type: 'map', items } : { type: 'map' }),
  enum: <V extends string | number>(...values: V[]): Typed<V, true> => req({ type: 'enum', values }),
  union: <A extends Typed<any, boolean>[]>(...anyOf: A): Typed<TypeOf<A[number]>, true> => req({ type: 'union', anyOf }),
  nullable: <T, R extends boolean>(x: Typed<T, R>): Typed<T | null, R> => ({ ...x, nullable: true }) as Typed<T | null, R>,
  /** The field may be left out. */
  opt: <T,>(x: Typed<T, boolean>): Typed<T, false> => ({ ...x, required: false }) as Typed<T, false>,
  /** Add a description that the catalog and the JSON Schema carry. */
  doc: <F extends Typed<any, boolean>>(x: F, desc: string): F => ({ ...x, desc }),
};

export interface EventType<P extends Record<string, unknown> = Record<string, unknown>> extends EventSpec {
  readonly entry: 'event';
  /** Never set. It only carries the payload type for the compiler. */
  readonly _payload?: P;
}

export interface SeamType<C = unknown> extends SeamSpec {
  readonly entry: 'seam';
  readonly _item?: C;
}

export function event<S extends Shape>(type: string, fields: S, meta: Omit<EventSpec, 'type' | 'fields'>): EventType<Infer<S>> {
  return { ...meta, type, fields, entry: 'event' };
}

/** A seam whose items are described by a field table, or by a TypeScript type when they hold code. */
export function seam<C = Record<string, unknown>>(id: string, meta: Omit<SeamSpec, 'id'>): SeamType<C> {
  return { ...meta, id, entry: 'seam' };
}

export function isEventType(x: unknown): x is EventType<any> {
  return !!x && typeof x === 'object' && (x as { entry?: string }).entry === 'event';
}
