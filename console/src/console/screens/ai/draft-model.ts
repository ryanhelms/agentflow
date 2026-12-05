// The drafts the AI sessions page shows: AIState.Features and
// AIState.Drafts in internal/webui/projection_ai_state.go, and the answers
// of POST api/ai/draft. Read defensively into typed values; pure logic
// without DOM (docs/design/ui/ai-draft.md).
import { count, exact, list, pick, record, shown, text, time, whole as wholeLine } from "../../text/untrusted";
import { plainCode, sessionForm, type StateView } from "./model";
import { readWritten, type Written } from "./written";

export type FeatureID = typeof featureIDs[number];
export type DraftState = typeof draftStates[number] | "unknown";
export type RouteTarget = typeof routeTargets[number] | "unknown";
export interface Issue { code: string; field: string; message: string }
export interface Target { index: number; kind: string; label: string; done: boolean }
export interface Excluded { path: string; reason: string }
export interface ManifestPart { kind: string; label: string; source: string; bytes: number; original: number; cut: boolean; redacted: number; excluded: Excluded[]; more: number }
export interface Manifest {
  feature: FeatureID | ""; harness: string; name: string; version: string; path: string; worktree: string; branch: string;
  parts: ManifestPart[]; targets: Target[]; hint: string; text: string; bytes: number; hash: string; limit: number; never: string[];
  /** Whether the page can show every part that would leave the computer. */
  complete: boolean;
}
export interface CandidateField { name: string; label: string; value: string }
export interface Candidate { operation: string; target: Target | null; fields: CandidateField[]; issues: Issue[]; warnings: Issue[]; command: string; words: string[]; hidden: boolean; odd: boolean }
export interface Result { candidates: Candidate[]; issues: Issue[]; answer: string; written: Written | null }
export interface Route { target: RouteTarget; session: string; harness: string; ceiling: "confirm" | ""; reason: string }
export interface Draft {
  id: string; key: string; turn: number; route: Route; feature: FeatureID | ""; label: string; harness: string; name: string;
  worktree: string; branch: string; state: DraftState; code: string; startedBy: "person" | "agent" | ""; created: number; ended: number;
  manifest: Manifest | null; result: Result | null; denied: number; warnings: Issue[];
}
export interface Feature { id: FeatureID; label: string; harness: string; name: string; available: boolean; code: string; fix: string }
export interface DraftsState { features: Feature[]; drafts: Draft[]; offers: boolean }
export interface PlanOther { name: string; value: string }
export interface Plan {
  harness: string; name: string; version: string; command: string; path: string; args: string[]; identity: string; worktree: string; branch: string;
  startedBy: string; surface: string; client: string; ceiling: string; home: string; env: string[]; credentials: string[]; mcp: boolean; mcpSkipped: string;
  maxRunning: number; maxDuration: number; idle: number; ask: number; files: string[]; prompt: string; detached: boolean; resumes: string; other: PlanOther[];
  complete: boolean;
}

// standup, eod and ci are the phase 10B report features (docs/design/ui/ai-report.md).
export const featureIDs = ["commit", "pr", "ticket", "ac", "reply", "standup", "eod", "ci"] as const;
export const featureNames: Record<FeatureID, string> = {commit: "Commit message", pr: "PR title and body", ticket: "Ticket", ac: "Acceptance-criteria check", reply: "Review replies", standup: "Standup summary", eod: "End-of-day notes", ci: "CI failure triage"};
export const featureWhat: Record<FeatureID, string> = {
  commit: "A commit message for the staged changes.",
  pr: "A title and a body for this branch's pull request.",
  ticket: "A ticket from your description and the task template.",
  ac: "A check of this branch's changes against the task's acceptance criteria.",
  reply: "Replies to the open review threads on this branch's pull request.",
  standup: "A short summary of your recent work in this repository.",
  eod: "One progress note for each task that today's commits name.",
  ci: "Why the checks of this branch's last pushed commit failed, and the fix. The session that receives it may change files in this worktree."
};
export const draftStates = ["starting", "running", "cancelling", "ready", "invalid", "failed", "cancelled"] as const;
export const partNames: Record<string, string> = {diff: "Diff", diffstat: "Summary of the changes", files: "Changed files", commits: "Commits", rules: "Rules", task: "Task", criteria: "Acceptance criteria", template: "Template", thread: "Review thread", text: "Your description", hint: "Your hint", prs: "Pull requests", checks: "Failed checks", log: "End of a job log"};
export const sourceNames: Record<string, string> = {git: "git", caller: "you", github: "GitHub"};
export const exclusions: Record<string, string> = {secret_file: "looks like a secret file", binary: "binary file", generated: "generated file", too_large: "too large", secret_moved: "added while a secret file was removed", unparsed_header: "its diff header could not be read"};
export const targetNames: Record<string, string> = {criterion: "acceptance criterion", thread: "review thread", section: "template section", task: "task"};
export const operations: Record<string, string> = {"commit.prepare": "Commit message", "pr.prepare": "Pull request title and body", "task.create": "Ticket", "ac.update": "Acceptance criterion to tick", "review.reply": "Review reply", "eod.post": "End-of-day notes"};

