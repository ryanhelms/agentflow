// The AI sessions the console shows: AIState in
// internal/webui/projection_ai_state.go, read defensively into typed
// values. Unknown fields are ignored and missing ones read as empty, so the
// shape can grow. Everything a session says is untrusted and goes through
// the rule in text/untrusted.ts. Pure logic without DOM.
import { count, exact, list, pick, plural, record, shown, text, time, whole, wholeBlock, type Fields } from "../../text/untrusted";

export type Tone = "ok" | "warn" | "bad" | "info" | "neutral" | "idle";
export type SessionStateName = typeof sessionStates[number] | "unknown";
export type ItemKind = typeof itemKinds[number] | "unknown";
export type AskKind = typeof askKinds[number] | "unknown";
export type ToolKind = typeof toolKinds[number];
export type ToolState = typeof toolStates[number];
export type PlanState = typeof planStates[number];
export type OptionKind = typeof optionKinds[number] | "unknown";
export type Blocked = "" | "kind" | "values" | "fingerprint" | "program" | "env" | "large" | "nodiff" | "text" | "option";
export type Requester = "person" | "agent" | "console" | "";

export interface UsageFacts { used: number; size: number; cost: number; currency: string; reported: boolean }
export interface Counters { tools: number; asks: number; allowed: number; denied: number; unasked: number; terminals: number }
export interface AskOption { name: string; kind: OptionKind }
export interface AskEnv { name: string; value: string }
export interface AskDiff { path: string; before: string; after: string; cut: boolean }
export interface Ask {
  id: string; kind: AskKind; toolKind: ToolKind | "unknown" | ""; title: string;
  paths: string[]; line: string; cwd: string; envNames: string[]; env: AskEnv[]; program: string;
  resolved: string[]; options: AskOption[]; diff: AskDiff | null; reason: string; expires: number; fingerprint: string;
  /** Why the request cannot be allowed here: "" when it can. */
  blocked: Blocked; canAllow: boolean;
}
export interface ToolDiff { path: string; before: string; after: string; cut: boolean }
export interface ToolCall { id: string; title: string; kind: ToolKind; status: ToolState; locations: string[]; diffs: ToolDiff[]; terminal: string; asked: boolean; unasked: boolean }
export interface Terminal { id: string; line: string; cwd: string; output: string; exit: number | null; signal: string }
export interface DroppedTurn { turn: number; code: string }
export interface Item { seq: number; at: number; kind: ItemKind; text: string; toolCall: string; turn: number; requester: Requester; dropped: DroppedTurn | null }
export interface PlanEntry { content: string; priority: "high" | "medium" | "low" | ""; status: PlanState }
export interface Session {
  id: string; harness: string; name: string; worktree: string; worktreeID: string; branch: string;
  state: SessionStateName; code: string; startedBy: "person" | "agent" | ""; client: string; ceiling: "confirm" | ""; home: "real" | "isolated" | "";
  created: number; ended: number; prompt: string; usage: UsageFacts | null; plan: PlanEntry[];
  items: Item[]; truncated: boolean; tools: ToolCall[]; terminals: Terminal[]; asks: Ask[]; changed: string[]; counters: Counters;
  turns: number; queued: number;
  /** The turns whose prompt Agentflow built from text others wrote. */
  routed: Map<number, boolean>;
  feature: string;
}
export interface AiSessions { sessions: Session[]; running: number; maxRunning: number }
export interface StateView { label: string; tone: Tone; detail: string; live: boolean }
export interface DiffRow { op: " " | "-" | "+" | "…"; text: string }
/** The rows of a change; cut says the list was shortened. */
export type DiffRows = DiffRow[] & { cut?: boolean };

/** A reason or feature code of a plain form, or "". */
const code = (value: unknown): string => plainCode.test(text(value)) ? text(value) : "";
/** A whole number, or null. */
const whole_ = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) ? value : null;

// The session ID (ADR, "Phase 7 session store"). Only IDs of these forms
// are sent in a request.
export const sessionForm = /^ais_[0-9a-f]{32}$/;
export const askForm = /^ask_[0-9a-f]{16}$/;
export const fingerprintForm = /^[0-9a-f]{64}$/;
export const plainCode = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
export const currencyForm = /^[A-Z]{3}$/;

