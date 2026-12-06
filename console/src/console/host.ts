/**
 * The agentflow daemon, for real. The embedded build of the console is served by `agentflow ui`
 * at its worktree's address, and this part is its only way to the daemon:
 *
 *   - the session: a tab session and a remembered browser grant;
 *   - `request`: one client for every `api/` address (GoF Facade), which renews an ended session once;
 *   - the event stream: one shared stream per browser and repository (`events/stream.ts`, in a
 *     SharedWorker with a single-tab fallback), whose events are translated to this bus (EIP Message Translator), so every
 *     part hears the daemon the same way it hears the simulated one.
 *
 * Nothing polls: after the first read of `api/state`, the overview arrives over the stream.
 */
import { createStore, definePart, event, t, type PartContext } from '../sdk/core';
import type { DaemonApi, DaemonState } from './daemon';
import { connect as connectEvents, type EventsClient } from './events/stream';
// The stream's worker, built as its own same-origin file (assets/event-worker.js).
import workerUrl from './events/worker?worker&url';
import { announce } from './live/announce';
import { navigationBlock } from './navigation/guard';
import { consoleTabs } from './navigation/tabs';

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

interface StateEntry { projection: string; worktree?: string; state?: unknown }
interface Overview { branch?: string; head?: string }
export interface StreamStatus { state: string; reason?: string }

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
const ENDED = 'Your local console session has ended.';
const RECONNECT_COMMANDER = 'Open this worktree again from its Agent Commander session to see worker requests or send a reply.';

/** What the reader sees: the opening screen, the console, or the reconnect help. */
export type Phase = 'opening' | 'connected' | 'reconnect';

/** One entry of "Needs attention", as `api/state` and `api/activity` report it. */
export interface AttentionItem { title: string; detail?: string; url?: string; run_id?: string; request_id?: string }

/** Repository files returned by the classic console's initial state request. */
export interface ConfigurationFile { path: string; kind: string; editable: boolean; content?: string; digest?: string; reason?: string }

/** The checkout as `api/state` reports it. The stream keeps the facts it follows current after that. */
export interface LoadedState {
  root?: string;
  repository?: string;
  version?: string;
  pin?: string;
  branch?: string;
  head?: string;
  dirty?: boolean;
  dirty_count?: number;
  attention?: AttentionItem[];
  completions?: { branches?: string[]; remotes?: string[]; repositories?: string[] };
  config?: { problems?: string[]; files?: ConfigurationFile[]; core?: Record<string, unknown>; providers?: { roles?: Array<{ role: string; selected?: string; settings?: Array<{ path: string; value?: unknown }> }> } };
}

/** The states the stream delivers, as received. `null` until the stream has one. */
export interface LiveStates { overview: unknown; activity: unknown; approvals: unknown; timeline: unknown; tabs: unknown; ai: unknown; settings: unknown; plugins: unknown; harnesses: unknown }
const NO_STATES: LiveStates = { overview: null, activity: null, approvals: null, timeline: null, tabs: null, ai: null, settings: null, plugins: null, harnesses: null };

export interface HostState extends DaemonState {
  phase: Phase;
  /** Why the reconnect help is showing. */
  reason: string;
  /** A session exists, so "Try again" can work. */
  signed: boolean;
  loaded: LoadedState | null;
  /** When `loaded` arrived, in ms. */
  loadedAt: number;
  /** The stream's own status: idle, connecting, live, reconnecting, resyncing or offline, with a reason. */
  stream: StreamStatus;
  /** The stream has delivered a snapshot since the last resync. */
  ready: boolean;
  live: LiveStates;
  /** An Agent Commander session opened this tab. */
  commander: boolean;
  /** A reload is running. */
  loading: boolean;
  /** Worker requests from Agent Commander (`api/activity`): the one part of the Overview the stream does not carry. */
  requests: AttentionItem[];
  /** Why worker requests are missing or a reply cannot be sent. */
  commanderNote: string;
  /** Why the last navigation sent to this tab was refused. Empty once one is followed or the reader dismisses it. */
  navigationNote: string;
}