export const confirmForm = /^cf_[0-9a-f]{32}$/;
export const hashForm = /^[0-9a-f]{64}$/;
export const threadForm = /^[A-Za-z0-9_=:.-]{1,128}$/;
export const plainWord = /^[A-Za-z0-9_@%+=:,.\/-]+$/;

// ai.MaxText and ai.MaxHint, in bytes.
export const maxText = 16 << 10, maxHint = 2 << 10;
// The description and the hint arrive as they are sent, where each hidden
// character is written out as <U+XXXX>, so they can be longer than what was
// typed. This is above ai.MaxPrompt: nothing that can be sent is longer.
export const maxSent = 200 << 10;
// Bounds on what the page draws; the projection has its own.
export const maxDrafts = 20, maxParts = 32, maxExcluded = 500, maxTargets = 64, maxCandidates = 64, maxFields = 16, maxIssues = 64, maxWords = 64, maxCommand = 70000, maxValue = 70000, maxPlanWord = 4096, maxPlanWords = 256;
export const confirmFor = 5 * 60000 - 5000; // the console keeps a confirmation for five minutes
export const armAfter = 1200;               // how long Send waits after it appeared or moved
export const startWithin = 10000;           // how long "Sent" waits for the stream to show the draft
export const forgetAfter = 120000;          // when the page stops waiting for a draft it sent
export const forgetTurnAfter = 3600000;     // the same for a queued turn, which waits for the session's current turn

