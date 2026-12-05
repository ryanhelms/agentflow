/**
 * The console's event stream (ADR event-driven-platform, "SSE wire format"), ported from the
 * original console's `event-worker.js` with the same behaviour.
 * One difference: after a tab asks for a resync, the hub does not send the states it stored
 * before to a tab that says hello, and the tab drops what was queued before the hub confirmed.
 * The page forgot those states; showing them again made the fresh snapshot look like a change.
 *
 * A browser holds one stream per console origin. This code runs in two places:
 *   - in a SharedWorker (`worker.ts`), where the hub owns the stream and every tab is a port;
 *   - in the page, where `connect` is the client for that worker and, when SharedWorker is
 *     unavailable, runs the same hub for this tab alone.
 * The stream is read with fetch, so the session credential stays in a header and never reaches
 * a URL or a log.
 */

const firstDelay = 250, lastDelay = 10000;
const silence = 45000;      // three missed 15 s heartbeats
const snapshotWait = 5000;  // a snapshot must follow a resync frame
const offlineAfter = 3;     // failed attempts before "reconnecting" becomes "offline"
const maxTopics = 64;
const maxTabs = 16;
const tabForm = /^[0-9a-f]{32}$/;
const endpointPath = /^\/w\/[a-z0-9][a-z0-9-]{0,62}\/api\/events$/;
const topicForm = /^(\*|[0-9a-z]{1,32})\/(\*|[a-z0-9][a-z0-9-]{0,62})\/[a-z0-9_.*-]{1,96}$/;

/** The page or the worker this code runs in. */
interface Scope {
  location: { href: string; origin: string };
  navigator?: { onLine?: boolean };
  addEventListener?(type: string, listener: () => void): void;
  SharedWorker?: unknown;
}
const scope = globalThis as unknown as Scope;

export type ParsedItem =
  | { type: 'event'; event: string; data: string; id: string }
  | { type: 'retry'; ms: number };
export interface Frame { event: string; data: string; id: string }

/**
 * Parse a text/event-stream body. `push` returns the items completed by the new text:
 * `{type:"event",event,data,id}` and `{type:"retry",ms}`.
 */
export function createParser() {
  let buffer = '', name = '', data: string[] = [], lastID = '';
  function line(text: string, out: ParsedItem[]) {
    if (text === '') {
      if (data.length) out.push({ type: 'event', event: name || 'message', data: data.join('\n'), id: lastID });
      name = '';
      data = [];
      return;
    }
    if (text[0] === ':') return;
    const colon = text.indexOf(':');
    const field = colon < 0 ? text : text.slice(0, colon);
    let value = colon < 0 ? '' : text.slice(colon + 1);
    if (value[0] === ' ') value = value.slice(1);
    if (field === 'event') name = value;
    else if (field === 'data') data.push(value);
    else if (field === 'id') { if (!value.includes('\u0000')) lastID = value; }
    else if (field === 'retry' && /^\d+$/.test(value)) out.push({ type: 'retry', ms: Number(value) });
  }
  return {
    push(text: string): ParsedItem[] {
      const out: ParsedItem[] = [];
      buffer += text;
      for (;;) {
        const end = buffer.search(/[\r\n]/);
        if (end < 0) break;
        // A carriage return at the end of a chunk may be half of a CRLF.
        if (buffer[end] === '\r' && end === buffer.length - 1) break;
        line(buffer.slice(0, end), out);
        buffer = buffer.slice(buffer[end] === '\r' && buffer[end + 1] === '\n' ? end + 2 : end + 1);
      }
      return out;
    },
  };
}

/** One projection state, as a frame carries it. */
export interface WireState { projection: string; repo: string; worktree?: string; state?: unknown }
/** One projection state, as the store keeps and reports it. A null state means the key is gone. */
export interface StateEntry { key: string; projection: string; repo: string; worktree: string; state: unknown }

export function stateKey(entry: { projection: string; repo: string; worktree?: string }): string {
  return entry.projection + '/' + entry.repo + '/' + (entry.worktree || '');
}

