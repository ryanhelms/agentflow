/**
 * The component base. Every interface component that talks to the rest of agentflow gets its
 * connection here: a part's API, a part's state, or events from the bus. Atoms and molecules do not
 * use these hooks. They take props and call back; the organism above them owns the connection.
 */
import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { Handler } from './bus';
import type { Catalog } from './catalog';
import type { PartStatus, Sdk } from './kernel';
import type { Store } from './state';

const SdkContext = createContext<Sdk | null>(null);

export function SdkProvider({ sdk, children }: { sdk: Sdk; children: ReactNode }) {
  return <SdkContext.Provider value={sdk}>{children}</SdkContext.Provider>;
}

export function useSdk(): Sdk {
  const sdk = useContext(SdkContext);
  if (!sdk) throw new Error('useSdk needs an SdkProvider above it');
  return sdk;
}

/** Re-render when a part starts or stops. */
export function useSdkVersion(): number {
  const sdk = useSdk();
  return useSyncExternalStore(sdk.subscribe, sdk.version);
}

export function useParts(): PartStatus[] {
  const sdk = useSdk();
  useSdkVersion();
  return sdk.parts();
}

export function useHasPart(id: string): boolean {
  const sdk = useSdk();
  useSdkVersion();
  return sdk.has(id);
}

/** The API of a running part. Render the component only where the part is known to run (see `Part`). */
export function usePart<T>(id: string): T {
  const sdk = useSdk();
  useSdkVersion();
  return sdk.use<T>(id);
}

/** Renders its children only while the part runs. */
export function Part({ id, fallback = null, children }: { id: string; fallback?: ReactNode; children: ReactNode }) {
  return useHasPart(id) ? <>{children}</> : <>{fallback}</>;
}

export function useStore<T>(store: Store<T>): T;
export function useStore<T, S>(store: Store<T>, selector: (state: T) => S): S;
export function useStore<T, S>(store: Store<T>, selector?: (state: T) => S): T | S {
  const state = useSyncExternalStore(store.subscribe, store.get);
  return selector ? selector(state) : state;
}

/** Subscribe to events for as long as the component is mounted, through the port of the part it belongs to. */
export function useEvent(part: string, patterns: string | string[], handler: Handler, consumer?: string): void {
  const sdk = useSdk();
  const ref = useRef(handler);
  ref.current = handler;
  const key = Array.isArray(patterns) ? patterns.join(',') : patterns;
  useEffect(() => {
    if (!sdk.has(part)) return;
    const sub = sdk.port(part).subscribe(key.split(','), (e) => ref.current(e), { consumer: consumer || `${part}.view` });
    return () => sub.close();
  }, [sdk, part, key, consumer]);
}

export function useCatalog(): Catalog {
  const sdk = useSdk();
  useSyncExternalStore(sdk.catalog.subscribe, sdk.catalog.version);
  return sdk.catalog;
}