export const sessionStates = ["starting", "initializing", "creating", "running", "waiting", "idle", "cancelling", "ended"] as const;
export const itemKinds = ["prompt", "message", "thought", "tool", "plan", "usage", "mode", "ask", "answer", "terminal", "file", "unasked", "limit", "info"] as const;
export const askKinds = ["permission", "fs_read", "fs_write", "terminal"] as const;
export const toolKinds = ["read", "edit", "delete", "move", "search", "execute", "think", "fetch", "switch_mode", "other"] as const;
export const toolStates = ["pending", "in_progress", "completed", "failed"] as const;
export const planStates = ["pending", "in_progress", "completed"] as const;
export const optionKinds = ["allow_once", "allow_always", "reject_once", "reject_always"] as const;

export const armAfter = 1200;      // how long a button waits after it appeared or moved
export const retryCancelAfter = 10000; // how long "Cancel sent" stands before the page offers to send it again
export const maxDiffRows = 4000;   // the longest change a card shows in full
export const confirmWithin = 10000; // how long "Answer sent" waits for the stream to show it

// Bounds on what the page draws. The projection has its own (ADR,
// "Phase 7 AI projection"); these hold when it does not.
export const maxSessions = 20, maxItems = 400, maxTools = 100, maxTerminals = 64, maxAsks = 8, maxPaths = 64, maxFiles = 200;

export function usageState(value: unknown): UsageFacts | null {
  const raw = record(value);
  if (!raw) return null;
  const amount = typeof raw.cost_amount === "number" && Number.isFinite(raw.cost_amount) && raw.cost_amount > 0 ? raw.cost_amount : 0;
  return {
    used: count(raw.used), size: count(raw.size), cost: amount,
    currency: currencyForm.test(text(raw.cost_currency)) ? text(raw.cost_currency) : "",
    reported: raw.cost_reported === true || amount > 0
  };
}

// aisession.Counters, by its JSON names.
export function countersState(value: unknown): Counters {
  const raw = record(value) || {};
  return {
    tools: count(raw.tool_calls), asks: count(raw.asks), allowed: count(raw.allowed),
    denied: count(raw.denied), unasked: count(raw.unasked), terminals: count(raw.terminals)
  };
}

export const maxPreview = 70000; // the longest side a card shows in full; the ask file holds up to 256 KiB, which only a terminal can allow

