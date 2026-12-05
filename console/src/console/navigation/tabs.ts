import { decodeTabsState, type TabNavigation } from '../contracts/wire.gen';

/**
 * A console tab on the event stream (docs/events.md, "Tabs on the stream"). The tab attaches
 * with its ID, the shared stream lists that ID in tab= so the console keeps it attached, and a
 * navigation for this tab arrives in the worktree's "tabs" state. The Agent Commander
 * capability travels only in the attach request's header: the stream and its worker never see
 * it.
 *
 * The tab is an Idempotent Receiver: a snapshot may repeat a navigation, and the tab acts on
 * each navigation ID once.
 */

export type Navigation = TabNavigation;
/** What the page answers to a navigation: null rejects it; `perform` runs after the console took the acknowledgement. */
export type NavigationResult = { readonly handled?: boolean; readonly blocked?: string; readonly perform?: () => void } | null;

export interface TabOptions {
  credential(): string;
  commander(): string;
  unauthorized(key: string): Promise<boolean>;
  navigate(event: Navigation): NavigationResult;
  request(path: string, body: unknown): Promise<unknown>;
  send?(path: string, options: RequestInit): Promise<Response>;
}

export interface ConsoleTabs {
  /** The ID to list in the stream's tab= parameter. */
  readonly id: string;
  readonly active: boolean;
  start(): void;
  /** Attach again with the current Commander capability. */
  refresh(): void;
  /** The "tabs" state of this tab's worktree, from a snapshot or a delta. */
  receive(value: unknown): void;
  stop(): void;
}

/** Remembers the last `limit` IDs it was asked about. `first` is true once for each. */
function once(limit: number): (id: string) => boolean {
  const seen: string[] = [];
  return (id) => {
    if (seen.includes(id)) return false;
    seen.push(id);
    if (seen.length > limit) seen.shift();
    return true;
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
/** A navigation whose destination fields are present but are not text is damaged: the page rejects it. */
const sound = (raw: Record<string, unknown>): boolean => (['screen', 'role', 'target'] as const).every((name) => !raw[name] || typeof raw[name] === 'string');

export function consoleTabs({ credential, commander, unauthorized, navigate, request, send = (path, options) => fetch(path, options) }: TabOptions): ConsoleTabs {
  const firstDelay = 250, lastDelay = 10000;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
  const first = once(32);
  let active = false, epoch = 0;
  let pending: Promise<void> | null = null;

  function post(path: string, key: string, extra: { headers?: Record<string, string>; keepalive?: boolean } = {}): Promise<Response> {
    return send(path, {
      method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error', keepalive: extra.keepalive,
      headers: { 'Content-Type': 'application/json', 'X-Agentflow-Request': 'console', Authorization: 'Bearer ' + key, ...extra.headers },
      body: JSON.stringify({ tab: id }),
    });
  }

  // Attach until the console accepts the tab. A refused tab (400, 403, 404, 503) stays
  // detached; a busy console (429) or a network error is retried.
  async function attach(run: number): Promise<void> {
    let delay = firstDelay;
    while (active && run === epoch) {
      const key = credential();
      if (!key) return;
      const actor = commander();
      let status = 0;
      try { status = (await post('api/tabs/attach', key, { headers: actor ? { 'X-Agentflow-Commander': actor } : {} })).status; } catch { /* The console is unreachable: retry. */ }
      if (!active || run !== epoch) return;
      if (status === 204 || status === 200) return;
      if (status === 401) {
        if (!(await unauthorized(key))) return;
        continue;
      }
      // 503: the console has no event stream for this worktree, so it cannot navigate this
      // tab. receive() attaches again once a snapshot arrives.
      if (status === 400 || status === 403 || status === 404 || status === 503) return;
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, lastDelay);
    }
  }

  function ensure(): void {
    if (!active || pending) return;
    const mine = attach(epoch);
    pending = mine;
    void mine.finally(() => { if (pending === mine) pending = null; });
  }

  async function act(event: Navigation, damaged: boolean): Promise<void> {
    const result = damaged ? null : navigate(event);
    // Keep foreground inputs stable between saving a cross-worktree snapshot and committing
    // the acknowledged navigation.
    const switching = Boolean(event.target && result?.perform);
    if (switching) document.body.inert = true;
    try {
      await request('api/tabs/ack', { tab: id, id: event.id, handled: result?.handled === true, blocked: result?.blocked });
      result?.perform?.();
    } catch { /* The request expired: the caller opens the destination itself. */ } finally {
      if (switching) document.body.inert = false;
    }
  }

  return {
    id,
    get active() { return active; },
    start() {
      if (active) return;
      active = true;
      ensure();
    },
    refresh() {
      if (!active) return;
      epoch++;
      pending = null;
      ensure();
    },
    receive(value) {
      if (!active || !isObject(value)) return;
      const state = decodeTabsState(value);
      // The console dropped this tab (its stream was away past the grace period).
      if (!state.tabs.some((entry) => entry.tab === id)) ensure();
      const raw = value['navigation'];
      const event = state.navigation;
      if (!event || !isObject(raw) || event.tab !== id || typeof raw['id'] !== 'string' || !first(event.id)) return;
      void act(event, !sound(raw));
    },
    stop() {
      if (!active) return;
      active = false;
      epoch++;
      pending = null;
      const key = credential();
      if (key) post('api/tabs/leave', key, { keepalive: true }).catch(() => undefined);
    },
  };
}