function validState(entry: unknown): entry is WireState {
  const e = entry as WireState | null;
  return e !== null && typeof e === 'object' && typeof e.projection === 'string' && e.projection !== '' && typeof e.repo === 'string';
}

export type Applied =
  | { kind: 'invalid' }
  | { kind: 'resync'; reason: string }
  | { kind: 'snapshot'; changed: StateEntry[] }
  | { kind: 'delta'; changed: StateEntry[]; event: unknown };

/**
 * The snapshot store: the latest state of every projection key the stream selects. `apply` takes
 * one parsed frame and reports what it changed.
 */
export function createStore() {
  const states = new Map<string, StateEntry>();
  let cursor = '', ready = false;
  function put(entry: WireState, changed: StateEntry[]) {
    const key = stateKey(entry);
    const next: StateEntry = { key, projection: entry.projection, repo: entry.repo, worktree: entry.worktree || '', state: entry.state ?? null };
    if (next.state === null) {
      if (states.delete(key)) changed.push(next);
      return;
    }
    const previous = states.get(key);
    if (previous && JSON.stringify(previous.state) === JSON.stringify(next.state)) return;
    states.set(key, next);
    changed.push(next);
  }
  return {
    get cursor() { return cursor; },
    get ready() { return ready; },
    list(): StateEntry[] { return [...states.values()]; },
    get(key: string): StateEntry | null { return states.get(key) || null; },
    forget() { cursor = ''; },
    apply(frame: Frame): Applied | null {
      if (frame.event !== 'snapshot' && frame.event !== 'delta' && frame.event !== 'resync') return null;
      let body: { reason?: unknown; states?: unknown; cursor?: unknown; event?: unknown } | null;
      try { body = JSON.parse(frame.data); } catch { return { kind: 'invalid' }; }
      if (body === null || typeof body !== 'object') return { kind: 'invalid' };
      if (frame.event === 'resync') {
        states.clear();
        cursor = '';
        ready = false;
        return { kind: 'resync', reason: typeof body.reason === 'string' ? body.reason : '' };
      }
      const entries = body.states ?? [];
      if (!Array.isArray(entries) || !entries.every(validState)) return { kind: 'invalid' };
      const changed: StateEntry[] = [];
      if (frame.event === 'snapshot') {
        const kept = new Set(entries.filter((entry) => (entry.state ?? null) !== null).map(stateKey));
        for (const [key, old] of states) if (!kept.has(key)) put({ ...old, state: null }, changed);
        for (const entry of entries) put(entry, changed);
        cursor = typeof body.cursor === 'string' ? body.cursor : frame.id;
        ready = true;
        return { kind: 'snapshot', changed };
      }
      for (const entry of entries) put(entry, changed);
      // A transient event repeats the previous cursor, so this never moves back.
      if (frame.id) cursor = frame.id;
      return { kind: 'delta', changed, event: body.event ?? null };
    },
  };
}

export interface StreamStatus { state: string; reason: string }
export interface SnapshotMessage { type: 'snapshot'; cursor: string; states: StateEntry[] }
export interface DeltaMessage { type: 'delta'; states: StateEntry[]; event: unknown }
/** What the hub sends to a tab. */
export type HubMessage =
  | { type: 'status'; status: StreamStatus }
  | SnapshotMessage
  | DeltaMessage
  | { type: 'unauthorized'; credential: string };

/** A tab's end of the hub: a MessagePort, in the worker or in the page. */
interface Port {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
  start?(): void;
}
interface Tab { endpoint: string; credential: string; topics: string[]; tab: string }

/**
 * The hub owns the stream and fans it out to ports. A port is a tab: it posts hello
 * `{endpoint, credential, topics, tab}`, credential, resync and bye, and receives status,
 * snapshot, delta and unauthorized. `tab` is the ID the page attached with
 * (`POST api/tabs/attach`); the stream lists every port's ID in `tab=` so the console keeps
 * those tabs attached.
 */