export function askState(value: unknown): Ask | null {
  const raw = record(value);
  const id = text(raw?.id);
  if (!raw || !askForm.test(id)) return null;
  const paths = list(raw.paths), names = list(raw.env_names);
  const options: AskOption[] = [];
  // The agent's names for its choices are part of what the reader decides on: kept whole and as they are.
  let said = raw.title === undefined || raw.title === null || raw.title === "" || whole(raw.title);
  if (raw.options !== undefined && raw.options !== null && !Array.isArray(raw.options)) said = false;
  for (const option of list(raw.options).map(record)) {
    if (!option) { said = false; continue; }
    if (option.name !== undefined && option.name !== null && option.name !== "" && !whole(option.name)) said = false;
    options.push({name: exact(option.name), kind: pick(option.kind, optionKinds, "unknown")});
  }
  const kind = pick(raw.kind, askKinds, "unknown");
  const change = record(raw.diff);
  // The environment a terminal request sets, name and value, as the
  // command would get it. Every value is shown: one can change what runs.
  const env: AskEnv[] = [];
  // A request's values are never cut (the session host stores them
  // whole), so every one is shown whole, however long or many.
  let envWhole = raw.env === undefined || raw.env === null || Array.isArray(raw.env);
  for (const entry of list(raw.env).map(record)) {
    if (!entry || entry.name === "" || !whole(entry.name) || !whole(entry.value)) envWhole = false;
    env.push({name: exact(entry?.name), value: exact(entry?.value)});
  }
  // Where each path leads through a link, in the order of the paths.
  const leads = raw.resolved_paths === undefined || raw.resolved_paths === null ? null : list(raw.resolved_paths);
  const leadsWhole = !leads || (Array.isArray(raw.resolved_paths) && leads.length === paths.length && leads.every(path => path !== "" && whole(path)));
  const ask: Ask = {
    id, kind, toolKind: pick(raw.tool_kind, toolKinds, raw.tool_kind ? "unknown" : ""),
    // The agent's description, whole and as it is: no cut and no replaced emoji. A request whose description
    // the page cannot show as it is cannot be allowed here.
    title: exact(raw.title),
    paths: paths.map(path => exact(path)).filter(Boolean), line: exact(raw.line), cwd: exact(raw.cwd),
    envNames: names.map(name => exact(name)).filter(Boolean),
    env, program: exact(raw.program),
    // resolved[n] is where paths[n] leads; "" when Agentflow found no link.
    resolved: leads ? paths.map((path, n) => exact(path) ? exact(leads[n]) : null).filter((path): path is string => path !== null) : [],
    options,
    // The change an fs_write would make: the file as it is and as it would be.
    diff: change ? {path: exact(change.path), before: text(change.old_text), after: text(change.new_text), cut: change.cut === true} : null,
    reason: code(raw.reason),
    expires: time(raw.expires_at),
    fingerprint: fingerprintForm.test(text(raw.fingerprint)) ? text(raw.fingerprint) : "",
    blocked: "", canAllow: false
  };
  // What the reader decides on must be on the card in full and as it is.
  // blocked says why a request cannot be allowed here: "" when it can.
  const values = kind !== "unknown" && paths.every(path => path !== "" && whole(path))
    && (raw.line === undefined || whole(raw.line)) && (raw.cwd === undefined || whole(raw.cwd))
    && names.every(name => name !== "" && whole(name))
    && (kind !== "terminal" || ask.line !== "")
    && envWhole && leadsWhole && (raw.program === undefined || raw.program === "" || whole(raw.program)) && said;
  ask.blocked = kind === "unknown" ? "kind" : !values ? "values" : !ask.fingerprint ? "fingerprint" : "";
  if (!ask.blocked && kind === "terminal") {
    // A command is allowed only with what it starts and what it sets in view.
    if (!ask.program) ask.blocked = "program";
    else if (!names.every(name => env.some(entry => entry.name === name))) ask.blocked = "env";
  }
  if (!ask.blocked && kind === "fs_write") {
    // A write is allowed only with the whole change in view.
    if (ask.reason === "preview_too_large" || change?.cut === true) ask.blocked = "large";
    else if (!change) ask.blocked = "nodiff";
    else if (paths.length !== 1 || change.path !== paths[0]) ask.blocked = "values";
    else if ((change.old_text !== undefined && typeof change.old_text !== "string") || typeof change.new_text !== "string") ask.blocked = "nodiff";
    else if (!ask.diff || ask.diff.before.length > maxPreview || ask.diff.after.length > maxPreview) ask.blocked = "large";
    else if (!wholeBlock(ask.diff.before, maxPreview) || !wholeBlock(ask.diff.after, maxPreview)) ask.blocked = "text";
    else if (lineDiff(ask.diff.before, ask.diff.after, 3, maxDiffRows).cut) ask.blocked = "large";
  }
  if (!ask.blocked && raw.can_allow !== true) ask.blocked = "option";
  ask.canAllow = ask.blocked === "";
  return ask;
}

