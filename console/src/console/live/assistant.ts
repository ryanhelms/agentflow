/**
 * The assistant on example data. The demo build has no daemon, so this answers
 * `api/assistant/run`, `attach` and `chat` as the daemon does, with a scripted AG-UI event stream,
 * and `answer`, `cancel` and `reset` move that script on. Nothing leaves the browser.
 *
 * There is no start confirmation: the first message starts the chat's one session. The chat keeps
 * a log of items (a message, a tool call, a plan), each followed by an `agentflow.cursor` event,
 * so a stream that is lost, or a page that is reloaded, attaches again and gets what it missed.
 *
 * The script follows the last message:
 *   - "not ready" ends at once with RUN_ERROR not_ready and a fix;
 *   - "permission" or "write" asks for a permission (`agentflow.ask`) before its tool call ends;
 *   - "slow" writes until it is stopped, then ends with `cancelled`;
 *   - "markdown" answers with every kind of markdown the panel draws;
 *   - "unsafe" answers with markup, a script and links that must stay text;
 *   - "burst" sends its text in two large pieces, the second just before the end, as a model's bursts do;
 *   - "tall" writes many short paragraphs, enough to scroll the log;
 *   - anything else thinks, plans, reads a file and answers.
 */

/** One request the example received, for the browser tests. */
export interface AssistantCall { url: string; headers: Record<string, string>; threadId: string; prompt: string; mode: 'run' | 'attach'; since: number }

type Frame = Record<string, unknown>;
interface Item { seq: number; frames: Frame[] }
const enc = new TextEncoder();
const THREAD = 'chat_example0000000000000000';

class Stopped extends Error {}

/** An answer with every kind of markdown the panel draws. */
export const MARKDOWN = `## Release flow

agentflow releases from **one branch**. Each push to \`main\` *may* publish a version, and ~~nothing~~ little is manual.

1. Read the commit types
2. Derive the next version
   - \`feat\` is a minor
   - \`fix\` is a patch
3. Tag and publish

- [x] Changelog written
- [ ] Release announced

> The pull request title is the commit on main.

\`\`\`bash
make check
agentflow release version --unit cli
\`\`\`

| Type | Bump | Released |
| :--- | :---: | ---: |
| feat | minor | yes |
| docs | none | no |

---

See [the contributing guide](https://example.com/contributing) or https://example.com/releases.`;

/** What must never become markup or a link: it is all text in the panel. */
export const UNSAFE = `Markup stays text: <script>window.__pwned = 1</script> and <img src=x onerror="window.__pwned = 1"> and <b>bold</b>.

[a script link](javascript:window.__pwned=1) and [a data link](data:text/html,<script>window.__pwned=1</script>) and [a relative one](/api/assistant/reset) and <a href="javascript:window.__pwned=1">an anchor</a>.

[disguised](JaVaScRiPt:window.__pwned=1) and [credentials](https://example.com@evil.example/) and ![a picture](javascript:window.__pwned=1).

A real one: [the docs](https://example.com/docs "title").`;

const SENTENCE = 'The pacing buffer shows a burst of text at a steady pace, not all at once. ';
/** Two bursts: the first while the turn runs, the second right before it ends. */
export const BURST: readonly [string, string] = [SENTENCE.repeat(12), SENTENCE.repeat(8) + 'The end of the burst.'];

