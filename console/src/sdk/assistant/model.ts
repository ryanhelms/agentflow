/**
 * What the assistant panel draws, read from the AG-UI agent and the part's store. Pure: the
 * agent's messages and state in, rows out. Every value that came from the agent is untrusted
 * text; nothing here turns it into markup.
 */
import type { Message } from '@ag-ui/client';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Record<string, unknown> | null => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null);

/** The start of a chat, as the daemon summarises it (`agentflow.confirm`). */
export interface Confirm {
  token: string;
  harness: string;
  worktree: string;
  branch: string;
  /** True when the session runs in the primary checkout, not a task worktree. */
  primary: boolean;
  prompt: string;
  /** open: waits for the person. sending: the answer is on its way. */
  state: 'open' | 'sending' | 'approved' | 'declined';
  /** How many messages the agent held when the card arrived: the card is drawn after them. */
  at: number;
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
  | { kind: 'confirm'; id: string; confirm: Confirm }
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
 * The rows of a conversation. Cards (the start confirmation and permission requests) are not
 * messages: each is placed after the messages the agent held when it arrived.
 */
export function rowsOf(messages: readonly Message[], running: boolean, confirm: Confirm | null, asks: readonly Ask[]): Row[] {
  const results = new Map<string, { content: string; error: string }>();
  for (const m of messages) if (m.role === 'tool') results.set(m.toolCallId, { content: contentText(m.content), error: text(m.error) });
  const cards: Array<{ at: number; row: Row }> = [];
  if (confirm) cards.push({ at: confirm.at, row: { kind: 'confirm', id: 'confirm-' + confirm.token, confirm } });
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

/** An `agentflow.confirm` value, or null when it is not one. */
export function readConfirm(value: unknown, at: number): Confirm | null {
  const v = record(value), s = record(v?.summary);
  const token = text(v?.confirmId);
  if (!token || !s) return null;
  return { token, harness: text(s.harness), worktree: text(s.worktree), branch: text(s.branch), primary: s.primary === true, prompt: text(s.prompt), state: 'open', at };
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
