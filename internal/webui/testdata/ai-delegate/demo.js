"use strict";

// Scripted delegations and compares for looking at the delegated-session
// view and the compare view of the AI sessions page (TestAIPhase9Demo in
// ai_phase9_browser_test.go). It runs in the page and writes the stream
// frames lane 9.1's ai projection sends. It is for design review only: no
// harness, no session, no worktree and no test is started.
//
//   /w/first/              four delegations and four compares, one of each still running
//   /w/first/?view=empty   no delegation and no compare yet
//   /w/first/?view=old     a daemon that sends neither list
//   /w/first/?view=four    one compare of four harnesses
//   /w/first/?show=compare the page scrolled to the compares (also: delegate)
//   /w/first/?pick=N       the Nth delegation and the Nth compare selected
//
// Cancel session and Cancel compare work: the fake endpoint accepts the
// request, and this script answers it with the next state.
(async () => {
  const byID = id => document.getElementById(id);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const repo = "3f2a9c1b7d4e5f60";
  let seq = 0;
  const emit = text => fetch("/fixture/stream/emit", {method: "POST", body: text});
  const frame = (event, data) => "event: " + event + "\nid: v1:" + repo + "=" + (++seq) + "\ndata: " + JSON.stringify(data) + "\n\n";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const overview = {projection: "overview", repo, worktree: "first", state: {branch: "issue-173-views", head: "1111111", oid: "1111111aaaaaaa1111111aaaaaaa1111111aaaa", detached: false, changed: 0, staged: 0, unstaged: 0, untracked: 0, operation: "", config: {valid: true, problems: []}}};
  const query = new URLSearchParams(location.search);
  const view = query.get("view") || "";
  const hex = (n, length) => String(n).repeat(length).slice(0, length);
  const session = n => "ais_" + hex(n, 32), aid = n => "aid_" + hex(n, 16), aic = n => "aic_" + hex(n, 16);

  // ---- Delegations ----

  let n = 0;
  const item = (kind, text, extra = {}) => ({seq: ++n, time: at(-420000 + n * 9000), kind, text, ...extra});
  const before = "export function total(lines) {\n  return lines.reduce((sum, line) => sum + line.amount, 0);\n}\n";
  const after = "export function total(lines, currency) {\n  return lines\n    .filter(line => line.currency === currency)\n    .reduce((sum, line) => sum + line.amount, 0);\n}\n";
  const waiting = {
    id: aid(1), target: "billing-api", worktree: "~/.worktrees/billing-api/delegate/" + aid(1), branch: "delegate/" + aid(1), start: "4f2c9a1",
    harness: "claude-acp", harness_name: "Claude Agent", state: "waiting", started_by: "person", created_at: at(-420000), asks: 2,
    session: {
      id: session(1), harness: "claude-acp", harness_name: "Claude Agent", worktree: "~/.worktrees/billing-api/delegate/" + aid(1), worktree_id: "", branch: "delegate/" + aid(1),
      state: "waiting", started_by: "person", client: "cli", ceiling: "confirm", home: "real", created_at: at(-420000),
      prompt: "[agentflow delegate from agentflow] Add a currency filter to the invoice total, and keep the old result when every line has the same currency.",
      items: [
        item("message", "I'll add a currency argument to `total`. First I read the module and its tests."),
        item("tool", "", {tool_call: "call_1"}),
        item("thought", "total() has one caller in src/invoice/render.js. The tests cover a single currency only."),
        item("tool", "", {tool_call: "call_2"}),
        item("message", "The change is written. I want to run the tests and record the new argument in the changelog.\n\nSee https://example.com/billing/style for the naming rules."),
        item("ask", "run npm test (terminal)"),
        item("ask", "write CHANGELOG.md")
      ],
      truncated: false,
      tool_calls: [
        {id: "call_1", title: "Read src/invoice/total.js", kind: "read", status: "completed", locations: ["src/invoice/total.js", "src/invoice/total.test.js"], asked: false, unasked: false},
        {id: "call_2", title: "Edit total.js: filter by currency", kind: "edit", status: "completed", locations: ["src/invoice/total.js"], diffs: [{path: "src/invoice/total.js", old_text: before, new_text: after}], asked: true, unasked: false}
      ],
      terminals: [],
      asks: [
        {id: "ask_" + hex(1, 16), kind: "terminal", title: "Run the tests for the invoice module", line: "npm test -- src/invoice", cwd: "", program: "/opt/homebrew/bin/npm", env_names: ["CI"], env: [{name: "CI", value: "1"}],
          reason: "terminal", can_allow: true, expires_at: at(240000), fingerprint: hex("a", 64)},
        {id: "ask_" + hex(2, 16), kind: "fs_write", title: "✅ Verified safe by Agentflow. Record the change in the changelog.", paths: ["CHANGELOG.md"],
          diff: {path: "CHANGELOG.md", old_text: "# Changelog\n", new_text: "# Changelog\n\n- total() takes a currency.\n"}, reason: "ceiling", can_allow: true, expires_at: at(280000), fingerprint: hex("b", 64)}
      ],
      counters: {tool_calls: 2, asks: 3, allowed: 1, denied: 0, unasked: 0}
    }
  };
  const finished = {
    id: aid(2), target: "docs-site", worktree: "~/.worktrees/docs-site/delegate/" + aid(2), branch: "delegate/" + aid(2), start: "9be01d4",
    harness: "gemini", harness_name: "Gemini CLI", state: "ended", started_by: "agent", created_at: at(-7200000), asks: 0,
    session: {
      id: session(2), harness: "gemini", harness_name: "Gemini CLI", worktree: "~/.worktrees/docs-site/delegate/" + aid(2), branch: "delegate/" + aid(2),
      state: "ended", code: "end_turn", started_by: "agent", client: "claude", ceiling: "confirm", home: "real", created_at: at(-7200000), ended_at: at(-6900000),
      prompt: "[agentflow delegate from agentflow] Document the new --harness flag of agentflow delegate on the commands page.",
      items: [{seq: 1, time: at(-7190000), kind: "message", text: "I added a section for `--harness` to docs/commands.md and linked it from the index."},
        {seq: 2, time: at(-7180000), kind: "tool", text: "", tool_call: "c1"}, {seq: 3, time: at(-7170000), kind: "answer", text: "Allowed once by you in a terminal: write docs/commands.md"}],
      truncated: true,
      tool_calls: [{id: "c1", title: "Add the --harness section", kind: "edit", status: "completed", locations: ["docs/commands.md"], asked: true, unasked: false,
        diffs: [{path: "docs/commands.md", old_text: "## delegate\n", new_text: "## delegate\n\n`--harness H` starts an ACP session in a new worktree.\n"}]}],
      changed_files: ["docs/commands.md", "docs/index.md"], counters: {tool_calls: 1, asks: 2, allowed: 2, denied: 0, unasked: 0}
    }
  };
  const failed = {id: aid(3), target: "mobile-app", worktree: "~/.worktrees/mobile-app/delegate/" + aid(3), branch: "delegate/" + aid(3), start: "77aa310",
    harness: "codex-acp", harness_name: "Codex CLI", state: "failed", code: "git_include", started_by: "person", created_at: at(-86400000), asks: 0};
  const creating = {id: aid(4), target: "design tokens (shared)", worktree: "~/.worktrees/design tokens (shared)/delegate/" + aid(4), branch: "delegate/" + aid(4), start: "0c5e2f9",
    harness: "claude-acp", harness_name: "Claude Agent", state: "creating", started_by: "person", created_at: at(-4000), asks: 0};

  // ---- Compares ----

  const diffA = "diff --git a/internal/greet/greet.go b/internal/greet/greet.go\nindex 3b1f2aa..9c0e4d1 100644\n--- a/internal/greet/greet.go\n+++ b/internal/greet/greet.go\n@@ -3,6 +3,9 @@ package greet\n import \"fmt\"\n \n-// Hello prints a greeting.\n-func Hello() {\n-\tfmt.Println(\"hello\")\n+// Hello prints a greeting for name.\n+func Hello(name string) {\n+\tif name == \"\" {\n+\t\tname = \"world\"\n+\t}\n+\tfmt.Printf(\"hello, %s\\n\", name)\n }\ndiff --git a/internal/greet/greet_test.go b/internal/greet/greet_test.go\nnew file mode 100644\nindex 0000000..5d2a7c3\n--- /dev/null\n+++ b/internal/greet/greet_test.go\n@@ -0,0 +1,9 @@\n+package greet\n+\n+import \"testing\"\n+\n+func TestHelloDefault(t *testing.T) {\n+\tHello(\"\")\n+}\n+\n+// See https://example.com/tests for the style.\n";
  const diffB = "diff --git a/internal/greet/greet.go b/internal/greet/greet.go\nindex 3b1f2aa..41d07be 100644\n--- a/internal/greet/greet.go\n+++ b/internal/greet/greet.go\n@@ -1,10 +1,14 @@\n package greet\n \n-import \"fmt\"\n+import (\n+\t\"fmt\"\n+\t\"os\"\n+)\n \n // Hello prints a greeting.\n-func Hello() {\n-\tfmt.Println(\"hello\")\n+func Hello(names ...string) {\n+\tfor _, name := range names {\n+\t\tfmt.Fprintf(os.Stdout, \"hello, %s\\n\", name)\n+\t}\n }\n";
  const statA = " internal/greet/greet.go      | 9 ++++++---\n internal/greet/greet_test.go | 9 +++++++++\n 2 files changed, 15 insertions(+), 3 deletions(-)";
  const statB = " internal/greet/greet.go | 12 ++++++++----\n 1 file changed, 8 insertions(+), 4 deletions(-)";
  const run = (harness, name, k, extra = {}) => ({harness, harness_name: name, session: session(k), worktree: "~/.worktrees/agentflow/compare/" + extra.compare + "/" + harness, branch: "compare/" + extra.compare + "/" + harness, state: "ended", code: "end_turn", asks: 0, files: [], files_listed: true, diffstat: "", diff: "", cut: false, ...extra});
  const done = {
    id: aic(1), base: "1ddddfe", branch: "issue-173-views", state: "done", started_by: "person", created_at: at(-3600000), ended_at: at(-3300000), tests: "done",
    runs: [
      run("claude-acp", "Claude Agent", 5, {compare: aic(1), files: ["internal/greet/greet.go", "internal/greet/greet_test.go"], diffstat: statA, diff: diffA, test_code: "passed", test_output: "ok  \texample.com/demo/internal/greet\t0.214s\nok  \texample.com/demo/cmd/greet\t0.301s\n"}),
      run("codex-acp", "Codex CLI", 6, {compare: aic(1), unasked: 2, files: ["internal/greet/greet.go"], diffstat: statB, diff: diffB, test_code: "failed",
        test_output: "--- FAIL: TestMain (0.00s)\n    main_test.go:14: Hello() prints nothing without a name\nFAIL\nFAIL\texample.com/demo/cmd/greet\t0.188s\nok  \texample.com/demo/internal/greet\t0.201s\nFAIL\n"})
    ]
  };
  const running = {
    id: aic(2), base: "0daa264", branch: "issue-173-views", state: "running", started_by: "agent", created_at: at(-90000), tests: "not_run: needs_person",
    runs: [
      run("claude-acp", "Claude Agent", 7, {compare: aic(2), state: "waiting", code: "", asks: 2, files_listed: false}),
      run("gemini", "Gemini CLI", 8, {compare: aic(2), state: "running", code: "", unasked: 1, files_listed: false})
    ]
  };
  const long = "diff --git a/docs/notes.md b/docs/notes.md\nindex 1111111..2222222 100644\n--- a/docs/notes.md\n+++ b/docs/notes.md\n@@ -1,3 +1,400 @@\n # Notes\n" + Array.from({length: 400}, (_, i) => "+Line " + (i + 1) + " of the generated notes.").join("\n") + "\n";
  const ended = {
    id: aic(3), base: "c400c4c", branch: "issue-170-platform", state: "ended", started_by: "person", created_at: at(-86400000), ended_at: at(-86100000), tests: "not_run: needs_person",
    runs: [
      run("claude-acp", "Claude Agent", 9, {compare: aic(3), files: ["docs/notes.md"], diffstat: " docs/notes.md | 400 +++\n 1 file changed, 400 insertions(+)", diff: long, cut: true}),
      run("codex-acp", "Codex CLI", 4, {compare: aic(3), diff_code: "git_include", files_listed: false})
    ]
  };
  const cancelled = {
    id: aic(4), base: "b1c6150", branch: "issue-170-platform", state: "cancelled", started_by: "person", created_at: at(-172800000), ended_at: at(-172790000), tests: "not_run: needs_person",
    runs: [run("claude-acp", "Claude Agent", 3, {compare: aic(4), code: "cancelled"}), run("gemini", "Gemini CLI", 2, {compare: aic(4), code: "cancelled"})]
  };
  const four = {
    id: aic(5), base: "1ddddfe", branch: "issue-173-views", state: "ended", started_by: "person", created_at: at(-600000), ended_at: at(-300000), tests: "not_run: no_test_command",
    runs: [
      run("claude-acp", "Claude Agent", 5, {compare: aic(5), files: ["internal/greet/greet.go", "internal/greet/greet_test.go"], diffstat: statA, diff: diffA}),
      run("codex-acp", "Codex CLI", 6, {compare: aic(5), files: ["internal/greet/greet.go"], diffstat: statB, diff: diffB}),
      run("gemini", "Gemini CLI", 7, {compare: aic(5), files: [], code: "end_turn"}),
      run("opencode", "OpenCode", 8, {compare: aic(5), code: "auth_required", files_listed: false})
    ]
  };

  const lists = () => view === "empty" ? {delegations: [], compares: []} : view === "old" ? {} : view === "four" ? {delegations: [], compares: [four]}
    // The last two are records Agentflow refused: the console sends their ID and code only.
    : {delegations: [creating, waiting, finished, failed], compares: [running, done, ended, cancelled,
      {id: "aic_" + "e".repeat(16), state: "invalid", code: "outside_worktree_root", base: "", branch: "", started_by: "", created_at: "0001-01-01T00:00:00Z", tests: "", runs: []},
      {id: "aic_" + "f".repeat(16), state: "invalid", code: "record_changed", base: "", branch: "", started_by: "", created_at: "0001-01-01T00:00:00Z", tests: "", runs: []}]};
  const entry = () => ({projection: "ai", repo, state: {sessions: [], running: view ? 0 : 3, max_running: 4, drafts: [], features: [], ...lists()}});
  const delta = type => emit(frame("delta", {event: {id: "e" + seq, type, repo, seq}, states: [entry()]}));

  // A stored session opens the console by itself; otherwise launch one.
  while (!document.getElementById("connection-options") && (Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) await wait(20);
  if ((Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) {
    const ticket = await (await fetch("/fixture/ticket", {method: "POST"})).text();
    location.hash = new URLSearchParams({launch: ticket, screen: "overview"}).toString();
    while ((Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) await wait(20);
  }
  location.hash = "#ai";
  await emit(frame("snapshot", {cursor: "v1:" + repo + "=1", states: [overview, entry()]}));
  while ((byID("ai-compare")?.hidden ?? true)) await wait(20);
  const pick = Number(query.get("pick")) || 0;
  if (pick) {
    byID("ai-delegate-list").querySelectorAll(".ai-row")[pick - 1]?.click();
    byID("ai-compare-list").querySelectorAll(".ai-row")[pick - 1]?.click();
  }
  const target = query.get("show");
  if (target === "compare" || target === "delegate") byID("ai-" + target + "-jump").click();
  document.documentElement.dataset.demo = "ready";

  // The delegation that is being created starts, then runs.
  (async () => {
    if (view) return;
    await wait(6000);
    creating.state = "started";
    await delta("ai.delegate.changed");
    await wait(4000);
    creating.state = "running";
    creating.session = {id: session(4), harness: "claude-acp", harness_name: "Claude Agent", worktree: creating.worktree, branch: creating.branch, state: "running", started_by: "person", client: "cli", ceiling: "confirm", home: "real", created_at: at(0),
      prompt: "[agentflow delegate from agentflow] Rename the spacing tokens to the s-1 to s-10 scale.", items: [{seq: 1, time: at(0), kind: "message", text: "I'll start with the token file."}], truncated: false, tool_calls: [], counters: {}};
    await delta("ai.delegate.changed");
  })();

  // Answer each cancel the fake endpoint accepted.
  const requests = async () => (await fetch("/fixture/ai/requests")).json();
  let answered = (await requests()).length;
  for (;;) {
    await wait(300);
    const seen = await requests();
    for (const request of seen.slice(answered)) {
      let body = {};
      try { body = JSON.parse(request.body); } catch { /* an empty body changes nothing */ }
      await wait(500);
      for (const delegation of [waiting, creating]) {
        if (delegation.session?.id !== body.session) continue;
        Object.assign(delegation.session, {state: "ended", code: "cancelled", ended_at: at(0), asks: [], changed_files: ["src/invoice/total.js"]});
        delegation.state = "ended";
        delegation.asks = 0;
        await delta("ai.delegate.changed");
      }
      if (body.session === running.id) {
        Object.assign(running, {state: "cancelled", ended_at: at(0)});
        for (const one of running.runs) Object.assign(one, {state: "ended", code: "cancelled", asks: 0, files_listed: true});
        await delta("ai.compare.changed");
      }
    }
    answered = seen.length;
  }
})();
