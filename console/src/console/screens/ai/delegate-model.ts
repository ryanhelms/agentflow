// The delegations the AI sessions page shows: AIState.Delegations in
// internal/webui/projection_ai_state.go, read defensively into typed
// values, and the lines the page offers to copy. Pure logic without DOM
// (docs/design/ui/ai-delegate.md).
import { count, list, parts, pick, record, shown, text, time, whole } from "../../text/untrusted";
import { plainCode, sessionState, sessionStates as allSessionStates, stateView as sessionView, type Session, type Tone } from "./model";
import { onWindows } from "./draft-model";

export type DelegationState = typeof delegationStates[number] | "unknown";
export interface DelegationView { label: string; tone: Tone; live: boolean; detail: string }
export interface Delegation {
  id: string; target: string; worktree: string; branch: string; start: string;
  /** The worktree as it is, for the line that goes there; "" when the page cannot show it as it is. */
  path: string;
  harness: string; name: string; state: DelegationState; code: string; startedBy: "person" | "agent" | ""; created: number; session: Session | null;
  view: DelegationView;
  /** Requests that wait: the projection's count, and never fewer than the page shows. */
  waiting: number;
  /** The session Cancel would stop, or "". */
  cancel: string;
}
export interface DelegationsState { items: Delegation[]; offers: boolean; full: boolean }

export const delegationForm = /^aid_[0-9a-f]{16}$/;
export const cancelForm = /^(?:ais_[0-9a-f]{32}|aic_[0-9a-f]{16})$/;
const sessionStates = ["starting", "initializing", "creating", "running", "waiting", "cancelling", "ended"] as const;
export const delegationStates = ["creating", "failed", "started", "discarded", ...sessionStates] as const;
export const cancellableStates: readonly string[] = ["starting", "initializing", "creating", "running", "waiting"];
// Bounds on what the page draws; the projection has its own.
export const maxDelegations = 20, maxPath = 1024;

