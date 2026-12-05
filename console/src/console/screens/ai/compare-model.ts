// The compares the AI sessions page shows: AIState.Compares in
// internal/webui/projection_ai_state.go, read defensively into typed
// values. Pure logic without DOM (docs/design/ui/ai-compare.md).
import { bytes, count, exact, list, pick, record, shown, text, time } from "../../text/untrusted";
import { plainCode, sessionForm, sessionStates as allSessionStates, stateView as sessionView, type Tone } from "./model";
import { failureText, gitFailure, named } from "./delegate-model";

const testCodeNames = ["passed", "failed", "timeout", "refused"] as const;
export type TestCode = typeof testCodeNames[number] | "unknown";
export type CompareState = typeof compareStates[number] | "unknown";
export type RunState = typeof runStates[number] | "unknown";
export interface CompareView { label: string; tone: Tone; live: boolean; detail: string }
export interface UnifiedRow { op: "meta" | "hunk" | "add" | "remove" | "same"; text: string }
/** The rows of a unified diff; left is how many lines the page left out. */
export type UnifiedRows = UnifiedRow[] & { left: number };
export interface Run {
  harness: string; name: string; session: string; worktree: string; branch: string; state: RunState; code: string; diffCode: string; asks: number; unasked: number;
  files: string[]; moreFiles: number; stat: string; rows: UnifiedRows; diffBytes: number; shownBytes: number; added: number; removed: number;
  /** cut: Agentflow shows less than the whole diff. clipped: this page shows less than it received. */
  cut: boolean; clipped: boolean; test: TestCode | ""; output: string; outputClipped: boolean;
  view: CompareView; waits: number;
  /** Why the run has no list of changed files: "" when Agentflow listed them. */
  unlisted: "" | "git" | "start" | "unread";
}
export interface Compare {
  id: string; base: string; branch: string; state: CompareState; code: string; startedBy: "person" | "agent" | ""; created: number; ended: number;
  tests: typeof testStates[number] | ""; runs: Run[]; moreRuns: number; view: CompareView; waiting: number; acted: number;
}
export interface ComparesState { items: Compare[]; offers: boolean; full: boolean }

const code = (value: unknown): string => plainCode.test(text(value)) ? text(value) : "";

export const compareForm = /^aic_[0-9a-f]{16}$/;
// invalid: Agentflow refused the compare's record. Its state carries the ID and a code only, and no run.
export const compareStates = ["creating", "running", "ended", "testing", "done", "failed", "cancelled", "invalid"] as const;
const invalidCodes: Record<string, string> = {
  record_changed: "Its record names a worktree, a branch or a harness that is not this compare's own.",
  outside_worktree_root: "Its record names a worktree outside the folder where Agentflow puts this repository's compares, for example after your worktree folder setting changed. Set worktree.root back to what it was, or remove the worktrees and their branches yourself with git. Agentflow keeps them until you do."
};
const sessionStates = ["starting", "initializing", "creating", "running", "waiting", "cancelling", "ended"] as const;
export const runStates = [...sessionStates, "failed", "cancelled"] as const;
export const testStates = ["done", "testing", "not_run: needs_person", "not_run: no_test_command"] as const;
export const testCodes: Record<TestCode, readonly [string, Tone]> = {passed: ["Passed", "ok"], failed: ["Failed", "bad"], timeout: ["Timed out", "warn"], refused: ["Refused", "warn"], unknown: ["Unknown result", "neutral"]};
// Bounds on what the page draws. aicompare has its own: 4 runs, and 64 KiB
// of each diff and each test output in this state.
export const maxCompares = 20, maxRuns = 8, maxFiles = 200, maxDiff = 70000, maxDiffRows = 6000, maxOutput = 70000, maxStat = 16384;

export const size = (n: number): string => n < 1024 ? n + (n === 1 ? " byte" : " bytes") : (n / 1024).toFixed(1) + " KiB";

// The rows of a unified diff, as git wrote it. op is what the row is:
// meta (a file's header lines), hunk (an @@ line), add, remove or same.
// The text keeps its first character, so "+" and "-" say what the colour
// repeats. rows.left is how many lines the page left out.
export function diffRows(value: string, limit = maxDiffRows): UnifiedRows {
  const lines = value === "" ? [] : value.replace(/\n$/, "").split("\n");
  const rows: UnifiedRows = Object.assign([], {left: 0});
  let inHunk = false;
  for (const line of lines.slice(0, limit)) {
    let op: UnifiedRow["op"] = "meta";
    if (line.startsWith("diff --git ")) inHunk = false;
    else if (line.startsWith("@@")) { inHunk = true; op = "hunk"; }
    else if (inHunk) op = line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : line.startsWith("\\") ? "meta" : "same";
    rows.push({op, text: line});
  }
  rows.left = Math.max(0, lines.length - limit);
  return rows;
}

