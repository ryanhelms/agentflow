/**
 * SDK part "assistant": a chat in the side panel with a Claude Agent session that the daemon
 * hosts (docs/design/ui/assistant.md). The console speaks AG-UI to the daemon: an `HttpAgent`
 * posts each message to `api/assistant/run` and reads the event stream it answers with. There is
 * no start confirmation: sending the message is the confirmation, and every write and command
 * inside the session still asks (a permission card). The chat belongs to the checkout the console
 * serves, so a reload or a lost stream attaches again at `api/assistant/attach` with the cursor of
 * the last transcript item the page holds, and the daemon sends exactly what was missed.
 *
 * The messages, the plan and the run state live in the agent, read through CopilotKit's headless
 * hooks (provider.tsx). The store below holds only what the stream says that is not a message:
 * where the assistant runs, permission cards and why the last run ended.
 *
 * GoF: Facade (the commands), Observer (the agent subscriber), Memento (the checkpoint a dropped
 * stream goes back to). EIP: Request-Reply, Message Translator (AG-UI CUSTOM events to cards),
 * Idempotent Receiver (the cursor).
 */
// first: it sets zod up before AG-UI loads it
import './jitless';
import { HttpAgent, randomUUID, type AgentSubscriber, type HttpAgentFetchFn, type Message } from '@ag-ui/client';
import { command, createStore, definePart, event, t, type PartContext } from '../core';
import { readAsk, readCheckout, type Ask, type Checkout, type Problem } from './model';
import { createAssistantCore } from './provider';

/** What the assistant needs from the daemon part. Both the real host and the simulated daemon offer it. */
export interface AssistantHost {
  /** A JSON request to an `api/` address, with the console's headers and session renewal. */
  request<T>(path: string, body?: unknown): Promise<T>;
  /** The console session, sent as a Bearer credential. */
  session(): string;
  /** Renew an ended session once. */
  renew(previous: string): Promise<boolean>;
  /** The worktree's console address: every `api/` address is under it. */
  base: URL;
  /** The network: `fetch` for the real daemon, a scripted stream for the simulated one. */
  send(url: string, init: RequestInit): Promise<Response>;
}

export interface AssistantState {
  /** The chat's thread id, as the daemon knows it (one chat for each checkout). */
  thread: string;
  /** Where the assistant runs now: the context line under the title. */
  checkout: Checkout | null;
  asks: Ask[];
  /** Why the last run ended early. Cleared when the next run starts. */
  problem: Problem | null;
  /** The daemon's session for this chat (`agentflow.session`). */
  session: { id: string; state: string } | null;
  /** How the last turn ended (RUN_FINISHED's result). */
  turn: { turn: number; stopReason: string } | null;
  /** Stop was pressed and the run has not ended yet. */
  stopping: boolean;
  /** The stream was lost and the page is attaching again. */
  reconnecting: boolean;
}

const fresh = (thread: string, checkout: Checkout | null = null): AssistantState => ({ thread, checkout, asks: [], problem: null, session: null, turn: null, stopping: false, reconnecting: false });
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const RETRY = [500, 1000, 2000, 4000, 8000];
const REFRESH = 20_000;

export const runStarted = event('assistant.run.started', {}, {
  title: 'The assistant started a turn', visibility: 'private', delivery: 'transient', example: {},
});
export const runEnded = event('assistant.run.ended', { outcome: t.doc(t.string, 'finished, or the RUN_ERROR code: not_ready, limit, cancelled, refused.') }, {
  title: 'An assistant turn ended', visibility: 'private', delivery: 'transient', example: { outcome: 'finished' },
});

/** The text of a failed request: the daemon's `error` field when it sent one. */
function failure(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const http = /^HTTP (\d+): ([\s\S]*)$/.exec(raw);
  if (!http) return raw;
  try { const body = JSON.parse(http[2] as string) as { error?: unknown }; if (typeof body.error === 'string' && body.error) return body.error; } catch { /* not JSON */ }
  return `The assistant could not start (HTTP ${http[1]}).`;
}

/** What a stream that is lost goes back to: the messages as of the last cursor. */
interface Checkpoint { messages: Message[]; cursor: number; session: string }