/** Screens of a launch link (`agentflow ui --screen NAME`) and the page each opens here. */
const SCREENS: Record<string, string> = {
  overview: 'overview', settings: 'settings', providers: 'settings', autonomy: 'settings', plugins: 'plugins',
  harnesses: 'harnesses', ai: 'ai', configuration: 'flow',
};

/**
 * The page a screen name opens. A name this console does not have, such as a screen of an
 * earlier console, opens the Overview with a note that says so.
 */
/** The provider roles a launch or a navigation may select on the Providers group of Settings. */
export const PROVIDER_ROLES: readonly string[] = ['code_hosting', 'task_management', 'knowledge_base', 'devops.checks', 'devops.deployments', 'devops.releases', 'secops', 'notifications'];

/**
 * The address a screen name opens. Providers and Autonomy are groups of the Settings page and
 * keep their own addresses; a provider role selects its group there.
 */
export function screenAddress(screen: string, role = ''): string {
  if (screen === 'providers') return 'providers' + (PROVIDER_ROLES.includes(role) ? '?role=' + encodeURIComponent(role) : '');
  return screen === 'autonomy' ? 'autonomy' : screenPage(screen).page;
}

export function screenPage(screen: string): { page: string; note: string } {
  const page = Object.hasOwn(SCREENS, screen) ? SCREENS[screen] : undefined;
  if (page) return { page, note: '' };
  return { page: 'overview', note: SCREEN_NAME.test(screen) ? `This console has no screen named “${screen}”. Overview is open instead.` : '' };
}

/** The form of a screen name, as `agentflow ui` accepts it. Anything else is not a name and is never shown. */
const SCREEN_NAME = /^[a-z][a-z0-9_-]{0,31}$/;

type Failure = Error & { status?: number; body?: Record<string, unknown> };

