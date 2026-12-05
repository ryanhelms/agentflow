// The ended sessions and the usage the AI sessions page shows:
// AIState.History and AIState.Usage in
// internal/webui/projection_ai_state.go, read defensively into typed
// values. A harness's name, a branch and the start of a prompt are
// untrusted. Pure logic without DOM (docs/design/ui/ai-history.md).
import { count, list, pick, record, shown, text, time } from "../../text/untrusted";
import { plainCode, sessionForm, stateView, type StateView } from "./model";
import { named } from "./delegate-model";

export const kinds = ["", "draft", "delegate", "compare"] as const;
export type Kind = typeof kinds[number] | "unknown";
export const kindNames: Record<Kind, string> = {"": "Session", draft: "Draft", delegate: "Delegated session", compare: "Compare run", unknown: "Session of an unknown kind"};
export const kindFilters: readonly (readonly [string, string])[] = [["", "All kinds"], ["run", "Sessions"], ["draft", "Drafts"], ["delegate", "Delegated sessions"], ["compare", "Compare runs"]];
export const draftNames: Record<string, string> = {commit: "Commit message", pr: "PR title and body", ticket: "Ticket", ac: "Acceptance-criteria check", reply: "Review replies", standup: "Standup summary", eod: "End-of-day notes", ci: "CI triage", review: "Second opinion"};
export const usageNames: Record<string, string> = {run: "Session", resume: "Resumed session", review: "Second opinion", delegate: "Delegated session", compare: "Compare run"};
const currencyForm = /^[A-Z]{3}$/;
// Bounds on what the page draws. Retention keeps 50 ended sessions and 20 drafts by default.
export const maxEntries = 500, pageSize = 12, maxRows = 200, maxCosts = 8, maxFind = 256;

export interface Entry {
  id: string; kind: Kind; feature: string; harness: string; name: string; branch: string; code: string;
  startedBy: "person" | "agent" | ""; created: number; ended: number; ran: number;
  prompt: string; changed: number; resumes: string; resumedBy: string; transcript: boolean;
  /** Only an ai run session can be resumed, whatever the record says. */
  resumable: boolean;
  title: string; view: StateView; line: string;
  /** What Find looks at, in lower case. */
  words: string;
}
export interface HistoryState { items: Entry[]; offers: boolean; left: number }
export interface Cost { currency: string; amount: number; sessions: number }
export interface UsageRow { feature: string; label: string; harness: string; name: string; sessions: number; failed: number; duration: number; costs: Cost[] }
export interface UsageState { offers: boolean; since: number; sessions: number; rows: UsageRow[]; left: number }

/** "2 h 05 min", "3 min 12 s", "45 s": how long something ran. */
export function span(ms: number): string {
  if (!(ms > 0)) return "0 s";
  const total = Math.round(ms / 1000);
  if (total < 1) return "under 1 s";
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
  if (hours) return hours + " h " + String(minutes).padStart(2, "0") + " min";
  return minutes ? minutes + " min " + String(seconds).padStart(2, "0") + " s" : seconds + " s";
}
/** A reported cost, as "1.24 USD". A small one keeps four places. */
export function money(amount: number, currency: string): string {
  const places = amount > 0 && amount < 0.01 ? 4 : 2;
  return amount.toLocaleString("en-US", {minimumFractionDigits: places, maximumFractionDigits: places}) + " " + currency;
}
// A cost or a time beyond these is not a figure the page can show in a line: the cost reads as none, the time stops at the cap.
const maxAmount = 1e9, maxDuration = 100000 * 3600000;
const amountOf = (value: unknown): number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= maxAmount ? value : -1;
const session = (value: unknown): string => sessionForm.test(text(value)) ? text(value) : "";
const code = (value: unknown): string => plainCode.test(text(value)) ? text(value) : "";

