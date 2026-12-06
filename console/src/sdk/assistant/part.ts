/**
 * SDK part "assistant": a chat in the side panel with a Claude Agent session that the daemon
 * hosts (docs/design/ui/assistant.md). The console speaks AG-UI to the daemon: an `HttpAgent`
 * posts each turn to `api/assistant/run` and reads the event stream it answers with. The answers
 * to the daemon's own questions (start the session, a permission) go to `api/assistant/confirm`,
 * `answer` and `cancel` through the daemon part's request client.
 *
 * The messages, the plan and the run state live in the agent, read through CopilotKit's headless
 * hooks (provider.tsx). The store below holds only what the stream says that is not a message:
 * the start card, permission cards and why the last run ended.
 *
 * GoF: Facade (the commands), Observer (the agent subscriber). EIP: Request-Reply, Message
 * Translator (AG-UI CUSTOM events to cards).
 */
// first: it sets zod up before AG-UI loads it
import './jitless';
import { HttpAgent, randomUUID, type AgentSubscriber, type HttpAgentFetchFn } from '@ag-ui/client';
import { command, createStore, definePart, event, t, type PartContext } from '../core';
import { readAsk, readConfirm, type Ask, type Confirm, type Problem } from './model';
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
  /** The chat's thread id, as the daemon knows it. */
  thread: string;
  confirm: Confirm | null;
  asks: Ask[];
  /** Why the last run ended early. Cleared when the next run starts. */
  problem: Problem | null;
  /** The person declined the start: the next message starts a new chat. */
  ended: boolean;
  /** The daemon's session for this chat (`agentflow.session`). */
  session: { id: string; state: string } | null;
  /** Stop was pressed and the run has not ended yet. */
  stopping: boolean;
}

