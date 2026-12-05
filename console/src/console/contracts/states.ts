/**
 * The typed view of the daemon's stream states (EIP: Message Translator into a Canonical Data
 * Model). The stream delivers each projection's state as free JSON. A converted screen never reads
 * that JSON: it asks here for the state by projection name and gets the generated contract type,
 * decoded once per message.
 */
import { WIRE_DECODERS, type WireStates } from './wire.gen';

export type StateName = keyof WireStates;
export type { WireStates };

type Decoder<T> = (raw: unknown) => T | null;

/**
 * One decode per message: the store keeps the same object until the stream replaces it. A state
 * that is not an object counts as none, as the original console treats it.
 */
function once<T>(decode: (raw: unknown) => T): Decoder<T> {
  const seen = new WeakMap<object, T>();
  return (raw) => {
    if (typeof raw !== 'object' || raw === null) return null;
    let state = seen.get(raw);
    if (state === undefined) { state = decode(raw); seen.set(raw, state); }
    return state;
  };
}

/** Listing each projection here makes the compiler ask for a line when the daemon adds one. */
const DECODE: { readonly [K in StateName]: Decoder<WireStates[K]> } = {
  overview: once(WIRE_DECODERS.overview),
  activity: once(WIRE_DECODERS.activity),
  approvals: once(WIRE_DECODERS.approvals),
  timeline: once(WIRE_DECODERS.timeline),
  tabs: once(WIRE_DECODERS.tabs),
  settings: once(WIRE_DECODERS.settings),
  plugins: once(WIRE_DECODERS.plugins),
  harnesses: once(WIRE_DECODERS.harnesses),
  ai: once(WIRE_DECODERS.ai),
};

/** The projections this console has a contract for. */
export const STATE_NAMES: readonly StateName[] = ['overview', 'activity', 'approvals', 'timeline', 'tabs', 'settings', 'plugins', 'harnesses', 'ai'];

/** The typed state of a projection, or null while the stream has sent none. */
export function decodeState<K extends StateName>(name: K, raw: unknown): WireStates[K] | null {
  return DECODE[name](raw);
}