export function sessionState(item: Fields): Session | null {
  const id = text(item.id);
  if (!sessionForm.test(id)) return null;
  const tools: ToolCall[] = [], toolIDs = new Set<string>();
  for (const call of list(item.tool_calls).map(record)) {
    const callID = shown(call?.id, 128);
    if (!call || !callID || toolIDs.has(callID) || tools.length >= maxTools) continue;
    toolIDs.add(callID);
    const diffs: ToolDiff[] = [];
    for (const diff of list(call.diffs).map(record)) {
      if (!diff || diffs.length >= 16) continue;
      diffs.push({path: shown(diff.path, 1024), before: text(diff.old_text), after: text(diff.new_text), cut: diff.cut === true});
    }
    tools.push({
      id: callID, title: shown(call.title, 300), kind: pick(call.kind, toolKinds, "other"), status: pick(call.status, toolStates, "pending"),
      locations: list(call.locations).filter(path => typeof path === "string").slice(0, maxPaths).map(path => shown(path, 1024)).filter(Boolean),
      diffs, terminal: shown(call.terminal, 128), asked: call.asked === true, unasked: call.unasked === true
    });
  }
  const terminals: Terminal[] = [];
  for (const terminal of list(item.terminals).map(record)) {
    const terminalID = shown(terminal?.id, 128);
    if (!terminal || !terminalID || terminals.length >= maxTerminals) continue;
    terminals.push({
      id: terminalID, line: exact(terminal.line, 16384) || shown(terminal.line, 2000), cwd: shown(terminal.cwd, 1024), output: text(terminal.output),
      exit: whole_(terminal.exit), signal: shown(terminal.signal, 32)
    });
  }
  const items: Item[] = [];
  let last = -1;
  for (const entry of list(item.items).map(record)) {
    // Items come oldest first; one out of order is left out.
    const seq = whole_(entry?.seq);
    if (!entry || seq === null || seq <= last) continue;
    last = seq;
    const kind = pick(entry.kind, itemKinds, "unknown");
    const toolCall = shown(entry.tool_call, 128);
    // Phase 11: the turn an item belongs to and who asked for that turn (display only), and the record of
    // a queued turn that never ran.
    const gone = record(entry.dropped);
    items.push({seq, at: time(entry.time), kind, text: kind === "message" || kind === "thought" || kind === "prompt" ? text(entry.text) : shown(entry.text, 1000), toolCall,
      turn: count(entry.turn), requester: pick(entry.requester, ["person", "agent", "console"]),
      dropped: kind === "info" && gone && count(gone.turn) ? {turn: count(gone.turn), code: code(gone.code)} : null});
  }
  const asks: Ask[] = [], askIDs = new Set<string>();
  for (const raw of list(item.asks)) {
    const ask = askState(raw);
    if (!ask || askIDs.has(ask.id) || asks.length >= maxAsks) continue;
    askIDs.add(ask.id);
    asks.push(ask);
  }
  const plan: PlanEntry[] = [];
  for (const entry of list(item.plan).map(record)) {
    if (!entry || plan.length >= 100 || !shown(entry.content, 600)) continue;
    plan.push({content: shown(entry.content, 600), priority: pick(entry.priority, ["high", "medium", "low"]), status: pick(entry.status, planStates, "pending")});
  }
  const state = pick(item.state, sessionStates, "unknown");
  return {
    id, harness: shown(item.harness, 64), name: shown(item.harness_name, 64) || shown(item.harness, 64) || "Harness",
    worktree: shown(item.worktree, 1024), worktreeID: shown(item.worktree_id, 64), branch: shown(item.branch, 256),
    state, code: code(item.code),
    startedBy: pick(item.started_by, ["person", "agent"]), client: shown(item.client, 64), ceiling: pick(item.ceiling, ["confirm"]),
    home: pick(item.home, ["real", "isolated"]),
    created: time(item.created_at), ended: time(item.ended_at),
    prompt: text(item.prompt), usage: usageState(item.usage), plan,
    items: items.slice(-maxItems), truncated: item.truncated === true || items.length > maxItems,
    tools, terminals,
    // A session that ended waits for nobody.
    asks: state === "ended" ? [] : asks,
    changed: list(item.changed_files).filter(path => typeof path === "string").slice(0, maxFiles).map(path => shown(path, 1024)).filter(Boolean),
    counters: countersState(item.counters),
    // Phase 10A: the prompt turns run so far and the follow-ups queued.
    turns: count(item.turns), queued: count(item.queued), routed: new Map<number, boolean>(),
    // The draft feature the session was started for: its first prompt is then the request Agentflow built.
    // The console sends it from the session's record, so it is known while the session runs and after it ends.
    feature: code(item.feature)
  };
}

