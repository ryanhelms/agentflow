/**
 * SDK part "stream": what reaches the browser. In agentflow this is the SSE connection to the
 * daemon; here it is a durable subscription on the same bus, so pause and resume behave the same:
 * on resume the stream replays what it missed from the message store, like `Last-Event-ID`.
 *
 * Interface components read `store` and never subscribe to the bus themselves.
 * EIP: Durable Subscriber, Message Store, Wire Tap (the count of what waits while paused).
 */
import { command, createStore, definePart, event, t, type AfEvent, type PartContext } from '../core';

export interface StreamState {
  on: boolean;
  /** Newest first. */
  events: AfEvent[];
  /** Stored events that arrived while paused. They replay on resume. */
  waiting: number;
  /** Live-only events that were missed while paused. They do not come back. */
  lost: number;
  last: AfEvent | null;
}

export const connectionChanged = event('stream.connection.changed', { state: t.enum('live', 'paused'), replayed: t.number, from: t.opt(t.number) },
  { title: 'The event stream paused or resumed', desc: 'On resume it says how many stored events were replayed, and from which position.', visibility: 'private', delivery: 'transient', example: { state: 'live', replayed: 3, from: 1041 } });

const MAX = 240;
const CONSUMER = 'console.stream';

function setup(ctx: PartContext) {
  const { port, sdk } = ctx;
  const store = createStore<StreamState>({ on: true, events: [], waiting: 0, lost: 0, last: null });
  const take = (e: AfEvent) => {
    if (e.type === connectionChanged.type) return;
    // the ticker and the pulses follow stored events only; interface events stay in the list
    store.set((s) => ({ ...s, events: [e, ...s.events].slice(0, MAX), last: e.seq !== undefined ? e : s.last }));
  };
  const sub = port.subscribe('**', take, { consumer: CONSUMER, durable: true });
  // Wire Tap: count what the paused stream misses, without delivering it
  ctx.onStop(sdk.bus.tap((e) => {
    if (store.get().on || e.type === connectionChanged.type) return;
    if (e.seq) store.set((s) => ({ ...s, waiting: s.waiting + 1 }));
    else store.set((s) => ({ ...s, lost: s.lost + 1 }));
  }));

  const api = ctx.commands({
    pause: command<void, void>({
      title: 'Pause the event stream', desc: 'Edits still apply. Stored events wait on the server.',
      run() {
        if (!store.get().on) return;
        sub.pause();
        store.patch({ on: false, waiting: 0, lost: 0 });
        port.publish(connectionChanged, { state: 'paused', replayed: 0 });
      },
    }),
    resume: command<void, number>({
      title: 'Resume the event stream', desc: 'Replays the stored events that arrived while paused, oldest first.',
      run() {
        if (store.get().on) return 0;
        const from = (sdk.bus.store?.cursor(CONSUMER) || 0) + 1;
        store.patch({ on: true });
        const n = sub.resume();
        store.patch({ waiting: 0, lost: 0 });
        port.publish(connectionChanged, { state: 'live', replayed: n, from });
        return n;
      },
    }),
  });

  return {
    store,
    ...api,
    toggle(): number | null { if (store.get().on) { api.pause(); return null; } return api.resume(); },
    /** Where the stream stands in the message store. */
    position(): { cursor: number; head: number } {
      const log = sdk.bus.store;
      return { cursor: log?.cursor(CONSUMER) || 0, head: log?.head() || 0 };
    },
  };
}

export type StreamApi = ReturnType<typeof setup>;

export const streamPart = definePart<StreamApi>({
  id: 'stream',
  title: 'Event stream',
  version: '0.1.0',
  desc: 'Everything the browser hears, with pause and replay. In agentflow it is the SSE connection to the daemon.',
  requires: ['store'],
  events: [connectionChanged],
  subscribes: ['**'],
  setup,
});
