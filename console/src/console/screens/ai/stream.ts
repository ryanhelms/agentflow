/**
 * What a session did, as the blocks its stream shows: the agent's text in pieces becomes one
 * text, a tool call is one block however often it changed, and a prompt and the usage are
 * left out. Pure logic without DOM.
 */
import type { Requester, Session, Terminal, ToolCall } from './model';

export interface StreamBlock {
  /** Stays the same while the block is the same thing, so its place on the page is kept. */
  key: string;
  kind: string;
  text: string;
  call?: ToolCall | null;
  terminal?: Terminal | null;
}

export function streamBlocks(session: Pick<Session, 'items' | 'tools' | 'terminals'>): StreamBlock[] {
  const calls = new Map(session.tools.map((call) => [call.id, call]));
  const terminals = new Map(session.terminals.map((terminal) => [terminal.id, terminal]));
  const out: StreamBlock[] = [], drawn = new Set<string>();
  for (const entry of session.items) {
    // The prompt has its own place; usage is not shown.
    if (entry.kind === 'usage' || entry.kind === 'prompt') continue;
    const last = out[out.length - 1];
    if (entry.kind === 'message' || entry.kind === 'thought') {
      // The agent sends text in pieces; pieces in a row are one text.
      if (last && last.kind === entry.kind) last.text += entry.text;
      else out.push({ key: entry.kind[0] + String(entry.seq), kind: entry.kind, text: entry.text });
      continue;
    }
    if (entry.kind === 'tool' && entry.toolCall) {
      if (drawn.has(entry.toolCall)) continue;
      drawn.add(entry.toolCall);
      const call = calls.get(entry.toolCall) ?? null;
      out.push({ key: 't' + entry.toolCall, kind: 'tool', call, terminal: call?.terminal ? terminals.get(call.terminal) ?? null : null, text: entry.text });
      continue;
    }
    if (entry.kind === 'plan' && last?.kind === 'plan') continue;
    out.push({ key: 'i' + entry.seq, kind: entry.kind, text: entry.text });
  }
  return out;
}

/**
 * Who wrote a prompt, which is not always who asked for the turn: a prompt for draft work is
 * built by Agentflow from a diff or review comments, whoever asked ("draft"; a request from the
 * console is always one). "asked" is a person's follow-up turn that the page cannot yet tell
 * from draft work. "task" is a delegated task.
 */
export type PromptAuthor = 'person' | 'agent' | 'draft' | 'asked' | 'task' | 'unknown';
export const promptAuthor = (by: Requester, routed: boolean, later: boolean): PromptAuthor =>
  routed || by === 'console' ? 'draft' : by === 'person' && later ? 'asked' : by === 'person' || by === 'agent' ? by : 'unknown';
export const promptBy: Record<PromptAuthor, string> = {
  person: 'You wrote this prompt.', agent: 'An agent wrote this prompt. Agentflow did not check it.',
  draft: 'Agentflow built this prompt for a draft. It carries data that others wrote, such as a diff or review comments.',
  asked: 'You asked for this turn. If it is draft work, Agentflow built this prompt from data that others wrote.',
  task: 'You gave this task. Agentflow added the words in square brackets at its start.',
  unknown: 'The prompt as it was sent. The transcript does not say who wrote it.',
};