// A command line for bash, zsh and fish. A word of plain characters is
// written as it is, unless it starts with = or %, which zsh and fish
// expand. Any other word is written in pieces: text in single quotes,
// where all three shells read every character as itself, and each run of
// single quotes and backslashes in double quotes, with the backslash
// doubled. A quote or a backslash is never left inside single quotes:
// fish reads \' and \\ there as escapes, so it would end the quotes early.
// Two single-quoted pieces never touch, so zsh's RC_QUOTES changes nothing.
export function shellWord(word: string): string {
  if (plainWord.test(word) && !/^[=%]/.test(word)) return word;
  if (word === "") return "''";
  return word.split(/([\\']+)/).filter(Boolean).map(piece => /^[\\']/.test(piece) ? '"' + piece.replaceAll("\\", "\\\\") + '"' : "'" + piece + "'").join("");
}
export const commandLine = (words: readonly string[]): string => words.map(shellWord).join(" ");
// PowerShell and cmd read quotes in other ways (PowerShell also takes curly
// quotes as quote marks), so no line is safe to paste there.
export interface NavigatorFacts { userAgentData?: { platform?: string }; platform?: string; userAgent?: string }
export const onWindows = (nav: NavigatorFacts | null | undefined): boolean => /win/i.test(nav?.userAgentData?.platform || nav?.platform || "") || /Windows/.test(nav?.userAgent || "");
// What running a candidate's command does, and the command's form for a
// reader who passes the text in themselves.
export const prepares: readonly string[] = ["commit.prepare", "pr.prepare"];
export const usage: Record<string, string> = {
  "commit.prepare": "agentflow commit --prepare -m MESSAGE", "pr.prepare": "agentflow pr --prepare --title TITLE --body BODY",
  "task.create": "agentflow task create --summary SUMMARY --description DESCRIPTION", "ac.update": "agentflow ac done ITEM --evidence EVIDENCE",
  "review.reply": "agentflow review reply THREAD_ID BODY", "eod.post": "agentflow eod post TASK=NOTE"
};
// "agentflow eod post" reads a flag anywhere among its words, and --yes
// accepts its confirmation. So the page offers the command only when every
// word after "post" is KEY=NOTE with a Jira issue key (jiraKey in
// internal/provider/legacy/jira.go) and a note: a key starts with a
// letter, so no word is a flag.
const noteWord = /^[A-Za-z][A-Za-z0-9_-]*-[0-9]+=\s*\S/;
export const postsNotes = (words: readonly string[]): boolean => words.length > 3 && words[1] === "eod" && words[2] === "post" && words.slice(3).every(word => noteWord.test(word));
export const effect = (operation: string): string => (prepares.includes(operation)
  ? "This command only prepares: it shows what it would do and changes nothing."
  : "This command runs under your autonomy settings, and may act without asking you first.") + " This page runs nothing.";

export const size = (n: number): string => n < 1024 ? n + (n === 1 ? " byte" : " bytes") : (n / 1024).toFixed(1) + " KiB";
// A feature's name inside a sentence: "a commit message draft", "a CI failure triage draft".
export const inSentence = (name: string): string => name.replace(/^[A-Z](?=[a-z])/, first => first.toLowerCase());
export function duration(ms: number): string {
  const total = Math.round(ms / 1000), minutes = Math.floor(total / 60), seconds = total % 60;
  return [minutes ? minutes + " min" : "", seconds || !minutes ? seconds + " s" : ""].filter(Boolean).join(" ");
}

export const failures: Record<string, string> = {
  unparsable: "The model did not answer with the one JSON object Agentflow asked for, so there is nothing to use. Its answer is below, as text.",
  answer_too_large: "The model wrote more than Agentflow accepts for a draft, so Agentflow stopped it.",
  no_feature: "This build of Agentflow does not have this draft feature.",
  draft_tool: "The harness used one of its own tools. A draft may only write text, so Agentflow stopped it. Review the worktree: Agentflow cannot undo what the tool did.",
  draft_profile: "The harness asked for a file, a command or a tool. A draft gets none.",
  refusal: "The model refused to write this draft.",
  max_tokens: "The model reached its token limit before it finished.",
  max_turn_requests: "The harness reached its limit of model requests before it finished.",
  limit_duration: "The draft reached its time limit, so Agentflow stopped it.",
  limit_idle: "Nothing came from the harness for too long, so Agentflow stopped it.",
  limit_output: "The harness produced more output than Agentflow keeps, so Agentflow stopped it.",
  unasked: "The harness changed something without asking, so Agentflow stopped it. Review the worktree.",
  launch: "The harness did not start.",
  protocol: "The harness did not speak ACP as Agentflow expects.",
  protocol_version: "The harness speaks a version of ACP that Agentflow does not.",
  timeout: "The harness did not answer in time.",
  auth_required: "The harness needs a sign-in. Sign in to it in a terminal, then request the draft again.",
  exited: "The harness stopped before it finished.",
  host_lost: "The process that ran this draft stopped."
};
// A CI triage that a session received is work in the worktree: the
// draft's text applies nothing, but that session has the worktree's files
// and may change them. So no state of such a draft says that nothing is
// applied, or that it runs in an empty folder.
export const worked = (draft: Pick<Draft, "feature" | "route">): boolean => draft.feature === "ci" && Boolean(draft.route) && draft.route.target !== "draft";
// One tag per draft. The label carries the meaning; the tone and the
// mark's shape repeat it. routed says that a session with the worktree's
// files received the work; the Reports view passes it for every report.
export function stateView(draft: Pick<Draft, "state" | "code" | "feature" | "route">, routed: boolean = worked(draft)): StateView {
  const code = draft.code ? " Reason code " + draft.code + "." : "";
  const may = " This page applies nothing, but the session that received the work may change files.";
  const did = " This page applied nothing, but the session that received the work may have changed files.";
  switch (draft.state) {
  case "starting": return {label: "Starting", tone: "info", live: true, detail: !routed ? "Agentflow is starting the harness in an empty folder."
    : (draft.route?.target === "new" ? "Agentflow is starting a session in this worktree for the work." : "The work waits for its turn in the session that received it.") + may};
  case "running": return {label: "Writing", tone: "info", live: true, detail: routed ? "The session that received the work is writing the draft." + may : "The harness is writing the draft. Nothing is applied when it finishes."};
  case "cancelling": return {label: "Cancelling", tone: "warn", live: true, detail: "The draft is stopping. It ends within a few seconds." + (routed ? did : "")};
  case "ready": return {label: "Ready to read", tone: "ok", live: false, detail: routed ? "The draft is ready. Read it before you rely on it." + did : "The draft is ready. Read it before you use it. Nothing has been applied."};
  case "invalid": return {label: "Not usable", tone: "warn", live: false, detail: "The model answered, but nothing in its answer passed Agentflow's checks." + (routed ? did : " Nothing has been applied.")};
  case "failed": return {label: "Failed", tone: "bad", live: false, detail: (failures[draft.code] || "The draft failed." + code) + (routed ? did : "")};
  case "cancelled": return {label: "Cancelled", tone: "neutral", live: false, detail: "The draft was cancelled." + (routed ? did : " Nothing was applied.")};
  default: return {label: "Unknown state", tone: "neutral", live: false, detail: "This console does not know this draft state. Update Agentflow." + code + (routed ? did : "")};
  }
}
// A draft a session's turn wrote is cancelled only with its session, so
// the draft view offers no Cancel for it.
export const cancellable = (draft: Pick<Draft, "state" | "route">): boolean => (draft.state === "starting" || draft.state === "running") && draft.route.target !== "session";

// Where a draft ran (phase 10A, aiwork.Route), in Agentflow's words.
export const routeTargets = ["draft", "session", "new"] as const;
// The name, and what it means when the route gives no reason.
export const routeNames: Record<RouteTarget, readonly [string, string]> = {
  draft: ["A fresh draft session", "It ran in an empty folder with no tools, so it could not change files."],
  session: ["A turn of this worktree's session", "It ran as a follow-up turn of the agentflow session in this worktree, which has the worktree's files and terminals."],
  new: ["A new session in this worktree", "It asks you before every write and command."],
  unknown: ["A place this console does not know", "Update Agentflow to see what it means."]
};


const amount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const code = (value: unknown): string => plainCode.test(text(value)) ? text(value) : "";
const present = <T,>(value: T | null): value is T => value !== null;

export function issue(value: unknown): Issue | null {
  const raw = record(value);
  if (!raw) return null;
  const reason = code(raw.code), message = shown(raw.message, 600);
  return reason || message ? {code: reason, field: shown(raw.field, 64), message: message || "Reason code " + reason + "."} : null;
}
const issues = (raw: unknown): Issue[] => list(raw).map(issue).filter(present).slice(0, maxIssues);

export function target(value: unknown): Target | null {
  const raw = record(value);
  if (!raw) return null;
  return {index: count(raw.index), kind: pick(raw.kind, Object.keys(targetNames), "item"), label: exact(text(raw.label) || text(raw.id), 600), done: raw.done === true};
}

// ai.Manifest: what a draft would send. complete says whether the page
// can show every part that would leave the computer; only a complete
// manifest can be sent from here.
export function manifest(value: unknown): Manifest | null {
  const raw = record(value);
  if (!raw) return null;
  let complete = Array.isArray(raw.parts) && raw.parts.length > 0 && raw.parts.length <= maxParts;
  const partList: ManifestPart[] = [];
  for (const item of list(raw.parts).slice(0, maxParts).map(record)) {
    if (!item || !amount(item.bytes)) { complete = false; continue; }
    const kind = pick(item.kind, Object.keys(partNames), "other");
    const label = shown(item.label, 200) || partNames[kind] || "";
    if (!label) complete = false;
    const left = item.excluded === undefined || item.excluded === null ? [] : item.excluded;
    if (!Array.isArray(left)) complete = false;
    const excluded: Excluded[] = [];
    for (const entry of list(left).slice(0, maxExcluded).map(record)) {
      if (!entry || !text(entry.path)) continue;
      excluded.push({path: exact(entry.path, 4096), reason: exclusions[text(entry.reason)] || (code(entry.reason) ? "reason code " + code(entry.reason) : "left out")});
    }
    partList.push({
      kind, label: label || "Part", source: sourceNames[text(item.source)] || shown(item.source, 64) || "not reported",
      bytes: item.bytes, original: count(item.original_bytes), cut: item.cut === true, redacted: count(item.redacted),
      excluded, more: Math.max(0, list(left).length - excluded.length)
    });
  }
  const targets = list(raw.targets).map(target).filter(present).slice(0, maxTargets);
  if (text(raw.hint).length > maxSent || text(raw.text).length > maxSent) complete = false;
  const harness = shown(raw.harness, 64), feature = pick(raw.feature, featureIDs);
  if (!harness || !feature || !count(raw.bytes) || (raw.targets !== undefined && raw.targets !== null && !Array.isArray(raw.targets)) || list(raw.targets).length > maxTargets) complete = false;
  return {
    feature, harness, name: shown(raw.harness_name, 64) || harness || "the harness", version: shown(raw.version, 64),
    path: exact(raw.path, 4096), worktree: exact(raw.worktree, 4096), branch: exact(raw.branch, 256),
    parts: partList, targets, hint: text(raw.hint).slice(0, maxSent), text: text(raw.text).slice(0, maxSent),
    bytes: count(raw.bytes), hash: hashForm.test(text(raw.prompt_sha256)) ? text(raw.prompt_sha256) : "",
    limit: count(raw.max_duration) / 1e6, // a Go duration, in nanoseconds
    never: list(raw.never_sent).filter(item => typeof item === "string").slice(0, 32).map(item => shown(item, 200)).filter(Boolean),
    complete
  };
}

// ai.Candidate. command is the line to copy: "" when the candidate has
// issues, or when the page cannot show the whole command as it is.
export function candidate(value: unknown): Candidate | null {
  const raw = record(value);
  if (!raw) return null;
  const fields: CandidateField[] = [];
  for (const field of list(raw.fields).map(record)) {
    if (!field || fields.length >= maxFields) continue;
    const name = shown(field.name, 64);
    fields.push({name, label: shown(field.label, 64) || name || "Text", value: text(field.value)});
  }
  const found = issues(raw.issues);
  const cli = raw.cli;
  const words: string[] = Array.isArray(cli) && cli.every((word): word is string => typeof word === "string") ? cli : [];
  const whole = Array.isArray(cli) && words.length === cli.length && words.length > 0 && words.length <= maxWords && words[0] === "agentflow"
    // As the command line's own paste line: a newline is the only
    // character outside the strict set a word may hold (a tab or a
    // carriage return would be pasted unseen).
    && words.every(word => wholeLine(word.replace(/\n/g, ""), maxCommand));
  const operation = code(raw.operation);
  // The words of an end-of-day candidate must be the command that posts notes, and nothing else.
  const odd = whole && operation === "eod.post" && !postsNotes(words);
  const line = whole && !odd ? commandLine(words) : "";
  return {
    operation, target: target(raw.target), fields,
    issues: found, warnings: issues(raw.warnings),
    command: !found.length && line.length <= maxCommand ? line : "",
    // The command's words, to mark the ones the model wrote.
    words: whole && !odd ? words : [],
    // Why no command is offered: the candidate's issues say it, or the page could not show it.
    hidden: !found.length && (!line || line.length > maxCommand),
    // The command is not the one its operation names, so the page does not offer it.
    odd: !found.length && odd
  };
}

// ai.Draft: the result of a finished draft.
export function result(value: unknown): Result | null {
  const raw = record(value);
  if (!raw) return null;
  return {
    candidates: list(raw.candidates).map(candidate).filter(present).slice(0, maxCandidates),
    issues: issues(raw.issues), answer: text(raw.answer).slice(0, 32768),
    // A report feature's result is a text or findings, not candidates (ai-report.js reads and draws both).
    written: readWritten(raw)
  };
}

// The route a draft ran on. A daemon before phase 10A sends none: a
// draft was then always a fresh draft session.
export function route(value: unknown, harness: string): Route {
  const raw = record(value);
  if (!raw) return {target: "draft", session: "", harness, ceiling: "", reason: ""};
  const session = text(raw.session);
  return {
    target: pick(raw.target, routeTargets, "unknown"), session: sessionForm.test(session) ? session : "",
    harness: shown(raw.harness, 64), ceiling: pick(raw.ceiling, ["confirm"]), reason: shown(raw.reason, 300)
  };
}
export function draft(value: unknown): Draft | null {
  const raw = record(value);
  const id = text(raw?.session);
  if (!raw || !sessionForm.test(id)) return null;
  const feature = pick(raw.feature, featureIDs);
  const harness = shown(raw.harness, 64);
  // Every draft a session's turns wrote carries that session's ID, so
  // the list tells them apart by the turn too.
  const turn = count(raw.turn);
  return {
    id, key: turn ? id + ":" + turn : id, turn, route: route(raw.route, harness), feature, label: feature ? featureNames[feature] : "Draft", harness, name: shown(raw.harness_name, 64) || harness || "Harness",
    worktree: shown(raw.worktree, 1024), branch: shown(raw.branch, 256),
    state: pick(raw.state, draftStates, "unknown"), code: code(raw.code),
    startedBy: pick(raw.started_by, ["person", "agent"]), created: time(raw.created_at), ended: time(raw.ended_at),
    manifest: manifest(raw.manifest), result: result(raw.draft), denied: count(raw.denied), warnings: issues(raw.warnings)
  };
}

export function feature(value: unknown): Feature | null {
  const raw = record(value);
  const id = pick(raw?.id, featureIDs);
  if (!raw || !id) return null;
  const harness = shown(raw.harness, 64);
  return {
    id, label: shown(raw.label, 64) || featureNames[id], harness, name: shown(raw.harness_name, 64) || harness,
    available: raw.available === true, code: code(raw.code), fix: shown(raw.fix, 400)
  };
}

// The two parts of AIState this view shows. offers says whether the
// daemon sends features at all: an older one does not.
export function state(value: unknown): DraftsState | null {
  const raw = record(value);
  if (!raw) return null;
  const features: Feature[] = [], drafts: Draft[] = [], seen = new Set<string>();
  for (const item of list(raw.features)) {
    const next = feature(item);
    if (next && !seen.has(next.id)) { seen.add(next.id); features.push(next); }
  }
  for (const item of list(raw.drafts)) {
    const next = draft(item);
    if (next && !seen.has(next.key) && drafts.length < maxDrafts) { seen.add(next.key); drafts.push(next); }
  }
  return {features, drafts, offers: Array.isArray(raw.features)};
}
// aisession.Plan: what a new session for routed work may use (phase
// 10B, "start" in the answer of POST api/ai/draft). The reader decides
// on it, so every value is kept exactly: a "<U+XXXX>" Agentflow wrote
// for a hidden character stays, and a value the page cannot show as it
// is makes the plan incomplete, which Send refuses. A field this
// console does not know is kept as text, so nothing in a plan is left
// out without a word.
const planKnown = ["harness", "harness_name", "version", "command", "path", "args", "identity", "worktree", "branch", "started_by", "ceiling", "home", "env_names", "credential_env", "mcp", "mcp_skipped", "limits", "control_files", "prompt", "detached", "resumes"];
export function plan(value: unknown): Plan | null {
  const raw = record(value);
  if (!raw) return null;
  let complete = true;
  const line = (value: unknown, max = maxPlanWord): string => {
    if (value === undefined || value === null || value === "") return "";
    if (typeof value !== "string" || !wholeLine(value, max)) { complete = false; return exact(typeof value === "string" ? value : JSON.stringify(value), max); }
    return value;
  };
  const lines = (value: unknown): string[] => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > maxPlanWords) complete = false;
    return list(value).slice(0, maxPlanWords).map(item => line(item) || (complete = false, "\ufffd"));
  };
  const span = (value: unknown): number => amount(value) ? value / 1e6 : 0;
  const limits = record(raw.limits), by = record(raw.started_by), other: PlanOther[] = [];
  for (const [name, value] of Object.entries(raw)) {
    if (planKnown.includes(name) || other.length >= 32) continue;
    other.push({name: exact(name, 64), value: exact(JSON.stringify(value) ?? "", 300)});
  }
  const out: Plan = {
    harness: line(raw.harness, 64), name: line(raw.harness_name, 64), version: line(raw.version, 64), command: line(raw.command), path: line(raw.path), args: lines(raw.args),
    identity: line(raw.identity, 256), worktree: line(raw.worktree), branch: line(raw.branch, 256), startedBy: line(by?.kind, 32), surface: line(by?.surface, 32), client: line(by?.client, 64),
    ceiling: line(raw.ceiling, 32), home: line(raw.home, 32), env: lines(raw.env_names), credentials: lines(raw.credential_env), mcp: raw.mcp === true, mcpSkipped: line(raw.mcp_skipped, 64),
    maxRunning: count(limits?.max_running), maxDuration: span(limits?.max_duration), idle: span(limits?.idle_timeout), ask: span(limits?.ask_timeout),
    files: lines(raw.control_files), prompt: text(raw.prompt).slice(0, 8192), detached: raw.detached === true,
    resumes: raw.resumes === undefined || raw.resumes === null ? "" : exact(JSON.stringify(raw.resumes), 600), other, complete: false
  };
  // Without the program there is nothing to decide on.
  out.complete = complete && Boolean(out.path);
  return out;
}
/** The readers, as the tests and the other AI views name them. */
export const read = {state, manifest, draft, candidate, issue, route, plan};