export function aiState(value: unknown): AiSessions | null {
  const raw = record(value);
  if (!raw) return null;
  const sessions: Session[] = [], seen = new Set<string>();
  for (const item of list(raw.sessions).map(record)) {
    const session = item && sessionState(item);
    if (!session || seen.has(session.id) || sessions.length >= maxSessions) continue;
    seen.add(session.id);
    sessions.push(session);
  }
  // A routed draft turn (phase 10A) is listed under drafts with its
  // session's ID and turn once its draft is written. Its turn carried
  // text others wrote, so the session's stream marks that turn.
  const byID = new Map(sessions.map(session => [session.id, session]));
  for (const entry of list(raw.drafts).map(record)) {
    const turn = count(entry?.turn), owner = byID.get(text(entry?.session));
    if (turn > 1 && owner && record(entry?.route)?.target === "session") owner.routed.set(turn, true);
    // A session that Agentflow started for a draft (route "new"): its first prompt is the request Agentflow built.
    else if (turn <= 1 && owner && record(entry?.route)?.target === "new") owner.routed.set(1, true);
  }
  return {sessions, running: count(raw.running), maxRunning: count(raw.max_running)};
}

// One tag per session. The label carries the meaning; the tone and the
// mark's shape repeat it.
export const endings: Record<string, readonly [string, Tone, string]> = {
  end_turn: ["Finished", "ok", "The agent finished its turn."],
  max_tokens: ["Stopped", "warn", "The model reached its token limit before the agent finished."],
  max_turn_requests: ["Stopped", "warn", "The agent reached the harness's limit of model requests in one turn."],
  refusal: ["Refused", "warn", "The model refused to continue."],
  cancelled: ["Cancelled", "neutral", "The session was cancelled."],
  limit_duration: ["Stopped", "warn", "The session reached its time limit, so Agentflow cancelled it."],
  limit_idle: ["Stopped", "warn", "Nothing came from the agent for too long, so Agentflow cancelled it."],
  limit_output: ["Stopped", "warn", "The session produced more output than Agentflow keeps, so Agentflow cancelled it."],
  unasked: ["Stopped", "bad", "The harness changed something outside the worktree, in .git or in a control file without asking, so Agentflow cancelled it."],
  launch: ["Failed", "bad", "The harness did not start."],
  protocol: ["Failed", "bad", "The harness sent something that is not ACP, or closed the connection."],
  protocol_version: ["Failed", "bad", "The harness speaks an ACP version Agentflow does not support."],
  timeout: ["Failed", "bad", "The harness did not answer in time while the session started."],
  auth_required: ["Failed", "bad", "The harness needs a sign-in. Sign in to it, then start the session again."],
  exited: ["Failed", "bad", "The harness exited before the turn ended."],
  host_lost: ["Failed", "bad", "The process that hosted this session stopped."]
};
const starting: Record<string, string> = {starting: "Starting the harness.", initializing: "Checking that the harness speaks ACP.", creating: "Opening the session in the harness."};
export function stateView(session: Pick<Session, "state" | "code" | "turns" | "queued">): StateView {
  const code = session.code ? " Reason code " + session.code + "." : "";
  if (session.state === "ended") {
    const [label, tone, detail] = endings[session.code] || (["Ended", "neutral", "The session ended." + code] as const);
    return {label, tone, detail, live: false};
  }
  if (session.state === "running") return {label: "Running", tone: "info", detail: session.turns > 1 ? "The agent is working on turn " + session.turns + "." : "The agent is working.", live: true};
  if (session.state === "waiting") return {label: "Waiting for you", tone: "warn", detail: "The agent asked for permission and waits for an answer.", live: true};
  if (session.state === "idle") return {label: "Between turns", tone: "idle", live: true, detail: session.queued
    ? "The last turn ended. " + (session.queued === 1 ? "The queued turn starts next." : session.queued + " queued turns start next, one at a time.")
    : "The last turn ended. The harness stays open for another turn, then the session ends."};
  if (session.state === "cancelling") return {label: "Cancelling", tone: "warn", detail: (endings[session.code]?.[2] || "The session is being cancelled.") + " It stops within a few seconds.", live: true};
  const begun = starting[session.state];
  if (begun) return {label: "Starting", tone: "info", detail: begun, live: true};
  return {label: "Unknown state", tone: "neutral", detail: "This console does not know this session state. Update Agentflow." + code, live: false};
}
// Cancel is offered while the turn can still be cancelled.
export const cancellable = (session: Pick<Session, "state">): boolean => ["starting", "initializing", "creating", "running", "waiting", "idle"].includes(session.state);