const fresh = (thread: string): AssistantState => ({ thread, confirm: null, asks: [], problem: null, ended: false, session: null, stopping: false });
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export const runStarted = event('assistant.run.started', {}, {
  title: 'The assistant started a turn', visibility: 'private', delivery: 'transient', example: {},
});
export const runEnded = event('assistant.run.ended', { outcome: t.doc(t.string, 'finished, or the RUN_ERROR code: not_ready, declined, limit, cancelled, refused.') }, {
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

function setup(ctx: PartContext) {
  const { port } = ctx;
  const host = ctx.use<AssistantHost>('daemon');

  /** Each request carries what every console request carries: the marker of a console write and the session. */
  const transport: HttpAgentFetchFn = async (url, init) => {
    const once = (credential: string) => {
      const headers = new Headers(init.headers);
      headers.set('X-Agentflow-Request', 'console');
      if (credential) headers.set('Authorization', 'Bearer ' + credential);
      return host.send(url, { ...init, headers, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    };
    const credential = host.session();
    const res = await once(credential);
    if (res.status === 401 && await host.renew(credential)) return once(host.session());
    return res;
  };
  const agent = new HttpAgent({ url: new URL('api/assistant/run', host.base).href, agentId: 'assistant', fetch: transport });
  const core = createAssistantCore(agent);
  const store = createStore<AssistantState>(fresh(agent.threadId));

  // A run of a chat that was reset still reports while it ends: only this chat's runs change the store.
  const mine = (input: { threadId: string }) => input.threadId === store.get().thread;
  // Stop was pressed during this run: an abort that follows is the stop, not a failure.
  let stopped = false;
  const sub: AgentSubscriber = {
    onRunInitialized({ input }) { if (!mine(input)) return; stopped = false; store.patch({ problem: null, stopping: false }); port.publish(runStarted, {}); },
    onCustomEvent({ event: e, messages, input }) {
      if (!mine(input)) return;
      if (e.name === 'agentflow.confirm') {
        const c = readConfirm(e.value, messages.length);
        if (c) store.patch({ confirm: c });
      } else if (e.name === 'agentflow.ask') {
        const a = readAsk(e.value, messages.length);
        if (a && !store.get().asks.some((x) => x.askId === a.askId)) store.patch({ asks: [...store.get().asks, a] });
      } else if (e.name === 'agentflow.session') {
        const v = (e.value || {}) as Record<string, unknown>;
        store.patch({ session: { id: str(v.id), state: str(v.state) } });
      }
    },
    onRunErrorEvent({ event: e, input }) {
      if (!mine(input)) return;
      const code = str(e.code);
      const fix = str((e.metadata as Record<string, unknown> | undefined)?.fix);
      store.patch({ problem: { code, message: str(e.message), fix }, ...(code === 'declined' ? { ended: true } : {}) });
    },
    onRunFailed({ error, input }) {
      if (!mine(input) || store.get().problem) return;
      const aborted = stopped || (error as { name?: string }).name === 'AbortError';
      store.patch({ problem: aborted ? { code: 'cancelled', message: 'You stopped this turn.', fix: '' } : { code: 'failed', message: failure(error), fix: '' } });
    },
    onRunFinalized({ input }) {
      if (!mine(input)) return;
      const s = store.get();
      port.publish(runEnded, { outcome: s.problem ? s.problem.code || 'error' : 'finished' });
      store.patch({ stopping: false, asks: s.asks.map((a) => (a.state === 'answered' ? a : { ...a, state: 'answered' as const })) });
    },
  };
  ctx.onStop(agent.subscribe(sub).unsubscribe);

  const run = () => { agent.runAgent().catch(() => { /* the subscriber reports it */ }); };
  const post = async (path: string, body: unknown) => {
    try { await host.request(path, body); return true; } catch (err) {
      store.patch({ problem: { code: 'request', message: err instanceof Error ? err.message : String(err), fix: '' } });
      return false;
    }
  };

  const api = ctx.commands({
    send: command<{ text: string }, boolean>({
      title: 'Send a message to the assistant',
      desc: 'Adds it to the chat and runs a turn. The first turn of a chat asks first whether the session may start.',
      fields: { text: t.string },
      run({ text }) {
        const said = text.trim();
        if (!said || agent.isRunning) return false;
        if (store.get().ended) reset();
        agent.addMessage({ id: randomUUID(), role: 'user', content: said });
        run();
        return true;
      },
    }),
    confirm: command<{ approve: boolean }, Promise<void>>({
      title: 'Answer the start of the assistant session',
      desc: 'Approve starts the session in a task worktree or, from your main checkout, in that checkout with every change asked first; Decline ends the chat.',
      fields: { approve: t.boolean },
      async run({ approve }) {
        const c = store.get().confirm;
        if (!c || c.state !== 'open') return;
        store.patch({ confirm: { ...c, state: 'sending' } });
        const ok = await post('api/assistant/confirm', { threadId: agent.threadId, confirmId: c.token, approve });
        const now = store.get().confirm;
        if (!now || now.token !== c.token) return;
        store.patch({ confirm: { ...now, state: ok ? (approve ? 'approved' : 'declined') : 'open' }, ...(ok && !approve ? { ended: true } : {}) });
        // A daemon that ended the run to wait for the answer continues the turn in a new run.
        if (ok && approve && !agent.isRunning) run();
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
      desc: 'Cancels the running turn. The session stays for the next message.',
      fields: {},
      async run() {
        if (!agent.isRunning || store.get().stopping) return;
        stopped = true;
        store.patch({ stopping: true });
        const ended = new Promise<void>((resolve) => { const s = agent.subscribe({ onRunFinalized() { s.unsubscribe(); resolve(); } }); });
        await post('api/assistant/cancel', { threadId: agent.threadId });
        // The daemon ends the stream with RUN_ERROR cancelled. If that does not come soon, stop reading it.
        await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 1500))]);
        if (agent.isRunning) agent.abortRun();
      },
    }),
    reset: command<Record<string, never>, void>({
      title: 'Start a new chat with the assistant',
      desc: 'Forgets this chat here. A running turn is stopped first.',
      fields: {},
      run() { reset(); },
    }),
  });

  function reset() {
    if (agent.isRunning) { void host.request('api/assistant/cancel', { threadId: agent.threadId }).catch(() => {}); agent.abortRun(); }
    agent.threadId = randomUUID();
    agent.setMessages([]);
    agent.setState({});
    store.set(fresh(agent.threadId));
  }

  return { store, agent, core, ...api };
}

export type AssistantApi = ReturnType<typeof setup>;

export const assistantPart = definePart<AssistantApi>({
  id: 'assistant',
  title: 'Assistant',
  version: '0.2.0',
  desc: 'Chat with a Claude Agent session the daemon hosts, over AG-UI. It starts only when you approve, in the checkout the console serves, on any branch, and asks before every change.',
  requires: ['daemon'],
  events: [runStarted, runEnded],
  setup,
});
