/**
 * The file a SharedWorker runs: one hub for every tab of this console origin. Vite builds it as
 * its own same-origin script (`assets/event-worker.js`), which the daemon's
 * Content-Security-Policy allows.
 *
 * Like the original `event-worker.js`, the file also works as a page script: there it only
 * offers the same module as `AgentflowEvents`, which the stream's browser test uses.
 */
import { connect, createHub, createParser, createStore, stateKey } from './stream';

interface WorkerScope {
  AgentflowEvents?: unknown;
  SharedWorkerGlobalScope?: unknown;
  onconnect?: (event: MessageEvent) => void;
}
const scope = globalThis as unknown as WorkerScope;

scope.AgentflowEvents = { createParser, createStore, createHub, connect, stateKey };

if (typeof scope.SharedWorkerGlobalScope === 'function' && scope instanceof scope.SharedWorkerGlobalScope) {
  const hub = createHub();
  scope.onconnect = (event) => { for (const port of event.ports) hub.attach(port); };
}
