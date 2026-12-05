/**
 * A small observable store (GoF: Observer). Parts keep their state in one, and React reads it with
 * useSyncExternalStore. State objects are replaced, never changed in place.
 */
export interface Store<T> {
  get(): T;
  set(next: T | ((prev: T) => T)): void;
  patch(part: Partial<T>): void;
  subscribe(fn: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((fn) => fn());
  return {
    get: () => state,
    set(next) {
      const value = typeof next === 'function' ? (next as (prev: T) => T)(state) : next;
      if (value === state) return;
      state = value;
      emit();
    },
    patch(part) {
      state = { ...state, ...part };
      emit();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}

export const clone = <T,>(o: T): T => (o === undefined ? o : JSON.parse(JSON.stringify(o)));
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