function setup(ctx: PartContext) {
  const { port } = ctx;
  const host = ctx.use<AssistantHost>('daemon');
  const runUrl = new URL('api/assistant/run', host.base).href;
  const attachUrl = new URL('api/assistant/attach', host.base).href;

  // The cursor: the last transcript item of the session the page holds whole, and its session.
  let checkpoint: Checkpoint = { messages: [], cursor: 0, session: '' };
  let session = '';
  // The next request is an attach: it names what the page holds.
  let attaching = false;

  /** Each request carries what every console request carries: the marker of a console write and the session. */
  const transport: HttpAgentFetchFn = async (url, init) => {
    const once = (credential: string) => {
      const headers = new Headers(init.headers);
      headers.set('X-Agentflow-Request', 'console');
      if (credential) headers.set('Authorization', 'Bearer ' + credential);
      let body = init.body;
      if (attaching && typeof body === 'string') {
        const o = JSON.parse(body) as Record<string, unknown>;
        o.since = checkpoint.cursor;
        o.session = checkpoint.session;
        body = JSON.stringify(o);
      }
      return host.send(url, { ...init, body, headers, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    };
    const credential = host.session();
    const res = await once(credential);
    if (res.status === 401 && await host.renew(credential)) return once(host.session());
    return res;
  };
  const agent = new HttpAgent({ url: runUrl, agentId: 'assistant', fetch: transport });
  const core = createAssistantCore(agent);
  const store = createStore<AssistantState>(fresh(agent.threadId));

  // A run of a chat that was reset still reports while it ends: only this chat's runs change the store.
  const mine = (input: { threadId: string }) => input.threadId === store.get().thread;
  // Stop was pressed during this run: an abort that follows is the stop, not a failure.
  let stopped = false;
  // The turns this page has seen start, and who waits for the one that runs to end (Stop).
  let turns = 0;
  let ended: (() => void) | null = null;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  const snapshot = (messages: readonly Message[]): Message[] => structuredClone(messages as Message[]);

  const sub: AgentSubscriber = {
    onRunInitialized({ input }) { if (!mine(input)) return; turns++; stopped = false; store.patch({ problem: null, stopping: false }); port.publish(runStarted, {}); },
    onCustomEvent({ event: e, messages, input }) {
      if (!mine(input)) return;
      const v = (e.value || {}) as Record<string, unknown>;
      if (e.name === 'agentflow.ask') {
        const a = readAsk(e.value, messages.length);
        if (a && !store.get().asks.some((x) => x.askId === a.askId)) store.patch({ asks: [...store.get().asks, a] });
      } else if (e.name === 'agentflow.session') {
        session = str(v.id);
        store.patch({ session: { id: session, state: str(v.state) } });
      } else if (e.name === 'agentflow.context') {
        const c = readCheckout(e.value);
        if (c) store.patch({ checkout: c });
      } else if (e.name === 'agentflow.cursor' && typeof v.seq === 'number') {
        // Everything up to this item is whole: a lost stream goes back to here.
        retry = 0;
        checkpoint = { messages: snapshot(messages), cursor: v.seq, session };
        if (store.get().reconnecting) store.patch({ reconnecting: false });
      }
    },
    onRunFinishedEvent({ event: e, input }) {
      if (!mine(input)) return;
      const r = (e.result || {}) as Record<string, unknown>;
      store.patch({ turn: typeof r.turn === 'number' ? { turn: r.turn, stopReason: str(r.stopReason) } : null });
    },
    onRunErrorEvent({ event: e, input }) {
      if (!mine(input)) return;
      const code = str(e.code);
      const fix = str((e.metadata as Record<string, unknown> | undefined)?.fix);
      store.patch({ problem: { code, message: str(e.message), fix } });
    },
    onRunFailed({ error, input }) {
      if (!mine(input) || store.get().problem) return;
      const aborted = stopped || (error as { name?: string }).name === 'AbortError';
      if (aborted) { store.patch({ problem: { code: 'cancelled', message: 'You stopped this turn.', fix: '' } }); return; }
      // A stream that was lost (no HTTP answer) is picked up again; a refused request is shown.
      if (!/^HTTP \d+/.test(error instanceof Error ? error.message : '') && !gone) { follow(); return; }
      store.patch({ problem: { code: 'failed', message: failure(error), fix: '' } });
    },
    onRunFinalized({ input }) {
      ended?.();
      ended = null;
      if (!mine(input)) return;
      const s = store.get();
      if (s.reconnecting) return;
      port.publish(runEnded, { outcome: s.problem ? s.problem.code || 'error' : 'finished' });
      store.patch({ stopping: false, asks: s.asks.map((a) => (a.state === 'answered' ? a : { ...a, state: 'answered' as const })) });
    },
  };
  ctx.onStop(agent.subscribe(sub).unsubscribe);
  ctx.onStop(() => { gone = true; if (timer) clearTimeout(timer); window.clearInterval(refresher); });

  const run = () => {
    attaching = false;
    agent.url = runUrl;
    agent.runAgent().catch(() => { /* the subscriber reports it */ });
  };

  /** Attach to the chat: what the page lacks, then the turn that runs. Used on load and after a lost stream. */
  function attach() {
    if (gone || agent.isRunning) return;
    agent.setMessages(snapshot(checkpoint.messages));
    attaching = true;
    agent.url = attachUrl;
    agent.runAgent().catch(() => { /* the subscriber reports it */ });
  }

  /** The stream was lost: go back to the last cursor and attach again, with a growing wait. */
  function follow() {
    if (retry >= RETRY.length) {
      retry = 0;
      store.patch({ reconnecting: false, problem: { code: 'failed', message: 'The connection to the daemon was lost.', fix: 'Reload the page to try again.' } });
      return;
    }
    store.patch({ reconnecting: true });
    const wait = RETRY[retry++] as number;
    timer = setTimeout(attach, wait);
  }

  const post = async (path: string, body: unknown) => {
    try { await host.request(path, body); return true; } catch (err) {
      store.patch({ problem: { code: 'request', message: err instanceof Error ? err.message : String(err), fix: '' } });
      return false;
    }
  };

  /** The chat's thread and where it runs, read from the daemon. */
  async function info() {
    const res = await transport(new URL('api/assistant/chat', host.base).href, { method: 'GET', headers: {} });
    if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + await res.text());
    return await res.json() as { threadId?: string; running?: boolean } & Record<string, unknown>;
  }

  let opened = false;
  const refresher = window.setInterval(() => {
    if (gone || document.hidden) return;
    void info().then((i) => { const c = readCheckout(i); if (c) store.patch({ checkout: c }); }).catch(() => { /* the next one tries again */ });
  }, REFRESH);

  const api = ctx.commands({
    open: command<Record<string, never>, Promise<void>>({
      title: 'Open the assistant chat',
      desc: 'Reads where the chat runs and attaches to it: the history of the chat, and the turn that is running, if any.',
      fields: {},
      async run() {
        if (opened) return;
        opened = true;
        try {
          const i = await info();
          if (typeof i.threadId === 'string' && i.threadId) { agent.threadId = i.threadId; store.patch({ thread: i.threadId }); }
          const c = readCheckout(i);
          if (c) store.patch({ checkout: c });
        } catch (err) {
          store.patch({ problem: { code: 'failed', message: failure(err), fix: '' } });
          opened = false;
          return;
        }
        attach();
      },
    }),
    send: command<{ text: string }, boolean>({
      title: 'Send a message to the assistant',
      desc: 'Adds it to the chat and runs a turn. Sending it is the confirmation: the first message starts a session and later ones continue it.',
      fields: { text: t.string },
      run({ text }) {
        const said = text.trim();
        if (!said || agent.isRunning || store.get().reconnecting) return false;
        if (timer) clearTimeout(timer);
        agent.addMessage({ id: randomUUID(), role: 'user', content: said });
        run();
        return true;
      },
    }),
    answer: command<{ askId: string; option: string }, Promise<void>>({
      title: 'Answer a permission request from the assistant',
      desc: 'Only an option the request listed is sent back.',
      fields: { askId: t.string, option: t.string },
      async run({ askId, option }) {
        const a = store.get().asks.find((x) => x.askId === askId);
        if (!a || a.state !== 'open' || !a.options.some((o) => o.id === option)) return;
        const set = (patch: Partial<Ask>) => store.patch({ asks: store.get().asks.map((x) => (x.askId === askId ? { ...x, ...patch } : x)) });
        set({ state: 'sending', chosen: option });
        const ok = await post('api/assistant/answer', { threadId: agent.threadId, askId, option });
        set(ok ? { state: 'answered' } : { state: 'open', chosen: '' });
      },
    }),
    stop: command<Record<string, never>, Promise<void>>({
      title: 'Stop the assistant',
      desc: 'Cancels the running turn. The next message continues the chat in a new session.',
      fields: {},
      async run() {
        if (!agent.isRunning || store.get().stopping) return;
        stopped = true;
        store.patch({ stopping: true });
        // A subscriber added while the turn ran was not called at its end (seen in the browser tests), so the
        // part's own subscriber says when it is over.
        const turn = turns;
        const over = new Promise<void>((resolve) => { ended = resolve; });
        await post('api/assistant/cancel', { threadId: agent.threadId });
        // The daemon ends the stream with RUN_ERROR cancelled. If that does not come soon, stop reading it:
        // this turn only, never one the person started since.
        await Promise.race([over, new Promise((resolve) => setTimeout(resolve, 1500))]);
        if (agent.isRunning && turns === turn) agent.abortRun();
      },
    }),
    reset: command<Record<string, never>, Promise<void>>({
      title: 'Start a new chat with the assistant',
      desc: 'The daemon ends the chat\'s session and forgets it: the next message starts a chat that remembers nothing.',
      fields: {},
      async run() {
        if (agent.isRunning) { stopped = true; agent.abortRun(); }
        if (timer) clearTimeout(timer);
        const ok = await post('api/assistant/reset', { threadId: agent.threadId });
        if (!ok) return;
        checkpoint = { messages: [], cursor: 0, session: '' };
        session = '';
        retry = 0;
        agent.setMessages([]);
        agent.setState({});
        store.set(fresh(agent.threadId, store.get().checkout));
      },
    }),
  });

  return { store, agent, core, ...api };
}

export type AssistantApi = ReturnType<typeof setup>;

export const assistantPart = definePart<AssistantApi>({
  id: 'assistant',
  title: 'Assistant',
  version: '0.3.0',
  desc: 'Chat with a Claude Agent session the daemon hosts, over AG-UI. Sending a message starts it in the checkout the console serves, on any branch; every change and command still asks. The chat keeps its memory across messages, reloads and branch changes.',
  requires: ['daemon'],
  events: [runStarted, runEnded],
  setup,
});
