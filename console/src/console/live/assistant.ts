/**
 * The assistant on example data. The demo build has no daemon, so this answers
 * `api/assistant/run` with a scripted AG-UI event stream, and `confirm`, `answer` and `cancel`
 * move that script on, as the daemon would. Nothing leaves the browser.
 *
 * The script follows the last message:
 *   - "not ready" ends at once with RUN_ERROR not_ready and a fix;
 *   - the first turn of a chat asks first (`agentflow.confirm`); Decline ends it with `declined`;
 *   - "permission" or "write" asks for a permission (`agentflow.ask`) before its tool call ends;
 *   - "slow" writes until it is stopped, then ends with `cancelled`;
 *   - anything else thinks, plans, reads a file and answers.
 */

/** One request the example received, for the browser tests. */
export interface AssistantCall { url: string; headers: Record<string, string>; threadId: string; prompt: string }

type Frame = Record<string, unknown>;
const enc = new TextEncoder();

class Stopped extends Error {}

export function createAssistantDemo() {
  const calls: AssistantCall[] = [];
  const posts: Array<{ path: string; body: unknown }> = [];
  const started = new Set<string>();
  const confirms = new Map<string, (approve: boolean) => void>();
  const asks = new Map<string, (option: string) => void>();
  const cancels = new Map<string, () => void>();
  let seq = 0;

  function stream(input: { threadId: string; runId: string; prompt: string }, signal: AbortSignal | null | undefined): ReadableStream<Uint8Array> {
    let cancelled = false;
    let wake: (() => void) | null = null;
    cancels.set(input.threadId, () => { cancelled = true; wake?.(); });
    return new ReadableStream<Uint8Array>({
      start(controller) {
        let open = true;
        const emit = (frame: Frame) => { if (open) controller.enqueue(enc.encode('data: ' + JSON.stringify(frame) + '\n\n')); };
        const close = () => { if (open) { open = false; controller.close(); } cancels.delete(input.threadId); };
        const fail = () => { if (open) { open = false; controller.error(new DOMException('The run was aborted.', 'AbortError')); } cancels.delete(input.threadId); };
        signal?.addEventListener('abort', () => { cancelled = true; wake?.(); fail(); });
        /** Wait, or stop when the run is cancelled. */
        const pause = (ms: number) => new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => { wake = null; resolve(); }, ms);
          wake = () => { clearTimeout(timer); wake = null; reject(new Stopped()); };
          if (cancelled) wake();
        });
        /** Wait for the person, or stop when the run is cancelled. */
        const until = <T,>(table: Map<string, (v: T) => void>, key: string) => new Promise<T>((resolve, reject) => {
          table.set(key, (v) => { table.delete(key); wake = null; resolve(v); });
          wake = () => { table.delete(key); wake = null; reject(new Stopped()); };
          if (cancelled) wake();
        });
        const say = async (id: string, words: string, every = 45) => {
          emit({ type: 'TEXT_MESSAGE_START', messageId: id, role: 'assistant' });
          for (const piece of words.match(/\S+\s*|\n/g) || []) { await pause(every); emit({ type: 'TEXT_MESSAGE_CONTENT', messageId: id, delta: piece }); }
          emit({ type: 'TEXT_MESSAGE_END', messageId: id });
        };
        const think = async (id: string, words: string) => {
          emit({ type: 'REASONING_MESSAGE_START', messageId: id, role: 'reasoning' });
          for (const piece of words.match(/\S+\s*/g) || []) { await pause(20); emit({ type: 'REASONING_MESSAGE_CONTENT', messageId: id, delta: piece }); }
          emit({ type: 'REASONING_MESSAGE_END', messageId: id });
        };
        const tool = (id: string, name: string, args: unknown, parent: string) => {
          emit({ type: 'TOOL_CALL_START', toolCallId: id, toolCallName: name, parentMessageId: parent });
          emit({ type: 'TOOL_CALL_ARGS', toolCallId: id, delta: JSON.stringify(args) });
          emit({ type: 'TOOL_CALL_END', toolCallId: id });
        };
        const result = (id: string, content: string) => emit({ type: 'TOOL_CALL_RESULT', messageId: id + '-r', toolCallId: id, content, role: 'tool' });
        const plan = (done: number) => emit({ type: 'STATE_SNAPSHOT', snapshot: { plan: [
          { content: 'Read README.md', status: done > 0 ? 'completed' : 'in_progress' },
          { content: 'Summarise what agentflow does', status: done > 1 ? 'completed' : done === 1 ? 'in_progress' : 'pending' },
        ] } });

        const n = ++seq, p = input.prompt.toLowerCase();
        const script = async () => {
          emit({ type: 'RUN_STARTED', threadId: input.threadId, runId: input.runId });
          if (p.includes('not ready')) {
            emit({ type: 'RUN_ERROR', code: 'not_ready', message: 'Claude Agent is not installed on this machine.', metadata: { fix: 'agentflow harness install claude-acp' } });
            return close();
          }
          if (!started.has(input.threadId)) {
            emit({ type: 'CUSTOM', name: 'agentflow.confirm', value: { confirmId: 'cf_example_' + n, summary: {
              harness: 'Claude Agent (claude-acp)', worktree: '.agentflow/worktrees/assistant-' + n, branch: 'agentflow/assistant-' + n, prompt: input.prompt,
            } } });
            const approve = await until(confirms, input.threadId);
            if (!approve) {
              emit({ type: 'RUN_ERROR', code: 'declined', message: 'You declined. The assistant did not start.' });
              return close();
            }
            started.add(input.threadId);
            emit({ type: 'CUSTOM', name: 'agentflow.session', value: { id: 'acp_example_' + n, state: 'running' } });
          }
          if (p.includes('slow')) {
            await say('m' + n, 'This answer is long on purpose. '.repeat(60), 120);
            emit({ type: 'RUN_FINISHED', threadId: input.threadId, runId: input.runId });
            return close();
          }
          if (p.includes('permission') || p.includes('write')) {
            await say('m' + n, 'I will add a line to NOTES.md.');
            tool('t' + n, 'Write', { path: 'NOTES.md', content: 'Checked by the assistant.\n' }, 'm' + n);
            const askId = 'ask_' + n;
            emit({ type: 'CUSTOM', name: 'agentflow.ask', value: { askId, title: 'Write NOTES.md', options: [
              { id: 'allow_once', label: 'Allow once', kind: 'allow_once' }, { id: 'reject_once', label: 'Reject', kind: 'reject_once' },
            ] } });
            const option = await until(asks, askId);
            result('t' + n, option === 'allow_once' ? 'Wrote 1 line to NOTES.md.' : 'You rejected the write.');
            await say('m' + n + 'b', option === 'allow_once' ? 'Done. NOTES.md has the new line.' : 'I left NOTES.md as it was.');
            emit({ type: 'RUN_FINISHED', threadId: input.threadId, runId: input.runId });
            return close();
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
          emit({ type: 'RUN_FINISHED', threadId: input.threadId, runId: input.runId });
          close();
        };
        script().catch((err) => {
          if (!(err instanceof Stopped)) { fail(); return; }
          if (signal?.aborted) return;
          emit({ type: 'RUN_ERROR', code: 'cancelled', message: 'You stopped this turn. The session is still there for your next message.' });
          close();
        });
      },
    });
  }

  return {
    calls,
    posts,
    /** `fetch` for `api/assistant/run`: a scripted event stream. */
    send(url: string, init: RequestInit): Promise<Response> {
      if (!/\/api\/assistant\/run$/.test(new URL(url).pathname)) return Promise.resolve(new Response('{"error":"not found"}', { status: 404 }));
      const body = JSON.parse(String(init.body || '{}')) as { threadId?: string; runId?: string; messages?: Array<{ role?: string; content?: unknown }> };
      const users = (body.messages || []).filter((m) => m.role === 'user');
      const last = users[users.length - 1];
      const prompt = typeof last?.content === 'string' ? last.content : '';
      const headers: Record<string, string> = {};
      new Headers(init.headers).forEach((v, k) => { headers[k] = v; });
      const input = { threadId: body.threadId || '', runId: body.runId || '', prompt };
      calls.push({ url, headers, threadId: input.threadId, prompt });
      return Promise.resolve(new Response(stream(input, init.signal), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
    },
    /** The answer to `api/assistant/confirm`, `answer` and `cancel`, or undefined for any other request. */
    request(path: string, body: unknown): Record<string, never> | undefined {
      if (!path.startsWith('api/assistant/')) return undefined;
      posts.push({ path, body });
      const b = (body || {}) as { threadId?: string; approve?: boolean; askId?: string; option?: string };
      if (path === 'api/assistant/confirm') { confirms.get(b.threadId || '')?.(b.approve === true); return {}; }
      if (path === 'api/assistant/answer') { asks.get(b.askId || '')?.(b.option || ''); return {}; }
      if (path === 'api/assistant/cancel') { cancels.get(b.threadId || '')?.(); return {}; }
      return undefined;
    },
  };
}
