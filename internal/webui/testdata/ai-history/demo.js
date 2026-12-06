"use strict";

// Scripted reports, history, usage rows and a timeline for looking at the phase 10B
// views (TestAIPhase10Demo in ai_phase10_browser_test.go). It runs in the
// page and writes the stream frames lanes 10B.3 and 10B.4's projections
// send. It is for design review only; no harness or session is started and
// no session store is read.
//
//   /w/first/              a standup summary, end-of-day notes and a CI triage; kept sessions and drafts of every kind, usage rows in two currencies, a timeline operation with usage
//   /w/first/?view=empty   nothing kept and nothing used
//   /w/first/?view=old     a daemon that sends neither drafts, history nor usage
//   /w/first/?view=timeline  the same as the first, opened on the Overview page, where the Timeline is
(async () => {
  const byID = id => document.getElementById(id);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const repo = "3f2a9c1b7d4e5f60";
  let seq = 0;
  const emit = text => fetch("/fixture/stream/emit", {method: "POST", body: text});
  const frame = (event, data) => "event: " + event + "\nid: v1:" + repo + "=" + (++seq) + "\ndata: " + JSON.stringify(data) + "\n\n";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const hour = 3600000, day = 24 * hour;
  const overview = {projection: "overview", repo, worktree: "first", state: {branch: "issue-208-views", head: "1111111", oid: "1111111aaaaaaa1111111aaaaaaa1111111aaaa", detached: false, changed: 0, staged: 0, unstaged: 0, untracked: 0, operation: "", config: {valid: true, problems: []}}};
  const view = new URLSearchParams(location.search).get("view") || "";
  const id = n => "ais_" + String(n).repeat(32).slice(0, 32);

  const kept = (n, ago, ran, extra = {}) => ({session: id(n), kind: "", harness: "claude-acp", harness_name: "Claude Agent", branch: "issue-208-views", code: "end_turn", started_by: "person", created_at: at(-ago - ran), ended_at: at(-ago),
    changed_files: 0, transcript: true, resumable: false, ...extra});
  const history = [
    kept(1, 20 * 60000, 14 * 60000, {prompt: "Add a History panel to the AI sessions page: filters by kind, harness and end code, and the command that resumes a session.", changed_files: 6, resumable: true, resumes: id(4)}),
    kept(2, 2 * hour, 48000, {kind: "draft", feature: "standup"}),
    kept(3, 3 * hour, 31000, {kind: "draft", feature: "commit"}),
    kept(4, 5 * hour, 41 * 60000, {prompt: "Read docs/design/ui and list the rules a new view has to keep. Do not change any file.", changed_files: 0, resumable: true, resumed_by: id(1), code: "limit_idle"}),
    kept(5, 26 * hour, 9 * 60000, {kind: "compare", harness: "codex-acp", harness_name: "Codex CLI", branch: "compare/usage-table/codex-acp", prompt: "Make the usage table sortable by time.", changed_files: 3}),
    kept(6, 26 * hour, 11 * 60000, {kind: "compare", branch: "compare/usage-table/claude-acp", prompt: "Make the usage table sortable by time.", changed_files: 4}),
    kept(7, 2 * day, 4 * 60000, {kind: "delegate", started_by: "agent", harness: "codex-acp", harness_name: "Codex CLI", branch: "delegate/docs-links", prompt: "Fix the broken links in docs/ai-sessions.md.", code: "auth_required"}),
    kept(8, 3 * day, 95000, {kind: "draft", feature: "ci", harness: "codex-acp", harness_name: "Codex CLI", transcript: false}),
    kept(9, 5 * day, 22 * 60000, {started_by: "agent", prompt: "Rename the store to FileStore everywhere and keep the tests green.", changed_files: 12, transcript: false, code: "cancelled"})
  ];
  const usage = {since: at(-30 * day), sessions: 61, rows: [
    {feature: "run", harness: "claude-acp", harness_name: "Claude Agent", sessions: 14, failed: 2, duration_ms: 5 * hour + 12 * 60000, cost: [{currency: "USD", amount: 18.42, sessions: 12}]},
    {feature: "resume", harness: "claude-acp", harness_name: "Claude Agent", sessions: 3, failed: 0, duration_ms: 47 * 60000, cost: [{currency: "USD", amount: 6.1, sessions: 3}]},
    {feature: "commit", harness: "claude-acp", harness_name: "Claude Agent", sessions: 26, failed: 1, duration_ms: 13 * 60000 + 20000, cost: [{currency: "USD", amount: 0.91, sessions: 26}]},
    {feature: "standup", harness: "claude-acp", harness_name: "Claude Agent", sessions: 9, failed: 0, duration_ms: 6 * 60000 + 5000, cost: [{currency: "USD", amount: 0.3, sessions: 9}]},
    {feature: "compare", harness: "codex-acp", harness_name: "Codex CLI", sessions: 4, failed: 1, duration_ms: 38 * 60000, cost: [{currency: "EUR", amount: 2.75, sessions: 2}]},
    {feature: "ci", harness: "codex-acp", harness_name: "Codex CLI", sessions: 5, failed: 2, duration_ms: 19 * 60000 + 40000}
  ]};
  const session = {id: id(1), harness: "claude-acp", harness_name: "Claude Agent", worktree: "~/wt/agentflow/issue-208", worktree_id: "first", branch: "issue-208-views", state: "ended", code: "end_turn", started_by: "person", client: "cli", home: "real",
    created_at: at(-34 * 60000), ended_at: at(-20 * 60000), prompt: history[0].prompt, items: [{seq: 1, time: at(-34 * 60000), kind: "prompt", text: history[0].prompt}, {seq: 2, time: at(-21 * 60000), kind: "message", text: "The History panel is in place, with its filters and the resume command."}],
    truncated: false, tool_calls: [], counters: {tools: 9, asks: 2, allowed: 2, denied: 0}, turns: 2, queued: 0,
    changed_files: ["internal/webui/testdata/ai-report/ai-report-test.js", ".github/workflows/ci.yml"]};
  // The report drafts: ai.Draft's report, the eod.post candidate and a CI triage's findings.
  const draft = (n, feature, ago, result, extra = {}) => ({session: id(n), feature, harness: "claude-acp", harness_name: "Claude Agent", worktree: "~/wt/agentflow/issue-208", worktree_id: "first", branch: "issue-208-views", state: "ready", started_by: "person",
    created_at: at(-ago - 40000), ended_at: at(-ago), manifest: null, denied: 0, turn: 0, route: {target: "draft", harness: "claude-acp", reason: "A fresh draft session in an empty folder: it cannot change files."},
    draft: {session: id(n), feature, state: "ready", finished: at(-ago), note: "x", candidates: [], ...result}, ...extra});
  const drafts = [
    draft(1, "ci", 22 * 60000, {summary: "Two checks failed on 1111111. The unit tests read a fixture that is not committed, and the lint job runs an older Go than go.mod asks for. I added the fixture and raised the Go version in the workflow.",
      findings: [
        {target: {index: 1, kind: "file", label: "internal/webui/ai_phase10_browser_test.go"}, line: 27, severity: "high", title: "The test reads testdata/ai-report/ai-report-test.js, which is not committed", detail: "go test ./internal/webui fails with: open testdata/ai-report/ai-report-test.js: no such file or directory. The file exists only in the worktree."},
        {target: {index: 2, kind: "file", label: ".github/workflows/ci.yml"}, line: 41, severity: "medium", title: "The lint job pins Go 1.23, and go.mod needs 1.24", detail: "golangci-lint stops before it lints: the module requires a newer Go than the job installs."},
        {severity: "note", title: "The e2e job was skipped, not failed", detail: "It runs only on develop."}]},
      {turn: 2, route: {target: "session", session: id(1), harness: "claude-acp", ceiling: "", reason: "A follow-up turn on the session already running in this worktree."}}),
    draft(2, "standup", 2 * hour, {report: "Yesterday\n- Merged the history backend review notes into the views (#217).\n- Built the History and Usage panels on the AI sessions page; the browser test covers the filters and the resume command.\n\nToday\n- Reports view: standup, end-of-day notes and CI triage.\n- Design review of #223.\n\nBlocked\n- Nothing."}),
    draft(3, "eod", 4 * hour, {candidates: [{operation: "eod.post", tool: "agentflow_eod_post", cli: ["agentflow", "eod", "post", "PLAT-208=History and usage views are in review; the reports view is next.", "PLAT-217=Reviewed the history backend's projection fields."],
      fields: [{name: "note", label: "Note for PLAT-208", value: "History and usage views are in review; the reports view is next."}, {name: "note", label: "Note for PLAT-217", value: "Reviewed the history backend's projection fields."}]}]})
  ];
  const features = [["commit", "Commit message"], ["standup", "Standup summary"], ["eod", "End-of-day notes"], ["ci", "CI failure triage"]].map(([f, label]) => ({id: f, label, harness: "claude-acp", harness_name: "Claude Agent", available: true}));
  const base = {sessions: [], running: 0, max_running: 2, drafts: [], features: [], delegations: [], compares: []};
  // An old daemon sends no drafts, so the Reports view says that it is too old.
  const ai = view === "old" ? {...base, drafts: undefined} : view === "empty" ? {...base, features, history: [], usage: {since: at(-30 * day), sessions: 0, rows: []}} : {...base, sessions: [session], drafts, features, history, usage};
  const step = (n, type, state, ms) => ({event_id: "s" + n, seq: n, type, time: at(ms), state});
  const timeline = {operations: view === "empty" || view === "old" ? [] : [
    {id: "op_0123456789abcdef0123456789abcdef", operation: "ai.run", action: "ai_run", class: "local", client: "cli", worktree: "first", subject: "Start an AI session on Claude Agent", branch: "issue-208-views", state: "applied",
      started: at(-34 * 60000), updated: at(-34 * 60000 + 2000), steps: [step(1, "op.requested", "requested", -34 * 60000), step(2, "op.applied", "applied", -34 * 60000 + 2000)],
      usage: {session: id(1), harness: "claude-acp", code: "end_turn", duration_ms: 14 * 60000, context_used: 86400, context_size: 200000, cost_reported: true, cost_amount: 1.87, cost_currency: "USD"}},
    {id: "op_fedcba9876543210fedcba9876543210", operation: "ai.draft", action: "ai_draft", class: "remote", client: "claude-code", worktree: "first", subject: "Draft a standup summary", branch: "issue-208-views", state: "applied",
      started: at(-2 * hour - 48000), updated: at(-2 * hour - 47000), steps: [step(3, "op.requested", "requested", -2 * hour - 48000), step(4, "op.applied", "applied", -2 * hour - 47000)],
      usage: {session: id(2), harness: "claude-acp", code: "end_turn", duration_ms: 48000, context_used: 5200, context_size: 200000, cost_reported: false}}
  ]};

  // A stored session opens the console by itself; otherwise launch one.
  while (!document.getElementById("connection-options") && (Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) await wait(20);
  if ((Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) {
    const ticket = await (await fetch("/fixture/ticket", {method: "POST"})).text();
    location.hash = new URLSearchParams({launch: ticket, screen: "overview"}).toString();
    while ((Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) await wait(20);
  }
  location.hash = view === "timeline" ? "#overview" : "#ai";
  await emit(frame("snapshot", {cursor: "v1:" + repo + "=" + (seq + 1), states: [overview, {projection: "ai", repo, state: ai}, {projection: "timeline", repo, state: timeline}]}));
  document.documentElement.dataset.demo = "ready";
})();
