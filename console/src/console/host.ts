/**
 * The agentflow daemon, for real. The embedded build of the console is served by `agentflow ui`
 * as the console's home, next to the current console, and this part is its only way to the daemon:
 *
 *   - the session: the same tab session and remembered browser grant as the current console;
 *   - `request`: one client for every `api/` address (GoF Facade), which renews an ended session once;
 *   - the event stream: the console's shared stream (`event-worker.js`, one per browser and
 *     repository), whose events are translated to this bus (EIP Message Translator), so every
 *     part hears the daemon the same way it hears the simulated one.
 *
 * Nothing polls: after the first read of `api/state`, the overview arrives over the stream.
 */
import { createStore, definePart, event, t, type PartContext } from '../sdk/core';
import type { DaemonApi, DaemonState } from './daemon';

/** The daemon's `bus.Event`, as the stream delivers it. */
interface WireEvent {
  id?: string;
  type?: string;
  source?: string;
  worktree?: string;
  seq?: number;
  time?: string;
  payload?: Record<string, unknown>;
}

interface StateEntry { projection: string; worktree?: string; state?: Record<string, unknown> | null }
interface StreamStatus { state: string; reason?: string }

interface EventsClient { start(): void; stop(): void; resync(): void }
interface EventsModule {
  connect(options: {
    endpoint: string;
    worker: string;
    credential(): string;
    topics(): string[];
    unauthorized(credential: string): Promise<boolean>;
    onStatus(status: StreamStatus): void;
    onSnapshot(frame: { states: StateEntry[] }): void;
    onDelta(frame: { states: StateEntry[]; event: WireEvent | null }): void;
  }): EventsClient;
}

const P = {
  text: t.doc(t.string, 'One line for people.'),
  step: t.doc(t.string, 'The flow step this event belongs to. Empty when it belongs to none.'),
  data: t.doc(t.opt(t.any), 'The event as the daemon sent it.'),
};

/** The daemon's event types the console draws, with the flow step each belongs to. */
const TYPES: Array<[type: string, title: string, step: string]> = [
  ['git.head.changed', 'The checked-out commit or branch changed', 'start'],
  ['git.refs.changed', 'A branch or tag changed', 'start'],
  ['git.worktrees.changed', 'A worktree was added or removed', 'start'],
  ['git.index.changed', 'The staged files changed', 'commit'],
  ['git.operation.changed', 'A rebase, merge or similar started or ended', 'commit'],
  ['commit.created', 'A commit was made', 'commit'],
  ['hook.ran', 'A git or client hook ran', 'commit'],
  ['gh.pr.updated', 'A pull request changed', 'pr'],
  ['gh.ci.updated', 'Checks changed on a pull request', 'checks'],
  ['gh.issue.updated', 'An issue changed', ''],
  ['gh.health.changed', 'The connection to GitHub changed', ''],
  ['config.layer.changed', 'A configuration file changed on disk', ''],
  ['approval.requested', 'An operation asks for approval', ''],
  ['approval.resolved', 'An approval was answered', ''],
  ['approval.expired', 'An approval expired', ''],
  ['op.requested', 'An operation was requested', ''],
  ['op.prepared', 'An operation was prepared', ''],
  ['op.suggested', 'An operation was suggested', ''],
  ['op.awaiting_approval', 'An operation waits for approval', ''],
  ['op.applied', 'An operation was applied', ''],
  ['op.failed', 'An operation failed', ''],
];
const OTHER = 'daemon.event.received';

export const HOST_EVENTS = [
  ...TYPES.map(([type, title, step]) => event(type, P, { title, example: { text: '', step } })),
  event(OTHER, P, { title: 'The daemon sent an event the console has no name for', example: { text: 'plugin.loaded', step: '' } }),
];
const STEP = new Map(TYPES.map(([type, , step]) => [type, step]));

/** One line from a payload: its first few plain values. */
function lineOf(payload: Record<string, unknown> | undefined): string {
  if (!payload) return '';
  const out: string[] = [];
  for (const [k, v] of Object.entries(payload)) {
    if (v === '' || v == null || typeof v === 'object') continue;
    out.push(`${k.replace(/_/g, ' ')} ${String(v)}`);
    if (out.length === 3) break;
  }
  return out.join(', ');
}

const NOTES: Record<string, string> = {
  unsupported: 'This console does not serve live updates.',
  forbidden: 'The console refused the live stream for this worktree.',
  busy: 'Too many live streams are open for this console. Close another console tab.',
  unavailable: 'Live updates are not available for this worktree yet. The console keeps trying.',
  network: 'Cannot reach the local agentflow process. Check that agentflow ui is still running.',
};
const SIGN_IN = 'This browser is not signed in to the console. Run agentflow ui in this worktree to open it.';