// One word of a command line for bash, zsh and fish, always quoted: text
// in single quotes, where all three shells read every character as itself,
// and each run of single quotes and backslashes in double quotes, with the
// backslash doubled. A quote or a backslash is never left inside single
// quotes: fish reads \' and \\ there as escapes. It is the quoting of the
// draft view (shellWord in ai-draft.js) without its unquoted form.
export function quoteWord(word: string): string {
  if (word === "") return "''";
  return word.split(/([\\']+)/).filter(Boolean).map(piece => /^[\\']/.test(piece) ? '"' + piece.replaceAll("\\", "\\\\") + '"' : "'" + piece + "'").join("");
}
// Characters no shell reads as anything but themselves, anywhere in a word.
const bareWord = /^[A-Za-z0-9_.\/-]+$/;
// The line that goes to a folder, or "" when no line is sure to go there
// and nowhere else. The path is one the projection shortened to "~/..."
// or an absolute one. sound says whether the page can show the path as it
// is: no hidden character, and none Agentflow wrote out as <U+XXXX>, which
// would not be the folder's real name. On Windows no line is offered:
// PowerShell and cmd read quotes in other ways.
export function cdLine(path: unknown, sound: boolean, windows: boolean): string {
  if (windows || !sound || typeof path !== "string" || path.length > maxPath) return "";
  const home = path.startsWith("~/");
  const rest = home ? path.slice(2) : path;
  if (!rest || (!home && !path.startsWith("/"))) return "";
  // "~/" stays outside the quotes, so the shell puts the home folder there.
  return "cd " + (home ? "~/" : "") + (bareWord.test(rest) ? rest : quoteWord(rest));
}
// A name on one line without an emoji, so no name can pass for a mark of
// the console beside a state (as the agent's words on a request card).
export const named = (value: unknown, max: number): string => shown(shown(value, max).replace(/\p{Extended_Pictographic}/gu, " "), max);
// What agentflow ai discard does, for both views. what: "" or " in each worktree".
export const discardEffect = (what: string): string => "It lists what would be lost" + what + " (changed and untracked files, and commits on no other branch), then asks y/N. When it cannot read a worktree safely, it removes nothing and says what to do by hand. Only you can run it. This page removes nothing.";
export { onWindows };

// Why Agentflow ran no git command in a repository, or created nothing
// (gitx.Code*). where names the repository in the sentence.
export function gitFailure(code: string, where: string): string {
  switch (code) {
  case "git_include": return "The git configuration of " + where + " includes another file. Agentflow cannot see what that file adds, so it runs no git command there.";
  case "git_config_name": return "The git configuration of " + where + " has a filter or a hook with a name Agentflow cannot switch off, so it runs no git command there.";
  case "git_config_unsafe": return "The git configuration of " + where + " changes which working tree git acts on, so Agentflow runs no git command there.";
  case "git_partial_clone": return "A partial clone would fetch missing files over the network, so Agentflow runs no git command in " + where + ".";
  case "git_config": return "Agentflow could not read the git configuration of " + where + ".";
  case "branch_exists": return "The branch Agentflow would create already exists.";
  case "worktree_exists": return "The folder Agentflow would create the worktree in already exists.";
  case "path_in_repository": return "The folder for the new worktree is inside a git working tree.";
  case "changed": return "The repository changed after the start was confirmed, so Agentflow created nothing more.";
  default: return "";
  }
}
// A failure in words: git's, else the session's own ending (stateView of
// ai-panel.js), else the code.
export function failureText(code: string, where: string): string {
  const git = gitFailure(code, where);
  if (git) return git;
  const ending = code ? sessionView({state: "ended", code, turns: 0, queued: 0}) : null;
  if (ending && ending.label !== "Ended") return ending.detail;
  return code ? "Reason code " + code + "." : "Agentflow did not say why.";
}

// One tag per delegation. The label carries the meaning; the tone and the
// mark's shape repeat it. live says whether it can still change.
export function stateView(item: Pick<Delegation, "state" | "code" | "session">): DelegationView {
  const code = item.code ? " Reason code " + item.code + "." : "";
  if (item.state === "discarded") return {label: "Discarded", tone: "neutral", live: false, detail: "The worktree and its branch were removed with agentflow ai discard."};
  if (item.state === "failed") return {label: "Failed", tone: "bad", live: false, detail: "Agentflow could not create the worktree or start the session. " + failureText(item.code, "the other repository") + " Nothing is undone: what was created is kept."};
  if (item.state === "unknown") return {label: "Unknown state", tone: "neutral", live: false, detail: "This console does not know this delegation state. Update Agentflow." + code};
  const session = item.session;
  if (!session && item.state === "creating") return {label: "Creating", tone: "info", live: true, detail: "Agentflow is creating the worktree in the other repository."};
  if (!session && item.state === "started") return {label: "Starting", tone: "info", live: true, detail: "The worktree exists and the session is starting."};
  const state = session ? session.state : item.state;
  if (state === "waiting") return {label: "Waiting for an answer", tone: "warn", live: true, detail: "The agent asked for permission and waits. Only an answer given in the other repository counts: this page shows the request and cannot answer it."};
  const view = sessionView({state: pick(state, allSessionStates, "unknown"), code: session ? session.code : item.code, turns: 0, queued: 0});
  return {label: view.label, tone: view.tone, live: view.live, detail: view.detail};
}

export function delegation(value: unknown): Delegation | null {
  const raw = record(value);
  const id = text(raw?.id);
  if (!raw || !delegationForm.test(id)) return null;
  const harness = named(raw.harness, 64);
  const path = text(raw.worktree);
  const inner = record(raw.session);
  const session = inner ? sessionState(inner) : null;
  const item: Delegation = {
    id, target: named(raw.target, 128), worktree: shown(path, maxPath), branch: shown(raw.branch, 256), start: shown(raw.start, 64),
    // The worktree as it is, for the line that goes there; "" when the page cannot show it as it is.
    path: whole(path, maxPath) && !parts(path).some(part => part.code !== undefined) ? path : "",
    harness, name: named(raw.harness_name, 64) || harness || "Harness",
    state: pick(raw.state, delegationStates, "unknown"), code: plainCode.test(text(raw.code)) ? text(raw.code) : "",
    startedBy: pick(raw.started_by, ["person", "agent"]), created: time(raw.created_at), session,
    view: {label: "", tone: "neutral", live: false, detail: ""}, waiting: 0, cancel: ""
  };
  item.view = stateView(item);
  // Requests that wait: the projection's count, and never fewer than the page shows.
  item.waiting = item.view.live ? Math.max(count(raw.asks), session ? session.asks.length : 0) : 0;
  item.cancel = item.view.live && session && cancellableStates.includes(session.state) ? session.id : "";
  return item;
}

// The part of AIState this view shows. offers says whether the daemon
// sends delegations at all: an older one does not.
export function state(value: unknown): DelegationsState | null {
  const raw = record(value);
  if (!raw) return null;
  const items: Delegation[] = [], seen = new Set<string>();
  for (const entry of list(raw.delegations)) {
    const next = delegation(entry);
    if (next && !seen.has(next.id) && items.length < maxDelegations) { seen.add(next.id); items.push(next); }
  }
  return {items, offers: Array.isArray(raw.delegations), full: list(raw.delegations).length >= maxDelegations};
}
/** The readers, as the tests and the compare view name them. */
export const read = {state, delegation};
