// The Harnesses readers under the name the original console publishes them (AgentflowHarnesses),
// so the browser tests call the same functions on both consoles. harnessesState takes free JSON:
// the typed decoder reads it first, then the page's own model.
import { decodeHarnessesState, decodeSignInStatus } from '../../contracts/wire.gen';
import { authOf, authView, harnessesModel, meaning, probeText, ready, remaining, skipReason, view } from './model';

const isRecord = (raw: unknown): boolean => typeof raw === 'object' && raw !== null && !Array.isArray(raw);

export const harnessReaders = {
  harnessesState: (raw: unknown) => (isRecord(raw) ? harnessesModel(decodeHarnessesState(raw)) : null),
  authView: (raw: unknown) => authView(authOf(decodeSignInStatus(raw))),
  skipReason: (raw: unknown) => skipReason(typeof raw === 'string' ? raw : ''),
  ready, view, meaning, probeText, remaining,
} as const;

declare global {
  // eslint-disable-next-line no-var
  var AgentflowHarnesses: typeof harnessReaders | undefined;
}
globalThis.AgentflowHarnesses = harnessReaders;