function setup(ctx: PartContext) {
  const { port } = ctx;
  // A browser fixture can exercise the same controller and stream client in isolation.
  const fixture = (window as Window & { __agentflowTabsFixture?: (tabs: typeof consoleTabs, connect: typeof connectEvents) => void }).__agentflowTabsFixture;
  fixture?.(consoleTabs, connectEvents);
  // The console is the page of its worktree's folder, /w/<worktree>/, and every `api/` address is under it.
  const base = new URL('./', location.href);
  const worktree = /^\/w\/([a-z0-9][a-z0-9-]{0,62})\/$/.exec(base.pathname)?.[1] || '*';
  const sessionKey = 'agentflow.session:' + base.pathname;
  const commanderKey = 'agentflow.commander:' + base.pathname;
  const rememberKey = 'agentflow.browser'; // localStorage is isolated by clone origin
  const store = createStore<HostState>({
    real: true, link: 'connecting', note: '', repository: '', branch: '', head: '',
    phase: 'opening', reason: '', signed: false, loaded: null, loadedAt: 0,
    stream: { state: 'connecting', reason: '' }, ready: false, live: NO_STATES, commander: false, loading: false, requests: [], commanderNote: '', navigationNote: '',
  });

  let session = '';
  try { session = sessionStorage.getItem(sessionKey) || ''; } catch { /* a launch also works without storage */ }
  // The Agent Commander capability of the launching session. It stays in this tab and never
  // enters the remembered browser grant.
  let commander = '';
  let epoch = 0; // counts changes of the Agent Commander capability
  try { commander = sessionStorage.getItem(commanderKey) || ''; } catch { /* a fresh launch still works in memory */ }
  let memoryGrant = '';
  let resuming: Promise<boolean> | null = null;
  let stopped = false;
  let client: EventsClient | null = null;
  let loads = 0;
  let configTimer: ReturnType<typeof setTimeout> | undefined;
  store.patch({ signed: !!session, commander: !!commander });

  // The launch credential lives only in the fragment and leaves the address before it is
  // exchanged. Only known screens become a page.
  let launch: string | null = null;
  function takeLaunch(): boolean {
    const params = new URLSearchParams(location.hash.slice(1));
    if (!params.has('launch')) return false;
    launch = params.get('launch') || '';
    const screen = params.get('screen') || '';
    const opened = screenPage(screen);
    const page = screenAddress(screen, params.get('role') || '');
    if (opened.note) store.patch({ navigationNote: opened.note });
    try { history.replaceState(null, '', location.pathname + location.search + '#' + page); } catch { /* the frame may refuse */ }
    // the address changed without an event: tell the page which screen it now names
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return true;
  }
  takeLaunch();

  const rememberGrant = () => { try { return localStorage.getItem(rememberKey) || ''; } catch { return memoryGrant; } };

  function setCommander(value: unknown) {
    const previous = commander;
    commander = typeof value === 'string' ? value : '';
    try {
      if (commander) sessionStorage.setItem(commanderKey, commander);
      else sessionStorage.removeItem(commanderKey);
    } catch { /* use the context only in this page */ }
    // worker requests belong to the capability they were read with
    epoch++;
    store.patch({ commander: !!commander, requests: [], ...(commander ? { commanderNote: '' } : {}) });
    if (commander !== previous) tabs.refresh();
  }

  /** Read the worker requests. Only a tab that Agent Commander opened asks; the daemon reads the capability from the header. */
  async function loadRequests() {
    if (!commander) return;
    const mine = epoch;
    let requests: AttentionItem[] = [], note: string | undefined;
    try { requests = (await request<{ attention?: AttentionItem[] }>('api/activity')).attention || []; }
    catch (err) { note = err instanceof Error ? err.message : String(err); }
    if (mine !== epoch || stopped) return;
    store.patch(note === undefined ? { requests } : { requests: [], commanderNote: note });
  }

  function accept(data: { session?: unknown; remember?: unknown; commander?: unknown }, freshLaunch = false) {
    if (typeof data.session !== 'string' || !data.session) throw new Error('The local console could not start this session.');
    session = data.session;
    if (freshLaunch) setCommander(data.commander);
    try { sessionStorage.setItem(sessionKey, session); } catch { /* keep this worktree session in memory */ }
    if (typeof data.remember === 'string' && data.remember) {
      memoryGrant = data.remember;
      try { localStorage.setItem(rememberKey, memoryGrant); } catch { /* use the grant in this tab */ }
    }
    store.patch({ signed: true });
  }

  /** A new tab session from the grant this browser remembers. It never extends the grant. */
  function resume(previous: string): Promise<boolean> {
    if (session && session !== previous) return Promise.resolve(true);
    if (resuming) return resuming;
    const grant = rememberGrant();
    if (!grant) return Promise.resolve(false);
    resuming = (async () => {
      try {
        const result = await request<{ session?: unknown; remember?: unknown }>('api/resume', { remember: grant });
        if (session === previous) accept(result);
        return Boolean(session);
      } catch (err) {
        if ((err as Failure).status === 401 && rememberGrant() === grant) {
          memoryGrant = '';
          try { localStorage.removeItem(rememberKey); } catch { /* memory was cleared */ }
        }
        return false;
      } finally { resuming = null; }
    })();
    return resuming;
  }

  /** The session ended and could not be renewed: back to the reconnect help. */
  function expire(previous: string) {
    if (session !== previous) return;
    session = '';
    setCommander('');
    try { sessionStorage.removeItem(sessionKey); } catch { /* memory was cleared */ }
    showConnection(ENDED);
  }

  async function renew(previous: string): Promise<boolean> {
    if (await resume(previous)) return true;
    expire(previous);
    return false;
  }

  /**
   * One client for every `api/` address. It sends what the classic console sends: the session
   * as a Bearer header (never for the two addresses that start one), the console marker on a
   * write, and the Agent Commander capability only where the daemon reads it.
   */
  async function request<T>(path: string, body?: unknown, retried = false): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const credential = session;
    const bootstrap = path === 'api/session' || path === 'api/resume';
    const commanderRequest = path === 'api/activity' || path === 'api/reply';
    if (path === 'api/reply' && !commander) throw new Error(RECONNECT_COMMANDER);
    const asked = epoch;
    if (commanderRequest && commander) headers['X-Agentflow-Commander'] = commander;
    if (credential && !bootstrap) headers.Authorization = 'Bearer ' + credential;
    const options: RequestInit = { headers, cache: 'no-store', credentials: 'omit', redirect: 'error' };
    if (body !== undefined) {
      options.method = 'POST';
      headers['Content-Type'] = 'application/json';
      headers['X-Agentflow-Request'] = 'console';
      options.body = JSON.stringify(body);
    }
    let res: Response;
    try { res = await fetch(new URL(path, base), options); } catch { throw new Error(NOTES.network); }
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (commanderRequest && asked !== epoch) throw new Error('The Commander session changed. Use Resync to load its worker requests.');
    if (commanderRequest && data.commander_reconnect === true) {
      setCommander('');
      const why = (typeof data.error === 'string' && data.error) || (typeof data.warning === 'string' && data.warning) || RECONNECT_COMMANDER;
      store.patch({ commanderNote: why });
      if (path === 'api/reply') throw new Error((typeof data.error === 'string' && data.error) || RECONNECT_COMMANDER);
    }
    if (!res.ok) {
      if (res.status === 401) {
        const error: Failure = new Error(path === 'api/session' ? 'This one-time link was already used or has expired.' : ENDED);
        error.status = res.status;
        if (!bootstrap) {
          if (!retried && await resume(credential)) return request<T>(path, body, true);
          expire(credential);
        }
        throw error;
      }
      throw Object.assign(new Error(typeof data.error === 'string' && data.error ? data.error : `Request failed (${res.status}).`), { status: res.status, body: data });
    }
    return data as T;
  }

  // Tab navigation is delivered by the worktree's tabs projection.
  const tabs = consoleTabs({
    credential: () => session, commander: () => commander, unauthorized: renew, request,
    send: (path, options) => fetch(new URL(path, base), options),
    navigate(event) {
      const { note } = screenPage(event.screen);
      if (!SCREEN_NAME.test(event.screen) || (event.role && (event.screen !== 'providers' || !PROVIDER_ROLES.includes(event.role)))) return null;
      const page = screenAddress(event.screen, event.role || '');
      let next: URL | undefined;
      if (event.target) {
        try { next = new URL(event.target); } catch { return null; }
        if (next.origin !== location.origin || next.username || next.password || next.search || !/^\/w\/[a-z0-9][a-z0-9-]{0,62}\/$/.test(next.pathname)) return null;
      }
      window.focus();
      epoch++;
      store.patch({ requests: [], ...(store.get().requests.length ? { commanderNote: 'Worker requests were cleared when this tab was asked to navigate. Use Resync to load them again.' } : {}) });
      if (!next && location.hash === `#${page}`) {
        if (note) { announce(note); store.patch({ navigationNote: note }); }
        return { handled: true };
      }
      // A screen that would lose work says so through its navigation guard.
      const blocked = navigationBlock(Boolean(next));
      if (blocked) {
        const why = blocked === 'publishing' ? 'A save is in progress. Request the page again once it finishes.' : 'This tab holds edits the browser could not store. Save or discard them before this tab opens another worktree.';
        // Said once and left on the page: the reader may be looking elsewhere when it is read out.
        announce(why);
        store.patch({ navigationNote: why });
        return { blocked };
      }
      if (note) announce(note);
      if (store.get().navigationNote !== note) store.patch({ navigationNote: note });
      return { handled: true, perform() {
        if (next) location.assign(next.href);
        else { location.hash = page; window.dispatchEvent(new HashChangeEvent('hashchange')); }
      } };
    },
  });

  const own = (name: string) => (e: StateEntry) => e.projection === name && (worktree === '*' || e.worktree === worktree);
  const ownTabs = (e: StateEntry) => e.projection === 'tabs' && e.worktree === worktree;
  // A stream serves one repository, so a state without a worktree is this one's.
  const repo = (name: string) => (e: StateEntry) => e.projection === name && !e.worktree;
  const FINDERS: Array<[keyof LiveStates, (e: StateEntry) => boolean]> = [
    // Settings is a worktree projection.
    ['settings', own('settings')],
    // Plugins is a repository projection.
    ['plugins', repo('plugins')],
    // Harness detection is a repository projection.
    ['harnesses', repo('harnesses')],
    ['overview', own('overview')], ['activity', repo('activity')], ['approvals', repo('approvals')], ['timeline', repo('timeline')], ['tabs', ownTabs],
    // The AI projection covers the whole repository.
    ['ai', repo('ai')],
  ];
  function crumb(o: unknown) {
    const v = o as Overview | null;
    if (v) store.patch({ branch: typeof v.branch === 'string' ? v.branch : '', head: typeof v.head === 'string' ? v.head : '' });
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

  function events(): EventsClient {
    if (client) return client;
    client = connectEvents({
      endpoint: new URL('api/events', base).href,
      worker: workerUrl,
      tab: () => tabs.id,
      credential: () => session,
      topics: () => [`*/${worktree}/git.**`, `*/${worktree}/config.**`, '*/*/gh.**', '*/*/commit.created', '*/*/hook.ran', '*/*/git.head.changed', '*/*/git.worktrees.changed', '*/*/approval.**', '*/*/op.**', '*/*/ui.**',
        // A plugin's note on an operation is not an op.* event.
        '*/*/plugin.annotation.added',
        // AI sessions, delegations, compares and drafts update the repository AI projection.
        '*/*/ai.session.**', '*/*/ai.delegate.**', '*/*/ai.compare.**', '*/*/ai.draft.**'],
      unauthorized: renew,
      onStatus(status) {
        const link = status.state === 'live' ? 'live' : status.state === 'offline' ? 'offline' : status.state === 'reconnecting' ? 'reconnecting' : 'connecting';
        store.patch({ stream: status, link, note: link === 'offline' ? NOTES[status.reason || 'network'] || NOTES.network : '' });
      },
      onSnapshot({ states }) {
        const live = { ...NO_STATES };
        for (const [name, find] of FINDERS) live[name] = states.find(find)?.state ?? null;
        store.patch({ ready: true, live });
        crumb(live.overview);
        tabs.receive(live.tabs);
      },
      onDelta({ states, event: e }) {
        let live = store.get().live;
        for (const [name, find] of FINDERS) {
          const next = states.find(find);
          if (next) live = { ...live, [name]: next.state };
        }
        if (live !== store.get().live) { store.patch({ live }); crumb(live.overview); }
        const tabState = states.find(ownTabs);
        if (tabState) tabs.receive(tabState.state);
        const wire = e as WireEvent | null;
        translate(wire);
        // The configuration changed on disk: load the checkout again.
        if (wire?.type === 'config.layer.changed' && (!wire.worktree || wire.worktree === worktree)) {
          clearTimeout(configTimer);
          configTimer = setTimeout(() => {
            if (!session || store.get().phase !== 'connected') return;
            // The classic editor keeps a draft on its original checkout until the reader resyncs.
            if (!window.dispatchEvent(new Event('agentflow-before-config-reload', { cancelable: true }))) return;
            void load();
          }, 300);
        }
      },
    });
    return client;
  }

  /** Leave the console for the reconnect help. The stream stops; what was loaded stays in memory. */
  function showConnection(message: string) {
    tabs.stop();
    client?.stop();
    store.patch({ phase: 'reconnect', reason: message, signed: !!session, link: session ? 'offline' : 'signed-out', note: session ? message : SIGN_IN });
  }

  /** Read the checkout and start live updates. Also "Try again" and the first half of Resync. */
  async function load() {
    const revision = ++loads;
    store.patch({ loading: true });
    try {
      const next = await request<LoadedState>('api/state');
      if (!session || revision !== loads || stopped) return;
      // Never carry a draft from one checkout into another at the same address.
      const priorRoot = store.get().loaded?.root;
      if (priorRoot && next.root && priorRoot !== next.root && !window.dispatchEvent(new Event('agentflow-before-config-reload', { cancelable: true }))) {
        showConnection('This address now serves a different worktree. Reopen the console from the worktree where you started editing.');
        return;
      }
      store.patch({
        loaded: next, loadedAt: Date.now(), phase: 'connected', reason: '', signed: true,
        repository: next.repository || '', branch: next.branch || store.get().branch, head: next.head || store.get().head,
      });
      if (store.get().link === 'signed-out' || store.get().link === 'offline') store.patch({ link: 'connecting', note: '' });
      tabs.start();
      events().start();
      void loadRequests();
    } catch (err) {
      if (!session || revision !== loads || stopped) return;
      const message = err instanceof Error ? err.message : String(err);
      if (store.get().phase !== 'connected') showConnection(message);
      else void port.request('ui.toast', { text: message, tone: 'bad' });
    } finally {
      if (revision === loads) store.patch({ loading: false, signed: !!session });
    }
  }

  async function connect() {
    let reason = 'Open a local session for this worktree to continue.';
    if (launch !== null) {
      const ticket = launch;
      launch = null;
      try {
        accept(await request('api/session', { launch: ticket }), true);
      } catch (err) {
        const failure = err as Failure;
        if (failure.status !== 401) { showConnection(failure.message); return; }
        // A bookmarked or spent link may still have a valid browser grant.
        reason = failure.message;
      }
    }
    if (!session) await resume('');
    if (stopped) return;
    if (session) await load();
    else showConnection(reason);
  }

  let started = false;
  // A launch link opened in this tab while the console is showing.
  const onHash = () => { if (started && takeLaunch()) void connect(); };
  window.addEventListener('hashchange', onHash);
  const onHide = () => { tabs.stop(); client?.stop(); };
  const onShow = (e: PageTransitionEvent) => {
    if (store.get().phase !== 'connected') return;
    if (e.persisted) { epoch++; store.patch({ requests: [] }); void load(); } else { tabs.start(); client?.start(); }
  };
  window.addEventListener('pagehide', onHide);
  window.addEventListener('pageshow', onShow);
  ctx.onStop(() => {
    stopped = true; tabs.stop(); client?.stop(); client = null; clearTimeout(configTimer);
    window.removeEventListener('hashchange', onHash); window.removeEventListener('pagehide', onHide); window.removeEventListener('pageshow', onShow);
  });
  return {
    store,
    request,
    run() { if (!started && !stopped) { started = true; void connect(); } },
    halt() { tabs.stop(); client?.stop(); },
    /** "Try again" on the reconnect help: read the checkout with the session this tab has. */
    retry() { return load(); },
    /** Take away the line that says why a navigation was refused. */
    dismissNavigationNote() { store.patch({ navigationNote: '' }); },
    /** Resync: forget what the stream delivered, ask it for a fresh snapshot and read the checkout again. */
    resync() {
      store.patch({ live: NO_STATES, ready: false });
      client?.resync();
      return load();
    },
    /** The Agent Commander capability of this tab, for the request that attaches it. */
    commander: () => commander,
    /** Read the worker requests again, after a reply was delivered. */
    loadRequests,
    session: () => session,
    renew,
    worktree,
    base,
    /** The network, for a client that sets its own headers, such as the assistant's event stream. */
    send: (url: string, init: RequestInit) => fetch(url, init),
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