export function createHub() {
  const ports = new Map<Port, Tab>();
  const store = createStore();
  let status: StreamStatus = { state: 'idle', reason: '' };
  let controller: AbortController | null = null, running = '', failures = 0, denied = 0, delay = firstDelay, retry = firstDelay;
  let snapshotTimer: ReturnType<typeof setTimeout> | undefined;
  // A tab asked for a resync and the fresh snapshot has not arrived: the stored states are the
  // ones that tab forgot, so a tab that says hello meanwhile is not sent them.
  let stale = false;

  function send(port: Port, message: HubMessage) {
    try { port.postMessage(message); } catch { /* The tab is gone. */ }
  }
  function broadcast(message: HubMessage) {
    for (const port of ports.keys()) send(port, message);
  }
  function setStatus(state: string, reason = '') {
    if (status.state === state && status.reason === reason) return;
    status = { state, reason };
    broadcast({ type: 'status', status });
  }
  function leader(): { port: Port; tab: Tab } | null {
    for (const [port, tab] of ports) if (tab.credential && tab.endpoint) return { port, tab };
    return null;
  }
  function topics(): string[] {
    const all = new Set<string>();
    for (const tab of ports.values()) for (const topic of tab.topics) all.add(topic);
    return [...all].sort().slice(0, maxTopics);
  }
  function tabs(): string[] {
    const all = new Set<string>();
    for (const tab of ports.values()) if (tab.tab) all.add(tab.tab);
    return [...all].sort().slice(0, maxTabs);
  }
  // What the running stream was opened with. A change needs a reconnect.
  function plan(): string {
    const lead = leader();
    if (!lead) return '';
    const query = [...topics().map((topic) => 'topic=' + encodeURIComponent(topic)), ...tabs().map((tab) => 'tab=' + tab)];
    return lead.tab.endpoint + '?' + query.join('&');
  }
  function stop() {
    clearTimeout(snapshotTimer);
    if (controller) controller.abort();
    controller = null;
    running = '';
  }
  function restart() {
    stop();
    if (!plan()) { setStatus('idle'); return; }
    controller = new AbortController();
    if (status.state !== 'resyncing') setStatus(store.ready ? 'reconnecting' : 'connecting');
    void run(controller.signal);
  }
  function wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
  }

  function handle(frame: Frame, signal: AbortSignal) {
    const result = store.apply(frame);
    if (!result) return;
    if (result.kind === 'invalid') {
      store.forget();
      throw new Error('invalid frame');
    }
    if (result.kind !== 'delta') clearTimeout(snapshotTimer);
    if (result.kind === 'resync') {
      setStatus('resyncing', result.reason);
      // Without the promised snapshot, ask for one on a new connection.
      snapshotTimer = setTimeout(() => { if (!signal.aborted) restart(); }, snapshotWait);
    } else if (result.kind === 'snapshot') {
      failures = 0;
      denied = 0;
      delay = retry;
      stale = false;
      broadcast({ type: 'snapshot', cursor: store.cursor, states: store.list() });
      setStatus('live');
    } else {
      broadcast({ type: 'delta', states: result.changed, event: result.event });
    }
  }

  async function receive(response: Response, signal: AbortSignal, connection: AbortController) {
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    const parser = createParser();
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => connection.abort(), silence);
    };
    try {
      alive();
      for (;;) {
        const next = await reader.read();
        if (next.done || signal.aborted) return;
        alive();
        for (const item of parser.push(decoder.decode(next.value, { stream: true }))) {
          if (item.type === 'retry') retry = Math.min(Math.max(item.ms, firstDelay), lastDelay);
          else handle(item, signal);
        }
      }
    } finally {
      clearTimeout(watchdog);
      try { reader.releaseLock(); } catch { /* The read was aborted. */ }
    }
  }

  async function run(signal: AbortSignal) {
    while (!signal.aborted) {
      const lead = leader();
      if (!lead) { setStatus('idle'); return; }
      running = plan();
      const key = lead.tab.credential;
      const connection = new AbortController();
      signal.addEventListener('abort', () => connection.abort(), { once: true });
      let reason = '';
      try {
        const headers: Record<string, string> = { Authorization: 'Bearer ' + key, Accept: 'text/event-stream' };
        if (store.cursor) headers['Last-Event-ID'] = store.cursor;
        const response = await fetch(running, { signal: connection.signal, cache: 'no-store', redirect: 'error', credentials: 'omit', headers });
        if (signal.aborted) return;
        if (response.status === 401) {
          // Ask the owning tab for a fresh session; another tab may lead meanwhile.
          if (lead.tab.credential === key) lead.tab.credential = '';
          send(lead.port, { type: 'unauthorized', credential: key });
          // A renewed session that is refused again must not spin.
          if (++denied > 1) { await wait(delay, signal); delay = Math.min(delay * 2, lastDelay); }
          continue;
        }
        if (response.status === 404 || response.status === 403) {
          setStatus('offline', response.status === 404 ? 'unsupported' : 'forbidden');
          return;
        }
        if (response.status === 429) reason = 'busy';
        if (response.status === 503) reason = 'unavailable'; // no event store yet: retry
        if (!response.ok || !response.body) throw new Error('stream unavailable');
        await receive(response, signal, connection);
      } catch {
        if (signal.aborted) return;
      }
      if (signal.aborted) return;
      clearTimeout(snapshotTimer);
      failures++;
      const offline = failures >= offlineAfter || reason !== '' || scope.navigator?.onLine === false;
      setStatus(offline ? 'offline' : 'reconnecting', offline ? reason || 'network' : '');
      await wait(delay, signal);
      delay = Math.min(delay * 2, lastDelay);
    }
  }

  function hello(port: Port, message: Record<string, unknown>) {
    let endpoint = '';
    try {
      const url = new URL(String(message.endpoint), scope.location.href);
      if (url.origin === scope.location.origin && endpointPath.test(url.pathname) && !url.search && !url.hash && !url.username && !url.password) endpoint = url.href;
    } catch { /* Not a console address. */ }
    const wanted = Array.isArray(message.topics) ? message.topics.filter((topic): topic is string => typeof topic === 'string' && topicForm.test(topic)) : [];
    const tab = typeof message.tab === 'string' && tabForm.test(message.tab) ? message.tab : '';
    ports.set(port, { endpoint, credential: typeof message.credential === 'string' ? message.credential : '', topics: wanted.slice(0, maxTopics), tab });
    send(port, { type: 'status', status });
    if (store.ready && !stale) send(port, { type: 'snapshot', cursor: store.cursor, states: store.list() });
    if (!controller || plan() !== running) restart();
  }

  function receiveMessage(port: Port, message: unknown) {
    if (message === null || typeof message !== 'object') return;
    const m = message as Record<string, unknown>;
    if (m.type === 'hello') { hello(port, m); return; }
    const tab = ports.get(port);
    if (!tab) return;
    if (m.type === 'credential') {
      tab.credential = typeof m.credential === 'string' ? m.credential : '';
      if (!controller || plan() !== running || status.state === 'idle') restart();
    } else if (m.type === 'resync') {
      store.forget();
      stale = true;
      failures = 0;
      delay = firstDelay;
      // Always reported, also when the status already says so: the tab that asked takes this
      // message as the mark after which what it receives is fresh (see `connect`).
      status = { state: 'resyncing', reason: 'requested' };
      broadcast({ type: 'status', status });
      restart();
    } else if (m.type === 'bye') {
      ports.delete(port);
      if (!ports.size) { stop(); status = { state: 'idle', reason: '' }; }
      else if (plan() !== running) restart();
    }
  }

  scope.addEventListener?.('online', () => {
    if (ports.size && status.state !== 'live') { failures = 0; delay = firstDelay; restart(); }
  });
  scope.addEventListener?.('offline', () => {
    if (ports.size) setStatus('offline', 'network');
  });

  return {
    attach(port: Port) {
      port.onmessage = (event) => receiveMessage(port, event.data);
      port.start?.();
    },
  };
}

