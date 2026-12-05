/**
 * The agentflow event envelope (EIP: Event Message in an Envelope Wrapper).
 *
 * Field for field the JSON form of `bus.Event` in the Go daemon, as fixed by the decision record
 * "Event bus, message store and event stream". An event therefore reads the same in the message
 * store, on the SSE stream, in a plugin process and in the browser.
 */
export interface AfEvent<P = Record<string, unknown>> {
  /** UUIDv7-shaped: 48 bits of Unix milliseconds, then random bits. */
  id: string;
  /** `<family>.<subject>.<verb>`, lowercase, dot-separated. Must be announced in the catalog. */
  type: string;
  /** `<component>[:<detail>]`, for example `sdk.diagram`, `plugin:ci-cost`, `daemon`, `mcp:claude-code`. */
  source: string;
  repo?: string;
  worktree?: string;
  /** Groups the events of one operation or causal chain. */
  correlation_id?: string;
  /** ID of the event that directly caused this one. */
  causation_id?: string;
  /** Position in the message store, from 1. Only the store assigns it. Absent: not stored. */
  seq?: number;
  /** RFC 3339, UTC. */
  time: string;
  schema_version: 1;
  payload: P;
}

/** What a publisher supplies. The bus fills the rest (`Event.Normalize` in Go). */
export type EventDraft<P = Record<string, unknown>> = Pick<AfEvent<P>, 'type'> &
  Partial<Pick<AfEvent<P>, 'payload' | 'repo' | 'worktree' | 'correlation_id' | 'causation_id' | 'time'>>;

const HEX = '0123456789abcdef';

function randomHex(n: number): string {
  let out = '';
  const bytes = new Uint8Array(n);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < n; i++) bytes[i] = Math.floor(Math.random() * 256); }
  for (const b of bytes) out += HEX.charAt(b >> 4) + HEX.charAt(b & 15);
  return out;
}

/** A UUIDv7-shaped identifier: sortable by time, unique enough for one browser session. */
export function newId(now = Date.now()): string {
  const ms = now.toString(16).padStart(12, '0');
  const r = randomHex(10);
  return `${ms.slice(0, 8)}-${ms.slice(8, 12)}-7${r.slice(0, 3)}-${HEX[8 + (parseInt(r.charAt(3), 16) & 3)]}${r.slice(4, 7)}-${r.slice(7, 19)}`;
}

/** Operation IDs correlate a command with the events it causes (`op_` and 32 hex characters). */
export function newOperationId(): string {
  return 'op_' + randomHex(16);
}

/** Hours, minutes and seconds of an event time, for a dense log line. */
export function clockOf(time: string): string {
  const d = new Date(time);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}
