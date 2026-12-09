/**
 * What the assistant panel draws, read from the AG-UI agent and the part's store. Pure: the
 * agent's messages and state in, rows out. Every value that came from the agent is untrusted
 * text; nothing here turns it into markup.
 */
import type { Message } from '@ag-ui/client';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Record<string, unknown> | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null);

/** Where the assistant runs, as the daemon says (`agentflow.context`, `api/assistant/chat`). */
export interface Checkout {
  /** "" for a detached HEAD. */
  branch: string;
  detached: boolean;
  head: string;
  /** True for the repository's main checkout, not a task worktree. */
  primary: boolean;
  harness: string;
}

export interface AskOption { id: string; label: string; kind: string }

/** A permission request from the agent (`agentflow.ask`). */
export interface Ask {
  askId: string;
  title: string;
  options: AskOption[];
  state: 'open' | 'sending' | 'answered';
  /** The id of the option the person chose. */
  chosen: string;
  at: number;
}

/** Why the last run ended without finishing (`RUN_ERROR`). */
export interface Problem { code: string; message: string; fix: string }

export interface PlanItem { content: string; status: 'pending' | 'in_progress' | 'completed' | string }

export type ToolStatus = 'running' | 'done' | 'failed' | 'stopped';

/** One row of the conversation. */
export type Row =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'text'; id: string; text: string; streaming: boolean }
  | { kind: 'thinking'; id: string; text: string; streaming: boolean }
  | { kind: 'tool'; id: string; name: string; status: ToolStatus; args: string; result: string }
  | { kind: 'ask'; id: string; ask: Ask };

/** A message's content as plain text. Parts that are not text are left out. */
function contentText(value: unknown): string {
  if (typeof value === 'string') return value;
  return list(value).map((part) => { const p = record(part); return p && p.type === 'text' ? text(p.text) : ''; }).join('');
}

/** Tool arguments as the agent sent them, laid out when they are JSON. */
export function pretty(raw: string): string {
  if (!raw) return '';
  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
}

/**
 * The rows of a conversation. A permission request is not a message: it is placed after the messages the agent held when it arrived.
 */
export function rowsOf(messages: readonly Message[], running: boolean, asks: readonly Ask[]): Row[] {
  const results = new Map<string, { content: string; error: string }>();
  for (const m of messages) if (m.role === 'tool') results.set(m.toolCallId, { content: contentText(m.content), error: text(m.error) });
  const cards: Array<{ at: number; row: Row }> = [];
  for (const a of asks) cards.push({ at: a.at, row: { kind: 'ask', id: 'ask-' + a.askId, ask: a } });
  const rows: Row[] = [];
  const flush = (upTo: number) => { while (cards.length && (cards[0] as { at: number }).at <= upTo) rows.push((cards.shift() as { row: Row }).row); };
  const last = messages.length - 1;
  messages.forEach((m, i) => {
    flush(i);
    const tail = running && i === last;
    if (m.role === 'user') rows.push({ kind: 'user', id: m.id, text: contentText(m.content) });
    else if (m.role === 'reasoning') rows.push({ kind: 'thinking', id: m.id, text: text(m.content), streaming: tail });
    else if (m.role === 'assistant') {
      const said = text(m.content);
      if (said) rows.push({ kind: 'text', id: m.id, text: said, streaming: tail && !(m.toolCalls && m.toolCalls.length) });
      for (const call of m.toolCalls || []) {
        const r = results.get(call.id);
        const status: ToolStatus = r ? (r.error ? 'failed' : 'done') : running ? 'running' : 'stopped';
        rows.push({ kind: 'tool', id: call.id, name: text(call.function?.name) || 'tool', status, args: pretty(text(call.function?.arguments)), result: r ? (r.error ? r.error + (r.content ? '\n\n' + r.content : '') : r.content) : '' });
      }
    }
  });
  flush(Infinity);
  return rows;
}

/** The plan from a `STATE_SNAPSHOT`: `{plan: [{content, status}]}`. Anything else is no plan. */
export function planOf(state: unknown): PlanItem[] {
  return list(record(state)?.plan).flatMap((entry) => {
    const e = record(entry);
    const content = e ? text(e.content) : '';
    return content ? [{ content, status: text(e?.status) || 'pending' }] : [];
  });
}

/** An `agentflow.context` value or the chat's info, or null when it is not one. */
export function readCheckout(value: unknown): Checkout | null {
  const v = record(value);
  if (!v || typeof v.branch !== 'string') return null;
  return { branch: v.branch, detached: v.detached === true, head: text(v.head), primary: v.primary === true, harness: text(v.harness) };
}

/** The one line under the chat's title: where the assistant runs and what it asks before. */
export function contextLine(c: Checkout | null): string {
  if (!c) return 'Claude Agent. It asks before changing files or running commands.';
  const where = c.primary ? 'in your main checkout' : 'in a worktree';
  const branch = c.detached ? 'on a detached HEAD' + (c.head ? ' at ' + c.head : '') : 'branch ' + c.branch;
  return `Claude Agent ${where}, ${branch}. It asks before changing files or running commands.`;
}

/** An `agentflow.ask` value, or null when it is not one. Options without an id are dropped. */
export function readAsk(value: unknown, at: number): Ask | null {
  const v = record(value);
  const askId = text(v?.askId);
  if (!askId) return null;
  const options = list(v?.options).flatMap((o) => {
    const r = record(o), id = r ? text(r.id) : '';
    return id ? [{ id, label: text(r?.label) || id, kind: text(r?.kind) }] : [];
  });
  return { askId, title: text(v?.title), options, state: 'open', chosen: '', at };
}
