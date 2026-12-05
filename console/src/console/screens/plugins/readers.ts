// The Plugins readers under the name the original console publishes them (AgentflowPlugins), so
// the browser tests call the same functions on both consoles. Each takes free JSON: the typed
// decoder reads it first, then the page's own model.
import { decodeApprovalsState, decodePluginsState } from '../../contracts/wire.gen';
import { approveCommand, codeShort, detail, letterShort, pluginApprovals, pluginsModel, remaining, requester } from './model';

const isRecord = (raw: unknown): boolean => typeof raw === 'object' && raw !== null && !Array.isArray(raw);
const text = (raw: unknown): string => (typeof raw === 'string' ? raw : '');

export const pluginReaders = {
  pluginsState: (raw: unknown) => (isRecord(raw) ? pluginsModel(decodePluginsState(raw)) : null),
  pluginApprovals: (raw: unknown) => (isRecord(raw) ? pluginApprovals(decodeApprovalsState(raw)) : []),
  requester: (raw: unknown) => requester(text(raw)),
  approveCommand: (raw: unknown) => approveCommand(text(raw)),
  codeShort: (raw: unknown) => codeShort(text(raw)),
  letterShort: (raw: unknown) => letterShort(text(raw)),
  detail, remaining,
} as const;

declare global {
  // eslint-disable-next-line no-var
  var AgentflowPlugins: typeof pluginReaders | undefined;
}
globalThis.AgentflowPlugins = pluginReaders;