export interface ConnectOptions {
  /** The stream's address: `<worktree>/api/events` on this origin. */
  endpoint: string;
  /** The address of the built worker file. */
  worker?: string;
  /** False reads the stream in this tab alone. */
  shared?: boolean;
  credential(): string;
  topics(): string[];
  /** The tab ID the page attached with, when it has one. */
  tab?(): string;
  /** The session ended: renew it and say whether `credential()` now returns a fresh one. */
  unauthorized?(credential: string): Promise<boolean> | boolean;
  onStatus?(status: StreamStatus): void;
  onSnapshot?(message: SnapshotMessage): void;
  onDelta?(message: DeltaMessage): void;
}
export interface EventsClient { readonly mode: string; start(): void; stop(): void; resync(): void }

/**
 * The page's side. `start` and `stop` follow the console session; every callback is optional.
 * `options.shared === false` forces a stream for this tab alone, which is also the fallback when
 * SharedWorker is unavailable.
 */
export function connect(options: ConnectOptions): EventsClient {
  let port: Port | null = null, mode = '', started = false, delivered = false;
  // Resyncs this tab asked for that the hub has not confirmed yet. Until the hub confirms, a
  // snapshot or delta in the queue is from before the request: it is dropped, so the page does
  // not show old values again after it forgot them.
  let awaiting = 0;
  // Read the stream in this tab: SharedWorker is missing, failed to start,
  // or cannot reach the console (some embedded browsers).
  function alone() {
    if (mode === 'shared' && port) port.postMessage({ type: 'bye' });
    awaiting = 0;
    port = local();
    listen(port);
    if (started) greet();
  }
  function local(): Port {
    const channel = new MessageChannel();
    createHub().attach(channel.port1);
    mode = 'tab';
    return channel.port2;
  }
  function listen(target: Port) {
    target.onmessage = async (event) => {
      const message = event.data as HubMessage | null;
      if (!started || target !== port || message === null || typeof message !== 'object') return;
      if (message.type === 'status') {
        if (mode === 'shared' && !delivered && message.status.state === 'offline' && message.status.reason === 'network') { alone(); return; }
        if (awaiting && message.status.state === 'resyncing' && message.status.reason === 'requested') awaiting--;
        options.onStatus?.(message.status);
      } else if (awaiting && (message.type === 'snapshot' || message.type === 'delta')) return;
      else if (message.type === 'snapshot') { delivered = true; options.onSnapshot?.(message); }
      else if (message.type === 'delta') options.onDelta?.(message);
      else if (message.type === 'unauthorized') {
        const renewed = await options.unauthorized?.(message.credential);
        if (started && target === port) target.postMessage({ type: 'credential', credential: renewed ? options.credential() : '' });
      }
    };
    target.start?.();
  }
  function greet() {
    (port as Port).postMessage({ type: 'hello', endpoint: options.endpoint, credential: options.credential(), topics: options.topics(), tab: options.tab?.() || '' });
  }
  function open(): Port {
    if (options.shared !== false && typeof scope.SharedWorker === 'function') {
      try {
        const worker = new SharedWorker(options.worker || 'event-worker.js', { name: 'agentflow-events' });
        mode = 'shared';
        worker.onerror = () => { if (mode === 'shared') alone(); };
        return worker.port;
      } catch { /* Blocked by the browser: fall through. */ }
    }
    return local();
  }
  return {
    get mode() { return mode; },
    start() {
      if (!port) { port = open(); listen(port); }
      started = true;
      greet();
    },
    stop() {
      if (!started) return;
      started = false;
      awaiting = 0;
      (port as Port).postMessage({ type: 'bye' });
    },
    resync() {
      if (!started) return;
      awaiting++;
      (port as Port).postMessage({ type: 'resync' });
    },
  };
}