// What is asked, in Agentflow's words. For fs_read, fs_write and
// terminal Agentflow resolved the request itself. A "permission" is the
// harness asking about one of its own tools: Agentflow knows only what
// the agent says about it, so the card never words it as a finding.
export const ownTool = "The agent asks to use one of its own tools";
export const toolSays: Record<string, string> = {
  read: "read files", search: "search files", think: "think", edit: "change files", delete: "delete files", move: "move files",
  execute: "run a command", fetch: "fetch from the network", switch_mode: "change its mode", other: "something it did not name",
  unknown: "an action this console does not know"
};
export function askHeading(ask: Pick<Ask, "kind">): string {
  if (ask.kind === "fs_write") return "Write a file";
  if (ask.kind === "fs_read") return "Read a file";
  if (ask.kind === "terminal") return "Run a command";
  if (ask.kind === "permission") return ownTool;
  return "A request this console does not know";
}
// Who does it once it is allowed (ADR, "what agentflow controls").
export function askEffect(ask: Pick<Ask, "kind">): string {
  if (ask.kind === "fs_write") return "If you allow it, Agentflow writes this file itself, in the session's worktree.";
  if (ask.kind === "fs_read") return "If you allow it, Agentflow reads this file itself and gives its content to the agent.";
  if (ask.kind === "terminal") return "If you allow it, Agentflow starts this command itself, in the session's worktree. What the command then does is not limited.";
  if (ask.kind === "permission") return "The harness does this itself, with its own tools. Agentflow passes your answer on and cannot check what happens then.";
  return "This console cannot show this request, so it can only be rejected. Update Agentflow.";
}
const reasons: Record<string, string> = {
  control_file: "It changes a file that controls an agent or this repository's automation. That always asks you.",
  secret_file: "The file may hold secrets, and what the agent reads goes to the harness's model provider. That always asks you.",
  terminal: "Commands always ask you, unless one of your rules allows the program.",
  repository_program: "The program is a file inside the worktree, so no rule can allow it.",
  shell: "The program is a shell or a wrapper that runs other commands, so no rule can allow it.",
  no_locations: "The agent did not say which files this touches.",
  kind: "This kind of request always asks you.",
  rule: "A permission rule says to ask you.",
  gate: "Your autonomy settings say to confirm this.",
  ceiling: "An agent started this session, so it cannot do this without you.",
  preview_too_large: "The change is too large to show here.",
  unicode_name: "The file name has characters that are not plain English letters, digits or signs. This computer can read such a name as another file's name, so only you can allow it.",
  env: "The command sets environment variables of its own. A value can change what runs, so no rule can allow it."
};
export const reasonText = (reason: string): string => reasons[reason] || (reason ? "Reason code " + reason + "." : "Agentflow did not say why.");
export const optionNames: Record<string, string> = {allow_once: "allow once", allow_always: "allow always", reject_once: "reject once", reject_always: "reject always", unknown: "a kind this console does not know"};
// Why a request has no Allow once (ask.blocked).
export const blockedText: Record<Exclude<Blocked, "">, string> = {
  kind: "This console does not know this kind of request, so it cannot be allowed here. You can reject it.",
  values: "This console cannot show the whole request as it is, so it cannot be allowed here. See all of it with agentflow ai status, and answer it there with agentflow ai respond, or reject it here.",
  fingerprint: "The request arrived without its check value, so it cannot be allowed here. You can reject it.",
  nodiff: "Agentflow did not send the change this would write, so it cannot be allowed here. You can reject it.",
  large: "The change is too large to show in full, so it cannot be allowed here. You can reject it.",
  program: "Agentflow did not say which program this command starts, so it cannot be allowed here. You can reject it.",
  env: "Agentflow did not send the value of every variable this command sets, so it cannot be allowed here. You can reject it.",
  text: "The change has characters this page cannot show as they are (marked \ufffd), so it cannot be allowed here. You can reject it.",
  option: "This request cannot be allowed: the agent offered no “allow once” choice. You can reject it, or it is rejected when the time runs out."
};