export function entry(value: unknown): Entry | null {
  const raw = record(value);
  const id = session(raw?.session);
  if (!raw || !id) return null;
  const kind: Kind = raw.kind === undefined ? "" : pick(raw.kind, kinds, "unknown");
  const feature = code(raw.feature);
  const harness = named(raw.harness, 64), ending = code(raw.code);
  const created = time(raw.created_at), ended = time(raw.ended_at);
  const prompt = text(raw.prompt).slice(0, 800), name = named(raw.harness_name, 64) || harness || "Harness", branch = shown(raw.branch, 256);
  const draft = draftNames[feature];
  const title = kind === "draft" ? (draft ? draft + " draft" : "Draft") : kindNames[kind];
  return {
    id, kind, feature, harness, name, branch, code: ending,
    startedBy: pick(raw.started_by, ["person", "agent"]), created, ended, ran: created && ended > created ? ended - created : 0,
    // The projection sends the first 200 bytes; the page bounds it again.
    prompt, changed: count(raw.changed_files),
    resumes: session(raw.resumes), resumedBy: session(raw.resumed_by), transcript: raw.transcript === true,
    resumable: raw.resumable === true && kind === "",
    title, view: stateView({state: "ended", code: ending, turns: 0, queued: 0}), line: shown(prompt, 140),
    words: [id, title, harness, name, branch, shown(prompt, 800), ending].join("\n").toLowerCase()
  };
}

/** The part of AIState the History view shows. offers says whether the daemon sends a history at all. */
export function state(value: unknown): HistoryState | null {
  const raw = record(value);
  if (!raw) return null;
  const items: Entry[] = [], seen = new Set<string>();
  for (const each of list(raw.history)) {
    const next = entry(each);
    if (next && !seen.has(next.id) && items.length < maxEntries) { seen.add(next.id); items.push(next); }
  }
  return {items, offers: Array.isArray(raw.history), left: Math.max(0, list(raw.history).length - maxEntries)};
}

function cost(value: unknown): Cost | null {
  const raw = record(value);
  const amount = amountOf(raw?.amount);
  if (!raw || amount < 0 || !currencyForm.test(text(raw.currency))) return null;
  return {currency: text(raw.currency), amount, sessions: count(raw.sessions)};
}
export function row(value: unknown): UsageRow | null {
  const raw = record(value);
  const feature = code(raw?.feature), harness = named(raw?.harness, 64);
  if (!raw || !feature || !harness) return null;
  const costs: Cost[] = [], seen = new Set<string>();
  for (const each of list(raw.cost)) {
    const next = cost(each);
    if (next && !seen.has(next.currency) && costs.length < maxCosts) { seen.add(next.currency); costs.push(next); }
  }
  const draft = draftNames[feature];
  return {
    feature, label: usageNames[feature] || (draft ? draft + " draft" : ""), harness, name: named(raw.harness_name, 64) || harness,
    sessions: count(raw.sessions), failed: count(raw.failed), duration: Math.min(count(raw.duration_ms), maxDuration), costs
  };
}
/** AIState.Usage. offers says whether the daemon sends it at all. */
export function usage(value: unknown): UsageState | null {
  const raw = record(value);
  if (!raw) return null;
  const from = record(raw.usage), rows: UsageRow[] = [], seen = new Set<string>();
  for (const each of list(from?.rows)) {
    const next = row(each);
    if (next && !seen.has(next.feature + "\n" + next.harness) && rows.length < maxRows) { seen.add(next.feature + "\n" + next.harness); rows.push(next); }
  }
  return {offers: Boolean(from), since: time(from?.since), sessions: count(from?.sessions), rows, left: Math.max(0, list(from?.rows).length - rows.length)};
}
/** The readers, as the tests name them. */
export const read = {state, entry, usage, row};

/** Why a kept session cannot be continued, from its record alone. */
export function unresumable(item: Pick<Entry, "kind">): string {
  if (item.kind === "draft") return "A draft cannot be resumed. Request a new draft instead.";
  if (item.kind === "delegate") return "A delegated session cannot be resumed.";
  if (item.kind === "compare") return "A compare run cannot be resumed.";
  if (item.kind === "unknown") return "This console does not know this kind of session, so it offers no command for it. Update Agentflow.";
  return "Agentflow kept no harness session ID for this session, so the harness cannot reload its conversation.";
}