// One tag per run. A run is a session of its own.
export function runView(run: Pick<Run, "state" | "code" | "asks" | "diffCode">): CompareView {
  const code = run.code ? " Reason code " + run.code + "." : "";
  if (run.state === "failed") return {label: "Failed", tone: "bad", live: false, detail: "This run did not start. " + failureText(run.code, "this repository")};
  if (run.state === "cancelled") return {label: "Cancelled", tone: "neutral", live: false, detail: "This run was cancelled."};
  if (run.state === "unknown") return {label: "Unknown state", tone: "neutral", live: false, detail: "This console does not know this run state. Update Agentflow." + code};
  const view = sessionView({state: pick(run.state, allSessionStates, "unknown"), code: run.code, turns: 0, queued: 0});
  // asks counts the run's waiting requests; a daemon that sends none says it with the state alone.
  if (run.state === "waiting" || (view.live && run.asks > 0)) return {label: "Waiting for you", tone: "warn", live: true, detail: "The agent asked for permission and waits for an answer."};
  // A run whose diff git refused has no diff: Agentflow ran no git command to read one. diff_code carries
  // the refusal; code stays the session's end code. An older daemon sent the refusal as code.
  const refusal = run.diffCode || (gitFailure(run.code, "") ? run.code : "");
  if (run.state === "ended" && refusal) return {label: "No diff kept", tone: "warn", live: false, detail: "The session ended, and Agentflow kept no diff. " + failureText(refusal, "this repository")};
  return {label: view.label, tone: view.tone, live: view.live, detail: view.detail};
}

// The runs of a compare that kept no diff or did not end well. A compare with one never reads as a success.
const troubled = (item: Pick<Compare, "runs">): number => (item.runs || []).filter(run => run.view.label === "No diff kept" || run.view.tone === "bad").length;
const troubleText = (n: number): string => n === 1 ? "1 run kept no diff or did not end well: its card says why." : n + " runs kept no diff or did not end well: their cards say why.";

// The runs whose harness made tool calls with its own tools that Agentflow's checks would not have allowed without asking.
// A compare with one never reads as a success either.
export const unaskedRuns = (item: Pick<Compare, "runs">): Run[] => (item.runs || []).filter(run => run.unasked > 0);
export const unaskedText = (runs: readonly Run[]): string => runs.length === 1 ? (runs[0]?.name || "1 run's harness") + " acted without asking Agentflow first." : "The harnesses of " + runs.length + " runs acted without asking Agentflow first.";

// One tag per compare. Its runs are read first.
export function stateView(item: Pick<Compare, "state" | "code" | "runs">): CompareView {
  const code = item.code ? " Reason code " + item.code + "." : "";
  switch (item.state) {
  case "creating": return {label: "Creating", tone: "info", live: true, detail: "Agentflow is creating a worktree for each harness and starting the sessions."};
  case "running": return {label: "Running", tone: "info", live: true, detail: "Each harness works on the same prompt in its own worktree. A run's diff appears when its session ends."};
  case "ended": {
    const short = troubled(item), acted = unaskedRuns(item);
    return {label: "Runs ended", tone: short || acted.length ? "warn" : "ok", live: false, detail: "Every run has ended. Read the diffs side by side. Nothing was merged, and tests have not run." + (short ? " " + troubleText(short) : "") + (acted.length ? " " + unaskedText(acted) : "")};
  }
  case "testing": return {label: "Testing", tone: "info", live: true, detail: "Every run has ended, and the test command is running in each worktree in turn."};
  case "done": {
    const short = troubled(item), runs = item.runs || [], acted = unaskedRuns(item);
    const without = acted.length ? " " + unaskedText(acted) : "";
    const failed = runs.filter(run => run.test && run.test !== "passed").length, untested = runs.filter(run => !run.test).length;
    const detail = "Every run has ended and the tests have run. Each run shows its result beside its diff. Nothing was merged.";
    if (failed) return {label: "Tests failed", tone: "bad", live: false, detail: detail + " The tests did not pass in " + failed + " of " + runs.length + " runs." + (short ? " " + troubleText(short) : "") + without};
    if (short || untested || acted.length) return {label: "Done", tone: "warn", live: false, detail: detail + (untested ? " " + untested + " of " + runs.length + " runs have no test result." : "") + (short ? " " + troubleText(short) : "") + without};
    return {label: "Done", tone: "ok", live: false, detail};
  }
  case "failed": return {label: "Failed", tone: "bad", live: false, detail: "Agentflow could not create a worktree or start a session, so it started nothing more. " + (item.code ? failureText(item.code, "this repository") + " " : "") + "Nothing is undone: what was created is kept."};
  case "cancelled": return {label: "Cancelled", tone: "neutral", live: false, detail: "The compare was cancelled. Its worktrees and branches are kept."};
  // The code is always named: it is what the terminal prints for this compare too.
  case "invalid": return {label: "Invalid record", tone: "bad", live: false, detail: "Agentflow refused this compare's record, so it shows no runs and will not cancel, test or discard it. "
    + (invalidCodes[item.code] ? invalidCodes[item.code] + " " : "") + (item.code ? "Reason code " + item.code + "." : "The reason code cannot be shown.")};
  default: return {label: "Unknown state", tone: "neutral", live: false, detail: "This console does not know this compare state. Update Agentflow." + code};
  }
}
// Cancel stops the runs; tests run in a terminal and stop there.
export const cancellable = (item: Pick<Compare, "state">): boolean => item.state === "creating" || item.state === "running";