function setup(ctx: PartContext): DaemonApi & { request<T>(path: string, body?: unknown): Promise<T> } {
  const { port } = ctx;
  // The console of this worktree is one folder up: /w/<worktree>/ serves the current console and /w/<worktree>/next/ this one.
  const base = new URL('../', location.href);
  const worktree = /^\/w\/([a-z0-9][a-z0-9-]{0,62})\/$/.exec(base.pathname)?.[1] || '*';
  const sessionKey = 'agentflow.session:' + base.pathname;
  const rememberKey = 'agentflow.browser';
  const store = createStore<DaemonState>({ real: true, link: 'connecting', note: '', repository: '', branch: '', head: '' });

  let session = '';
  try { session = sessionStorage.getItem(sessionKey) || ''; } catch { /* the session then lives in this page only */ }
  let resuming: Promise<boolean> | null = null;
  let stopped = false;
  let client: EventsClient | null = null;

  const post = (path: string, body: unknown, credential: string) => fetch(new URL(path, base), {
    method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Agentflow-Request': 'console', ...(credential ? { Authorization: 'Bearer ' + credential } : {}) },
    body: JSON.stringify(body),
  });

  /** A new tab session from the grant this browser remembers. It never extends the grant. */
  function resume(previous: string): Promise<boolean> {
    if (session && session !== previous) return Promise.resolve(true);
    if (resuming) return resuming;
    let grant = '';
    try { grant = localStorage.getItem(rememberKey) || ''; } catch { /* no storage: sign in again */ }
    if (!grant) return Promise.resolve(false);
    resuming = (async () => {
      try {
        const res = await post('api/resume', { remember: grant }, '');
        const data = await res.json().catch(() => ({})) as { session?: unknown };
        if (!res.ok || typeof data.session !== 'string' || !data.session) return false;
        session = data.session;
        try { sessionStorage.setItem(sessionKey, session); } catch { /* keep it in this page */ }
        return true;
      } catch { return false; } finally { resuming = null; }
    })();
    return resuming;
  }

  async function request<T>(path: string, body?: unknown, retried = false): Promise<T> {
    const credential = session;
    let res: Response;
    try {
      res = body === undefined
        ? await fetch(new URL(path, base), { cache: 'no-store', credentials: 'omit', redirect: 'error', headers: { Accept: 'application/json', ...(credential ? { Authorization: 'Bearer ' + credential } : {}) } })
        : await post(path, body, credential);
    } catch { throw new Error(NOTES.network); }
    const data = await res.json().catch(() => ({})) as { error?: string };
    if (res.status === 401) {
      if (!retried && await resume(credential)) return request<T>(path, body, true);
      throw new Error(SIGN_IN);
    }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
    return data as T;
  }

  const own = (e: StateEntry) => e.projection === 'overview' && (worktree === '*' || e.worktree === worktree);
  function overview(states: StateEntry[]) {
    const o = states.find(own)?.state;
    if (!o) return;
    store.patch({ branch: typeof o.branch === 'string' ? o.branch : '', head: typeof o.head === 'string' ? o.head : '' });
  }

  function translate(e: WireEvent | null) {
    if (!e || typeof e.type !== 'string') return;
    // navigation between console tabs and AI session output are not delivery events
    if (e.type.startsWith('ui.') || e.type.startsWith('ai.')) return;
    const known = STEP.has(e.type);
    const text = lineOf(e.payload);
    port.publish({
      type: known ? e.type : OTHER,
      payload: { text: known ? text : [e.type, text].filter(Boolean).join(': '), step: STEP.get(e.type) || '', data: e },
      worktree: e.worktree, time: e.time,
    });
  }

  /** The stream reader is the current console's own file, so both consoles share one stream. */
  function loadEvents(): Promise<EventsModule> {
    const have = (globalThis as { AgentflowEvents?: EventsModule }).AgentflowEvents;
    if (have) return Promise.resolve(have);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('event-worker.js', base).href;
      s.onload = () => { const m = (globalThis as { AgentflowEvents?: EventsModule }).AgentflowEvents; if (m) resolve(m); else reject(new Error('no stream reader')); };
      s.onerror = () => reject(new Error('no stream reader'));
      document.head.appendChild(s);
    });
  }

  async function connect() {
    if (!session && !await resume('')) { store.patch({ link: 'signed-out', note: SIGN_IN }); return; }
    try {
      const st = await request<{ repository?: string; branch?: string; head?: string }>('api/state');
      if (stopped) return;
      store.patch({ repository: st.repository || '', branch: st.branch || '', head: st.head || '' });
    } catch (err) {
      const note = err instanceof Error ? err.message : String(err);
      store.patch({ link: note === SIGN_IN ? 'signed-out' : 'offline', note });
      if (note === SIGN_IN) return;
    }
    let events: EventsModule;
    try { events = await loadEvents(); } catch { store.patch({ link: 'offline', note: NOTES.unsupported }); return; }
    if (stopped) return;
    client = events.connect({
      endpoint: new URL('api/events', base).href,
      worker: new URL('event-worker.js', base).href,
      credential: () => session,
      topics: () => [`*/${worktree}/git.**`, `*/${worktree}/config.**`, '*/*/gh.**', '*/*/commit.created', '*/*/hook.ran', '*/*/git.head.changed', '*/*/git.worktrees.changed', '*/*/approval.**', '*/*/op.**'],
      unauthorized: (credential) => resume(credential),
      onStatus(status) {
        const link = status.state === 'live' ? 'live' : status.state === 'offline' ? 'offline' : status.state === 'reconnecting' ? 'reconnecting' : 'connecting';
        store.patch({ link, note: link === 'offline' ? NOTES[status.reason || 'network'] || NOTES.network : '' });
      },
      onSnapshot({ states }) { overview(states); },
      onDelta({ states, event: e }) { overview(states); translate(e); },
    });
    client.start();
  }

  ctx.onStop(() => { stopped = true; client?.stop(); client = null; });
  return {
    store,
    request,
    run() { if (!client && !stopped) void connect(); },
    halt() { client?.stop(); },
  };
}

export type HostApi = ReturnType<typeof setup>;

export const hostPart = definePart<HostApi>({
  id: 'daemon',
  title: 'Agentflow daemon',
  version: '0.1.0',
  desc: 'The local agentflow daemon: the console session, its api addresses and the live event stream.',
  kind: 'daemon',
  source: 'daemon',
  events: HOST_EVENTS,
  setup,
});
