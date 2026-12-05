import { usePart, useStore } from '../../sdk/core';
import type { HostApi } from '../host';
import { decodeState, type StateName, type WireStates } from './states';

/** The typed state of one projection, live from the stream; null until the stream has sent it. */
export function useWireState<K extends StateName>(name: K): WireStates[K] | null {
  const host = usePart<HostApi>('daemon');
  const raw = useStore(host.store, (state) => state.live[name]);
  return decodeState(name, raw);
}