export function run(value: unknown): Run | null {
  const raw = record(value);
  const harness = named(raw?.harness, 64);
  if (!raw || !harness) return null;
  const diff = text(raw.diff), output = text(raw.test_output), paths = list(raw.files).filter(path => typeof path === "string" && path !== "");
  const rows = diffRows(diff.slice(0, maxDiff));
  const item: Run = {
    harness, name: named(raw.harness_name, 64) || harness, session: sessionForm.test(text(raw.session)) ? text(raw.session) : "",
    worktree: shown(raw.worktree, 1024), branch: shown(raw.branch, 256), state: pick(raw.state, runStates, "unknown"), code: code(raw.code),
    diffCode: code(raw.diff_code), asks: count(raw.asks),
    // The tool calls the harness made with its own tools that Agentflow's checks would not have allowed without asking.
    // They include commands and fetches, so the diff need not show them. Anything but a whole number above 0 reads as none.
    unasked: count(raw.unasked),
    files: paths.slice(0, maxFiles).map(path => exact(path, 1024)), moreFiles: Math.max(0, paths.length - maxFiles),
    stat: text(raw.diffstat).slice(0, maxStat), rows, diffBytes: bytes(diff), shownBytes: bytes(rows.map(row => row.text).join("\n")),
    added: rows.filter(row => row.op === "add").length, removed: rows.filter(row => row.op === "remove").length,
    // cut: Agentflow shows less than the whole diff. clipped: this page shows less than it received.
    cut: raw.cut === true, clipped: diff.length > maxDiff || rows.left > 0,
    test: pick(raw.test_code, testCodeNames, raw.test_code ? "unknown" : ""),
    // Test output is a tail, so the page keeps its end.
    output: output.slice(-maxOutput), outputClipped: output.length > maxOutput,
    view: {label: "", tone: "neutral", live: false, detail: ""}, waits: 0, unlisted: ""
  };
  item.view = runView(item);
  // The requests this run waits on: the projection's count, and never none while the run says it waits.
  item.waits = item.view.live ? Math.max(item.asks, item.state === "waiting" ? 1 : 0) : 0;
  // Why the run has no list of changed files: "" when Agentflow listed them (an empty list then means no change),
  // "git" when git refused the listing, "start" when the run did not start, "unread" when Agentflow says only
  // that it did not list them. files_listed says it; an older daemon sends none, and the reason is read from the codes.
  const refused = item.view.label === "No diff kept";
  if (paths.length) item.unlisted = "";
  else if (typeof raw.files_listed === "boolean") item.unlisted = raw.files_listed ? "" : refused ? "git" : item.state === "failed" ? "start" : "unread";
  else item.unlisted = item.state === "failed" ? "start" : refused ? "git" : "";
  return item;
}

export function compare(value: unknown): Compare | null {
  const raw = record(value);
  const id = text(raw?.id);
  if (!raw || !compareForm.test(id)) return null;
  const runs: Run[] = [], seen = new Set<string>();
  for (const entry of list(raw.runs)) {
    const next = run(entry);
    if (next && !seen.has(next.harness) && runs.length < maxRuns) { seen.add(next.harness); runs.push(next); }
  }
  const item: Compare = {
    id, base: shown(raw.base, 64), branch: shown(raw.branch, 256),
    state: pick(raw.state, compareStates, "unknown"), code: code(raw.code),
    startedBy: pick(raw.started_by, ["person", "agent"]), created: time(raw.created_at), ended: time(raw.ended_at),
    tests: pick(raw.tests, testStates, ""), runs, moreRuns: Math.max(0, list(raw.runs).length - runs.length),
    view: {label: "", tone: "neutral", live: false, detail: ""}, waiting: 0, acted: 0
  };
  item.view = stateView(item);
  item.waiting = item.view.live ? runs.filter(entry => entry.waits > 0).length : 0;
  item.acted = unaskedRuns(item).length;
  return item;
}

// The part of AIState this view shows. offers says whether the daemon
// sends compares at all: an older one does not.
export function state(value: unknown): ComparesState | null {
  const raw = record(value);
  if (!raw) return null;
  // The console sends its newest compares and, after them, every invalid record. An invalid record does not
  // count toward the newest ones, so a full list never hides it; the page keeps at most as many of each.
  const items: Compare[] = [], seen = new Set<string>();
  let valid = 0, invalid = 0;
  for (const entry of list(raw.compares)) {
    const next = compare(entry);
    if (!next || seen.has(next.id)) continue;
    if (next.state === "invalid" ? invalid >= maxCompares : valid >= maxCompares) continue;
    if (next.state === "invalid") invalid++; else valid++;
    seen.add(next.id);
    items.push(next);
  }
  return {items, offers: Array.isArray(raw.compares), full: valid >= maxCompares};
}
/** The readers, as the tests name them. */
export const read = {state, compare, run};