export const toolNames: Record<ToolKind, string> = {read: "Read", edit: "Edit", delete: "Delete", move: "Move", search: "Search", execute: "Run", think: "Think", fetch: "Fetch", switch_mode: "Switch mode", other: "Tool"};
export const toolStatus: Record<ToolState, readonly [string, Tone]> = {pending: ["Waiting", "neutral"], in_progress: ["Running", "info"], completed: ["Done", "ok"], failed: ["Failed", "bad"]};
export const planStatus: Record<PlanState, string> = {pending: "Not started", in_progress: "In progress", completed: "Done"};
// The first words of the session host's note when a turn raises the
// ceiling (aisession raiseCeiling). Only the tone and label depend on it.
export const raisedNote = /^Turn ([1-9][0-9]{0,2}) came from someone other than the person or agent who started the session/;
export const itemLabels: Record<string, string> = {prompt: "Prompt", mode: "Mode", ask: "Asked", answer: "Answered", terminal: "Command", file: "File", unasked: "Ran without asking", limit: "Limit", info: "Note", plan: "Plan", unknown: "Update"};

export function sameDay(at: number, now: number): boolean {
  return new Date(at).toDateString() === new Date(now).toDateString();
}
export function clock(at: number, now: number): string {
  if (!at) return "";
  const format: Intl.DateTimeFormatOptions = {hour: "2-digit", minute: "2-digit"};
  if (!sameDay(at, now)) { format.month = "short"; format.day = "numeric"; }
  return new Date(at).toLocaleString([], format);
}
// "1 min 05 s", as the approvals countdown reads.
export function remaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60), seconds = total % 60;
  return minutes ? minutes + " min " + String(seconds).padStart(2, "0") + " s" : seconds + " s";
}

// The lines of a change: unchanged lines around it, "-" lines taken out
// and "+" lines put in. Long unchanged stretches are left out and
// counted. Texts too large to compare line by line show as all of the
// old lines, then all of the new ones.
export function lineDiff(before: string, after: string, context = 3, limit = 600): DiffRows {
  // A final line break ends the last line; it is not a line of its own.
  const split = (value: string): string[] => value === "" ? [] : value.replace(/\n$/, "").split("\n");
  const a = split(before), b = split(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const left = a.slice(head, a.length - tail), right = b.slice(head, b.length - tail);
  const rows: DiffRows = [];
  const skip = (n: number): void => { if (n > 0) rows.push({op: "…", text: plural(n, "unchanged line") + " not shown"}); };
  skip(head - context);
  for (const line of a.slice(Math.max(0, head - context), head)) rows.push({op: " ", text: line});
  if (left.length * right.length <= 250000) {
    // Longest common subsequence of the lines that differ.
    const width = right.length + 1, table = new Uint16Array((left.length + 1) * width);
    const cell = (i: number, j: number): number => table[i * width + j] ?? 0;
    for (let i = left.length - 1; i >= 0; i--) {
      for (let j = right.length - 1; j >= 0; j--) {
        table[i * width + j] = left[i] === right[j] ? cell(i + 1, j + 1) + 1 : Math.max(cell(i + 1, j), cell(i, j + 1));
      }
    }
    let i = 0, j = 0;
    while (i < left.length || j < right.length) {
      if (i < left.length && j < right.length && left[i] === right[j]) { rows.push({op: " ", text: left[i] ?? ""}); i++; j++; }
      else if (i < left.length && (j >= right.length || cell(i + 1, j) >= cell(i, j + 1))) rows.push({op: "-", text: left[i++] ?? ""});
      else rows.push({op: "+", text: right[j++] ?? ""});
    }
  } else {
    for (const line of left) rows.push({op: "-", text: line});
    for (const line of right) rows.push({op: "+", text: line});
  }
  for (const line of a.slice(a.length - tail, a.length - tail + context)) rows.push({op: " ", text: line});
  skip(tail - context);
  if (rows.length <= limit) return rows;
  const cut: DiffRows = [...rows.slice(0, limit), {op: "…", text: plural(rows.length - limit, "more line") + " not shown"}];
  cut.cut = true;
  return cut;
}