export function createAssistantDemo() {
  const calls: AssistantCall[] = [];
  const posts: Array<{ path: string; body: unknown }> = [];
  const asks = new Map<string, (option: string) => void>();
  let cancelRun: (() => void) | null = null;
  let loseStream: (() => void) | null = null;
  let log: Item[] = [];
  let seq = 0;
  let run = 0;
  let session = '';
  let running = false;
  const checkout = () => ({ branch: 'develop', detached: false, head: 'a1b2c3d', primary: true, harness: 'demo' });

  function stream(input: { threadId: string; runId: string; prompt: string }, signal: AbortSignal | null | undefined): ReadableStream<Uint8Array> {
    let cancelled = false;
    let wake: (() => void) | null = null;
    cancelRun = () => { cancelled = true; wake?.(); };
    running = true;
    return new ReadableStream<Uint8Array>({
      start(controller) {
        let open = true;
        const send = (frame: Frame) => { if (open) controller.enqueue(enc.encode('data: ' + JSON.stringify(frame) + '\n\n')); };
        loseStream = () => { if (open) { open = false; controller.error(new TypeError('network error')); } };
        const close = () => { running = false; cancelRun = null; loseStream = null; if (open) { open = false; controller.close(); } };
        const fail = () => { running = false; cancelRun = null; if (open) { open = false; controller.error(new DOMException('The run was aborted.', 'AbortError')); } };
        signal?.addEventListener('abort', () => { cancelled = true; wake?.(); fail(); });
        const pause = (ms: number) => new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => { wake = null; resolve(); }, ms);
          wake = () => { clearTimeout(timer); wake = null; reject(new Stopped()); };
          if (cancelled) wake();
        });
        const until = <T,>(table: Map<string, (v: T) => void>, key: string) => new Promise<T>((resolve, reject) => {
          table.set(key, (v) => { table.delete(key); wake = null; resolve(v); });
          wake = () => { table.delete(key); wake = null; reject(new Stopped()); };
          if (cancelled) wake();
        });
        /** An item is kept whole in the log, and sent with its cursor after it. */
        const record = (frames: Frame[]) => { const item = { seq: ++seq, frames }; log.push(item); return item; };
        const cursor = (item: Item) => send({ type: 'CUSTOM', name: 'agentflow.cursor', value: { seq: item.seq } });
        const whole = (frames: Frame[]) => { const item = record(frames); frames.forEach(send); cursor(item); };
        const say = async (id: string, words: string, every = 45) => {
          const frames: Frame[] = [{ type: 'TEXT_MESSAGE_START', messageId: id, role: 'assistant' }];
          send(frames[0] as Frame);
          for (const piece of words.match(/\S+\s*|\n/g) || []) {
            await pause(every);
            const f = { type: 'TEXT_MESSAGE_CONTENT', messageId: id, delta: piece };
            frames.push(f); send(f);
          }
          const end = { type: 'TEXT_MESSAGE_END', messageId: id };
          frames.push(end); send(end);
          cursor(record(frames));
        };
        /** Text in large pieces, each followed by a wait: the bursts a model's stream arrives in. */
        const pieces = async (id: string, parts: ReadonlyArray<readonly [string, number]>) => {
          const frames: Frame[] = [{ type: 'TEXT_MESSAGE_START', messageId: id, role: 'assistant' }];
          send(frames[0] as Frame);
          for (const [delta, wait] of parts) {
            const f = { type: 'TEXT_MESSAGE_CONTENT', messageId: id, delta };
            frames.push(f); send(f);
            if (wait) await pause(wait);
          }
          const end = { type: 'TEXT_MESSAGE_END', messageId: id };
          frames.push(end); send(end);
          cursor(record(frames));
        };
        const think = async (id: string, words: string) => {
          const frames: Frame[] = [{ type: 'REASONING_MESSAGE_START', messageId: id, role: 'reasoning' }];
          for (const piece of words.match(/\S+\s*/g) || []) { await pause(20); frames.push({ type: 'REASONING_MESSAGE_CONTENT', messageId: id, delta: piece }); }
          frames.push({ type: 'REASONING_MESSAGE_END', messageId: id });
          frames.forEach(send); cursor(record(frames));
        };
        const tool = (id: string, name: string, args: unknown, parent: string) => whole([
          { type: 'TOOL_CALL_START', toolCallId: id, toolCallName: name, parentMessageId: parent },
          { type: 'TOOL_CALL_ARGS', toolCallId: id, delta: JSON.stringify(args) },
          { type: 'TOOL_CALL_END', toolCallId: id },
        ]);
        const result = (id: string, content: string) => whole([{ type: 'TOOL_CALL_RESULT', messageId: id + '-r', toolCallId: id, content, role: 'tool' }]);
        const plan = (done: number) => whole([{ type: 'STATE_SNAPSHOT', snapshot: { plan: [
          { content: 'Read README.md', status: done > 0 ? 'completed' : 'in_progress' },
          { content: 'Summarise what agentflow does', status: done > 1 ? 'completed' : done === 1 ? 'in_progress' : 'pending' },
        ] } }]);
        const finish = (turn: number) => {
          send({ type: 'RUN_FINISHED', threadId: input.threadId, runId: input.runId, result: { turn, stopReason: 'end_turn' } });
          close();
        };

        const n = ++run, p = input.prompt.toLowerCase();
        const script = async () => {
          send({ type: 'RUN_STARTED', threadId: input.threadId, runId: input.runId });
          send({ type: 'CUSTOM', name: 'agentflow.context', value: checkout() });
          if (p.includes('not ready')) {
            send({ type: 'RUN_ERROR', code: 'not_ready', message: 'Claude Agent is not installed on this machine.', metadata: { fix: 'agentflow harness install claude-acp' } });
            return close();
          }
          // The prompt is an item of the transcript; the page that sent it already shows it.
          record([
            { type: 'TEXT_MESSAGE_START', messageId: 'u' + n, role: 'user' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'u' + n, delta: input.prompt },
            { type: 'TEXT_MESSAGE_END', messageId: 'u' + n },
          ]);
          if (!session) session = 'acp_example_' + n;
          send({ type: 'CUSTOM', name: 'agentflow.session', value: { id: session, state: 'running' } });
          if (p.includes('slow')) {
            await say('m' + n, 'This answer is long on purpose. '.repeat(60), 120);
            return finish(n);
          }
          if (p.includes('markdown')) { await say('m' + n, MARKDOWN, 12); return finish(n); }
          if (p.includes('unsafe')) { await pieces('m' + n, [[UNSAFE, 0]]); return finish(n); }
          if (p.includes('burst')) { await pieces('m' + n, [[BURST[0], 1500], [BURST[1], 0]]); return finish(n); }
          if (p.includes('tall')) {
            await pieces('m' + n, Array.from({ length: 60 }, (_, k) => [`Paragraph ${k + 1} of a tall answer.\n\n`, 80] as const));
            return finish(n);
          }
          if (p.includes('permission') || p.includes('write')) {
            await say('m' + n, 'I will add a line to NOTES.md.');
            tool('t' + n, 'Write', { path: 'NOTES.md', content: 'Checked by the assistant.\n' }, 'm' + n);
            const askId = 'ask_' + n;
            send({ type: 'CUSTOM', name: 'agentflow.ask', value: { askId, title: 'Write NOTES.md', options: [
              { id: 'allow_once', label: 'Allow once', kind: 'allow_once' }, { id: 'reject_once', label: 'Reject', kind: 'reject_once' },
            ] } });
            const option = await until(asks, askId);
            result('t' + n, option === 'allow_once' ? 'Wrote 1 line to NOTES.md.' : 'You rejected the write.');
            await say('m' + n + 'b', option === 'allow_once' ? 'Done. NOTES.md has the new line.' : 'I left NOTES.md as it was.');
            return finish(n);
          }
          await think('r' + n, 'The question is about this repository. README.md is the place to start.');
          plan(0);
          await pause(60);
          tool('t' + n, 'Read', { path: 'README.md', limit: 40 }, 'a' + n);
          await pause(120);
          result('t' + n, '# agentflow\n\nOne CLI and MCP server for the delivery loop.');
          plan(1);
          await say('m' + n, 'agentflow runs the delivery loop for a repository.\nIt checks commits, opens pull requests and releases versions.\n\nAsk me about any part of it.');
          plan(2);
          finish(n);
        };
        script().catch((err) => {
          if (!(err instanceof Stopped)) { fail(); return; }
          if (signal?.aborted) return;
          // A stop ends the session: the next message continues the chat in a new one.
          session = '';
          send({ type: 'RUN_ERROR', code: 'cancelled', message: 'You stopped this turn. Your next message continues the chat in a new session.' });
          close();
        });
      },
    });
  }

  /** The items after since, whole, then the end: it follows a turn that runs, as the daemon does. */
  function attach(input: { threadId: string; runId: string; since: number }): ReadableStream<Uint8Array> {
    let timer: ReturnType<typeof setInterval> | undefined;
    return new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (frame: Frame) => controller.enqueue(enc.encode('data: ' + JSON.stringify(frame) + '\n\n'));
        send({ type: 'RUN_STARTED', threadId: input.threadId, runId: input.runId });
        send({ type: 'CUSTOM', name: 'agentflow.context', value: checkout() });
        if (session) send({ type: 'CUSTOM', name: 'agentflow.session', value: { id: session, state: running ? 'running' : 'idle' } });
        let at = input.since;
        const drain = () => {
          for (const item of log) {
            if (item.seq <= at) continue;
            item.frames.forEach(send);
            send({ type: 'CUSTOM', name: 'agentflow.cursor', value: { seq: item.seq } });
            at = item.seq;
          }
          if (running) return;
          clearInterval(timer);
          send({ type: 'RUN_FINISHED', threadId: input.threadId, runId: input.runId, result: { turn: run, stopReason: 'end_turn' } });
          controller.close();
        };
        drain();
        if (running) timer = setInterval(drain, 40);
      },
      cancel() { clearInterval(timer); },
    });
  }

  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));

  return {
    calls,
    posts,
    /** `fetch` for `api/assistant/run`, `attach` and `chat`. */
    send(url: string, init: RequestInit): Promise<Response> {
      const path = new URL(url).pathname;
      if (/\/api\/assistant\/chat$/.test(path)) return json({ threadId: THREAD, session, running, continues: log.length > 0, ...checkout() });
      const isAttach = /\/api\/assistant\/attach$/.test(path);
      if (!isAttach && !/\/api\/assistant\/run$/.test(path)) return Promise.resolve(new Response('{"error":"not found"}', { status: 404 }));
      const body = JSON.parse(String(init.body || '{}')) as { threadId?: string; runId?: string; since?: number; messages?: Array<{ role?: string; content?: unknown }> };
      const users = (body.messages || []).filter((m) => m.role === 'user');
      const last = users[users.length - 1];
      const prompt = typeof last?.content === 'string' ? last.content : '';
      const headers: Record<string, string> = {};
      new Headers(init.headers).forEach((v, k) => { headers[k] = v; });
      const input = { threadId: body.threadId || '', runId: body.runId || '', prompt };
      calls.push({ url, headers, threadId: input.threadId, prompt, mode: isAttach ? 'attach' : 'run', since: body.since || 0 });
      const out = isAttach ? attach({ ...input, since: body.since || 0 }) : stream(input, init.signal);
      return Promise.resolve(new Response(out, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
    },
    /** The stream of the run that is running is lost, as a network drop would: the script goes on. */
    drop() { loseStream?.(); },
    /** The answer to `api/assistant/answer`, `cancel` and `reset`, or undefined for any other request. */
    request(path: string, body: unknown): Record<string, never> | undefined {
      if (!path.startsWith('api/assistant/')) return undefined;
      posts.push({ path, body });
      const b = (body || {}) as { askId?: string; option?: string };
      if (path === 'api/assistant/answer') { asks.get(b.askId || '')?.(b.option || ''); return {}; }
      if (path === 'api/assistant/cancel') { cancelRun?.(); return {}; }
      if (path === 'api/assistant/reset') { cancelRun?.(); log = []; session = ''; return {}; }
      return undefined;
    },
  };
}
