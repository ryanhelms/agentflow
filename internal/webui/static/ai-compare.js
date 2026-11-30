"use strict";

// The compare view on the AI sessions page (docs/design/ui/ai-compare.md).
// It shows one part of the repository's "ai" state from the event stream:
// AIState.Compares in internal/webui/projection_ai_state.go. A compare runs
// one prompt on two to four harnesses, each in its own new worktree, and the
// view puts their diffs and test results side by side. Every value arrives
// over the stream. The view sends one request, POST api/ai/cancel, and it
// answers with no data.
//
// The view starts no compare, runs no test and removes nothing: it shows the
// terminal commands that do, to copy. Each of those holds only words of
// Agentflow's own and an ID of a fixed form, so nothing in it needs quoting.
//
// Everything a run shows is untrusted: the harness's name, the paths, the
// diff and the test output. It is always set as text, never as markup, and
// no address in it is a link.
//
// The helpers that clean text come from the AI sessions page (options.kit),
// and the shared parts from the delegated-session view (ai-delegate.js).
(function (scope) {
  const compareForm = /^aic_[0-9a-f]{16}$/;
  // invalid: Agentflow refused the compare's record. Its state carries the ID and a code only, and no run.
  const compareStates = ["creating", "running", "ended", "testing", "done", "failed", "cancelled", "invalid"];
  const invalidCodes = {
    record_changed: "Its record names a worktree, a branch or a harness that is not this compare's own.",
<<<<<<< HEAD
    outside_worktree_root: "Its record names a worktree outside the folder where Agentflow puts this repository's compares, for example after your worktree folder setting changed. Set worktree.root back to what it was, or remove the worktrees and their branches yourself with git. Agentflow keeps them until you do."
||||||| 050ca695
  const compareStates = ["creating", "running", "ended", "testing", "done", "failed", "cancelled"];
=======
    outside_worktree_root: "Its record names a worktree outside the folder where Agentflow puts this repository's compares, for example after your worktree folder setting changed."
>>>>>>> origin/develop
  };
  const sessionStates = ["starting", "initializing", "creating", "running", "waiting", "cancelling", "ended"];
  const runStates = [...sessionStates, "failed", "cancelled"];
  const testStates = ["done", "testing", "not_run: needs_person", "not_run: no_test_command"];
  const testCodes = {passed: ["Passed", "ok"], failed: ["Failed", "bad"], timeout: ["Timed out", "warn"], refused: ["Refused", "warn"], unknown: ["Unknown result", "neutral"]};
  // Bounds on what the page draws. aicompare has its own: 4 runs, and 64 KiB
  // of each diff and each test output in this state.
  const maxCompares = 20, maxRuns = 8, maxFiles = 200, maxDiff = 70000, maxDiffRows = 6000, maxOutput = 70000, maxStat = 16384;

  const size = n => n < 1024 ? n + (n === 1 ? " byte" : " bytes") : (n / 1024).toFixed(1) + " KiB";

  // The rows of a unified diff, as git wrote it. op is what the row is:
  // meta (a file's header lines), hunk (an @@ line), add, remove or same.
  // The text keeps its first character, so "+" and "-" say what the colour
  // repeats. rows.left is how many lines the page left out.
  function diffRows(value, limit = maxDiffRows) {
    const lines = value === "" ? [] : value.replace(/\n$/, "").split("\n");
    const rows = [];
    let inHunk = false;
    for (const line of lines.slice(0, limit)) {
      let op = "meta";
      if (line.startsWith("diff --git ")) inHunk = false;
      else if (line.startsWith("@@")) { inHunk = true; op = "hunk"; }
      else if (inHunk) op = line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : line.startsWith("\\") ? "meta" : "same";
      rows.push({op, text: line});
    }
    rows.left = Math.max(0, lines.length - limit);
    return rows;
  }

  // One tag per run. A run is a session of its own.
  function runView(run, k, shared) {
    const failureText = shared.failureText;
    const code = run.code ? " Reason code " + run.code + "." : "";
    if (run.state === "failed") return {label: "Failed", tone: "bad", live: false, detail: "This run did not start. " + failureText(k, run.code, "this repository")};
    if (run.state === "cancelled") return {label: "Cancelled", tone: "neutral", live: false, detail: "This run was cancelled."};
    if (run.state === "unknown") return {label: "Unknown state", tone: "neutral", live: false, detail: "This console does not know this run state. Update Agentflow." + code};
    const view = k.stateView({state: run.state, code: run.code});
    // asks counts the run's waiting requests; a daemon that sends none says it with the state alone.
    if (run.state === "waiting" || (view.live && run.asks > 0)) return {label: "Waiting for you", tone: "warn", live: true, detail: "The agent asked for permission and waits for an answer."};
    // A run whose diff git refused has no diff: Agentflow ran no git command to read one. diff_code carries
    // the refusal; code stays the session's end code. An older daemon sent the refusal as code.
    const refusal = run.diffCode || (shared.gitFailure(run.code, "") ? run.code : "");
    if (run.state === "ended" && refusal) return {label: "No diff kept", tone: "warn", live: false, detail: "The session ended, and Agentflow kept no diff. " + failureText(k, refusal, "this repository")};
    return {label: view.label, tone: view.tone, live: view.live, detail: view.detail};
  }

  // The runs of a compare that kept no diff or did not end well. A compare with one never reads as a success.
  const troubled = item => (item.runs || []).filter(run => run.view.label === "No diff kept" || run.view.tone === "bad").length;
  const troubleText = n => n === 1 ? "1 run kept no diff or did not end well: its card says why." : n + " runs kept no diff or did not end well: their cards say why.";

  // The runs whose harness made tool calls with its own tools that Agentflow's checks would not have allowed without asking.
  // A compare with one never reads as a success either.
  const unaskedRuns = item => (item.runs || []).filter(run => run.unasked > 0);
  const unaskedText = runs => runs.length === 1 ? (runs[0].name || "1 run's harness") + " acted without asking Agentflow first." : "The harnesses of " + runs.length + " runs acted without asking Agentflow first.";

  // One tag per compare. Its runs are read first.
  function stateView(item, k, shared) {
    const failureText = shared.failureText;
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
    case "failed": return {label: "Failed", tone: "bad", live: false, detail: "Agentflow could not create a worktree or start a session, so it started nothing more. " + (item.code ? failureText(k, item.code, "this repository") + " " : "") + "Nothing is undone: what was created is kept."};
    case "cancelled": return {label: "Cancelled", tone: "neutral", live: false, detail: "The compare was cancelled. Its worktrees and branches are kept."};
    // The code is always named: it is what the terminal prints for this compare too.
<<<<<<< HEAD
    case "invalid": return {label: "Invalid record", tone: "bad", live: false, detail: "Agentflow refused this compare's record, so it shows no runs and will not cancel, test or discard it. "
      + (invalidCodes[item.code] ? invalidCodes[item.code] + " " : "") + (item.code ? "Reason code " + item.code + "." : "The reason code cannot be shown.")};
||||||| 050ca695
=======
    case "invalid": return {label: "Invalid record", tone: "bad", live: false, detail: "Agentflow does not accept this compare's record, so nothing acts on it: Agentflow shows no run of it, cancels nothing in it and runs no test for it. "
      + (invalidCodes[item.code] ? invalidCodes[item.code] + " " : "") + (item.code ? "Reason code " + item.code + "." : "No reason code was reported.")};
>>>>>>> origin/develop
    default: return {label: "Unknown state", tone: "neutral", live: false, detail: "This console does not know this compare state. Update Agentflow." + code};
    }
  }
  // Cancel stops the runs; tests run in a terminal and stop there.
  const cancellable = item => item.state === "creating" || item.state === "running";

  // The reader. It is defensive: unknown fields are ignored and missing ones
  // read as empty, so the shape can grow. k is the kit of ai-panel.js.
  function reader(k, shared) {
    const {text, list, record, count, time, pick, shown, exact, plainCode, sessionForm} = k;

    function run(raw) {
      raw = record(raw);
      const harness = shared.named(k, raw?.harness, 64);
      if (!raw || !harness) return null;
      const diff = text(raw.diff), output = text(raw.test_output), paths = list(raw.files).filter(path => typeof path === "string" && path !== "");
      const rows = diffRows(diff.slice(0, maxDiff));
      const item = {
        harness, name: shared.named(k, raw.harness_name, 64) || harness, session: sessionForm.test(text(raw.session)) ? raw.session : "",
        worktree: shown(raw.worktree, 1024), branch: shown(raw.branch, 256), state: pick(raw.state, runStates, "unknown"), code: plainCode.test(text(raw.code)) ? raw.code : "",
        diffCode: plainCode.test(text(raw.diff_code)) ? raw.diff_code : "", asks: count(raw.asks),
        // The tool calls the harness made with its own tools that Agentflow's checks would not have allowed without asking.
        // They include commands and fetches, so the diff need not show them. Anything but a whole number above 0 reads as none.
        unasked: count(raw.unasked),
        files: paths.slice(0, maxFiles).map(path => exact(path, 1024)), moreFiles: Math.max(0, paths.length - maxFiles),
        stat: text(raw.diffstat).slice(0, maxStat), rows, diffBytes: k.bytes(diff), shownBytes: k.bytes(rows.map(row => row.text).join("\n")),
        added: rows.filter(row => row.op === "add").length, removed: rows.filter(row => row.op === "remove").length,
        // cut: Agentflow shows less than the whole diff. clipped: this page shows less than it received.
        cut: raw.cut === true, clipped: diff.length > maxDiff || rows.left > 0,
        test: pick(raw.test_code, Object.keys(testCodes), raw.test_code ? "unknown" : ""),
        // Test output is a tail, so the page keeps its end.
        output: output.slice(-maxOutput), outputClipped: output.length > maxOutput
      };
      item.view = runView(item, k, shared);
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

    function compare(raw) {
      raw = record(raw);
      const id = text(raw?.id);
      if (!raw || !compareForm.test(id)) return null;
      const runs = [], seen = new Set();
      for (const entry of list(raw.runs)) {
        const next = run(entry);
        if (next && !seen.has(next.harness) && runs.length < maxRuns) { seen.add(next.harness); runs.push(next); }
      }
      const item = {
        id, base: shown(raw.base, 64), branch: shown(raw.branch, 256),
        state: pick(raw.state, compareStates, "unknown"), code: plainCode.test(text(raw.code)) ? raw.code : "",
        startedBy: pick(raw.started_by, ["person", "agent"]), created: time(raw.created_at), ended: time(raw.ended_at),
        tests: pick(raw.tests, testStates, ""), runs, moreRuns: Math.max(0, list(raw.runs).length - runs.length)
      };
      item.view = stateView(item, k, shared);
      item.waiting = item.view.live ? runs.filter(entry => entry.waits > 0).length : 0;
      item.acted = unaskedRuns(item).length;
      return item;
    }

    // The part of AIState this view shows. offers says whether the daemon
    // sends compares at all: an older one does not.
    function state(raw) {
      raw = record(raw);
      if (!raw) return null;
      const items = [], seen = new Set();
      for (const entry of list(raw.compares)) {
        const next = compare(entry);
        if (next && !seen.has(next.id) && items.length < maxCompares) { seen.add(next.id); items.push(next); }
      }
      return {items, offers: Array.isArray(raw.compares), full: list(raw.compares).length >= maxCompares};
    }
    return {state, compare, run};
  }

  // options: those of AgentflowAI.createAI ({root, announce, request,
  // settingsRoute, copy}) and kit, the helpers of ai-panel.js. root holds
  // the markup of index.html.
  function createCompare(options) {
    const k = options.kit;
    const {plural, number, block, clock, element, stateTag, setTag, put, term, now, open} = k;
    const shared = scope.AgentflowAIDelegate;
    const draw = shared.tools(options);
    const read = reader(k, shared);
    const find = id => options.root.querySelector("#" + id);
    const cards = new Map(); // harness ID -> its card: {node, head, meta, files, diff, test}
    let current = null, live = {state: "connecting"}, selected = "", shownItem = "";
    const told = new Map(); // compare ID -> the waiting runs already announced

    const item = () => current?.items.find(entry => entry.id === selected) || null;
    const offline = () => live.state === "offline";
    const settings = () => options.settingsRoute ? options.settingsRoute("ai") : "#settings?group=ai";
    const title = entry => entry.state === "invalid" ? "Compare with an invalid record" : "Compare of " + plural(entry.runs.length, "harness", "harnesses");

    // ---- The parts of the selected compare, built once ----

    // The compare's ID beside its title and in its row: two compares of the same harnesses are told apart by it,
    // and it is the ID the terminal commands take.
    const itemID = element("code", "", "ai-compare-id");
    find("ai-compare-item-title").append(" ", itemID);
    const lost = element("p", "Live updates are offline, so this compare may have moved on.", "ai-ask-offline");
    const cancel = draw.canceller({
      id: "ai-compare-cancel", open: "Cancel compare", keep: "Keep it running", yes: "Cancel the compare",
      question: "Cancel this compare? Every run that still runs stops, and requests that wait are rejected. Files the runs already changed stay as they are, and so do the worktrees and their branches.",
      sending: "Asking the runs to stop…", sent: "Cancel sent. The runs stop within a few seconds.",
      focus: () => find("ai-compare-item-title").focus({preventScroll: true})
    });
    // The table scrolls sideways at narrow widths, so its box takes focus for the keyboard.
    const glance = element("div", "", "ai-compare-glance");
    glance.tabIndex = 0;
    glance.setAttribute("role", "group");
    glance.setAttribute("aria-label", "The runs at a glance");
    // Runs that wait are said at the top of the compare, not only on their cards.
    const waits = element("p", "", "ai-ask-warn ai-compare-waits");
    // Runs whose harness acted without asking are said at the top too: the tests are offered above the cards.
    const unasked = element("p", "", "ai-ask-warn ai-compare-unasked");
    const tests = element("section", "", "ai-compare-tests");
    tests.setAttribute("aria-labelledby", "ai-compare-tests-title");
    const side = element("section", "", "ai-part ai-compare-side");
    side.setAttribute("aria-labelledby", "ai-compare-runs-title");
    const sideTitle = element("h4", "The runs, side by side");
    sideTitle.id = "ai-compare-runs-title";
    const runs = element("ul", "", "ai-compare-runs");
    runs.setAttribute("aria-labelledby", "ai-compare-runs-title");
    side.append(sideTitle, element("p", "A harness's name, the paths, a diff and test output are text from the harness, the model and the repository, shown as plain text. Agentflow did not check them, and no address in them is a link.", "muted ai-hint"), runs);
    const facts = element("dl", "", "ai-facts");
    const keep = element("section", "", "ai-part");
    keep.setAttribute("aria-labelledby", "ai-compare-keep-title");
    const keepTitle = element("h4", "The worktrees are kept");
    keepTitle.id = "ai-compare-keep-title";
    const keepBody = element("div");
    keep.append(keepTitle, keepBody);
    find("ai-compare-item-body").append(lost, cancel.box, waits, unasked, tests, glance, side, facts, keep);

    // ---- The list ----

    function startedText(entry) {
      const who = entry.startedBy === "agent" ? "Started by an agent" : entry.startedBy === "person" ? "Started by you" : "Started";
      return who + (entry.created ? " at " + clock(entry.created, now()) : "");
    }
    function buildRow(entry) {
      const row = element("li");
      const button = draw.button("", "ai-row");
      button.dataset.compare = entry.id;
      const head = element("span", "", "ai-row-head");
      head.append(element("strong", title(entry), "ai-row-name"), stateTag(entry.view.label, entry.view.tone));
      button.append(head);
      if (entry.waiting) button.append(element("span", plural(entry.waiting, "run waits", "runs wait") + " for your answer", "ai-row-asks"));
      if (entry.acted) button.append(element("span", plural(entry.acted, "run") + " acted without asking", "ai-row-asks ai-row-unasked"));
      // An invalid record gives no start and no runs to name.
      if (entry.state !== "invalid") button.append(element("span", startedText(entry), "ai-row-start"), element("span", entry.runs.map(run => run.name).join(", "), "ai-row-path"));
      button.append(element("code", entry.id, "ai-row-branch ai-compare-row-id"));
      if (entry.branch) button.append(element("code", entry.branch, "ai-row-branch"));
      if (entry.id === selected) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => select(entry.id, true));
      row.append(button);
      return row;
    }
    function renderList() {
      const target = find("ai-compare-list");
      const focused = target.contains(document.activeElement) ? document.activeElement.dataset?.compare : "";
      const signature = JSON.stringify(current.items.map(entry => [entry.id, entry.view.label, entry.view.tone, entry.waiting, entry.acted, entry.startedBy, entry.created, entry.branch, entry.runs.map(run => run.name), entry.id === selected]));
      if (draw.refill(target, signature, () => current.items.map(buildRow))) {
        (target.querySelector('.ai-row[data-compare="' + focused + '"]') || find("ai-compare-title")).focus({preventScroll: true});
      }
    }
    function select(id, byReader) {
      if (!current?.items.some(entry => entry.id === id)) return;
      selected = id;
      render();
      if (byReader) {
        find("ai-compare-item-title").focus({preventScroll: true});
        find("ai-compare-item").scrollIntoView({block: "nearest"});
      }
    }

    // ---- Tests ----

    const testEffect = "It shows the test command from your own settings and asks y/N. Then it runs that command in each worktree, without a shell. The command runs code a model wrote, with your rights and without a sandbox. This page runs nothing.";
    function buildTests(entry) {
      const heading = element("h4", "Tests");
      heading.id = "ai-compare-tests-title";
      const out = [heading];
      const command = () => draw.offer("", "agentflow ai compare test " + entry.id, "Command that runs the tests", testEffect);
      if (entry.state === "testing" || entry.tests === "testing") {
        out.push(element("p", "The tests are running in the terminal that started them, one worktree after the other. To stop them, press Ctrl-C there. Each result appears beside its run's diff.", "ai-delegate-step"));
      } else if (entry.state === "done" || entry.tests === "done") {
        const [passed, failed] = [entry.runs.filter(run => run.test === "passed").length, entry.runs.filter(run => run.test && run.test !== "passed").length];
        out.push(element("p", "The tests ran: " + passed + " passed, " + failed + " did not. Each result is beside its run's diff.", "ai-delegate-step"));
      } else if (entry.state === "ended" && entry.tests === "not_run: no_test_command") {
        const set = element("p", "", "ai-delegate-step");
        const link = element("a", "Open the AI settings");
        link.href = settings();
        set.append("Tests have not run: no test command is set. Agentflow takes it only from your own settings, never from the repository. Set “Test command for compares” (", element("code", "ai.compare.test_command"), "): ", link, ". Then run this in a terminal in this repository:");
        out.push(set, ...command());
      } else if (entry.state === "ended") {
        out.push(element("p", "Tests have not run. Only you can run them, in a terminal in this repository:", "ai-delegate-step"), ...command());
      } else if (entry.view.live) {
        out.push(element("p", "Tests run only after every run has ended, and only when you start them in a terminal.", "ai-delegate-step"));
      } else {
        out.push(element("p", "Tests have not run.", "ai-delegate-step"));
      }
      return out;
    }

    // ---- The runs at a glance ----

    const testLabel = (entry, run) => run.test ? testCodes[run.test][0] : entry.state === "testing" ? "Not yet" : "Not run";
    function buildGlance(entry) {
      const table = element("table", "", "ai-compare-table");
      table.append(element("caption", "The runs at a glance"));
      const head = table.createTHead().insertRow();
      // "Asked first" says which run's harness acted with its own tools without asking Agentflow (phase 11 P9.6).
      for (const name of ["Harness", "Run", "Asked first", "Changed files", "Lines in the diff", "Tests"]) {
        const cell = element("th", name);
        cell.scope = "col";
        head.append(cell);
      }
      const body = table.createTBody();
      for (const run of entry.runs) {
        const row = body.insertRow();
        const name = element("th", run.name);
        name.scope = "row";
        const partial = run.cut || run.clipped ? ", in the part shown" : "";
        const asked = element("td", run.unasked ? "No: " + plural(run.unasked, "tool call") + " without asking" : run.view.live ? "Yes, so far" : "Yes", run.unasked ? "ai-compare-unasked" : "");
        row.append(name, element("td", run.view.label), asked, element("td", run.view.live ? "Not yet" : run.unlisted ? "Not listed" : number(run.files.length + run.moreFiles)),
          element("td", run.view.live ? "Not yet" : run.rows.length ? "+" + number(run.added) + " −" + number(run.removed) + partial : "No diff"), element("td", testLabel(entry, run)));
      }
      const out = [table];
      if (entry.moreRuns) out.push(element("p", "This compare has " + plural(entry.moreRuns, "more run") + " than this page shows.", "ai-ask-fixed"));
      return out;
    }

    // ---- One run ----

    function buildHead(run) {
      const head = element("header", "", "ai-compare-run-head");
      const name = element("h5", run.name, "ai-compare-run-name");
      name.dir = "auto"; // a harness name is data: isolated, with its own direction
      // The run's tags stay together at the end of the line, however wide the card is.
      const tags = element("span", "", "ai-compare-run-tags");
      tags.append(stateTag(run.view.label, run.view.tone));
      if (run.unasked) tags.append(stateTag("Ran without asking", "warn", "ai-unasked"));
      head.append(name, tags);
      const out = [head];
      if (run.harness !== run.name) out.push(element("p", "Harness ID " + run.harness, "ai-compare-run-id"));
      out.push(element("p", run.view.detail, "ai-session-detail"));
      // Said before the diff and the tests: Agentflow's checks never saw what the harness did.
      if (run.unasked) {
        const one = run.unasked === 1, stopped = run.code === "unasked";
        out.push(element("p", "The harness " + (run.view.live ? "has made " : "made ") + plural(run.unasked, "tool call") + " with its own tools, and Agentflow's checks would not have allowed " + (one ? "it" : "them") + " without asking. "
          + "Agentflow could not stop " + (one ? "the action itself" : "the actions themselves") + (stopped ? ", and stopped the session afterwards. " : ". ")
          + "This run's diff shows only files in this worktree; what the harness did may be elsewhere. " + (run.session ? "See what it did with the command below" : "Find out what it did") + " before you rely on this run or run its tests.", "ai-warn"));
        if (run.session) out.push(...draw.offer("To see what it did, in a terminal in this repository:", "agentflow ai status " + run.session, "Command that shows the session of " + run.name, ""));
      }
      return out;
    }
    function buildMeta(run) {
      const out = [];
      if (run.waits) {
        out.push(element("p", (run.waits > 1 ? plural(run.waits, "request") + " of this run wait. This page cannot show or answer them." : "This page cannot show or answer this run's request.") + " In a terminal in this repository, this lists every waiting request with the commands that answer it:", "ai-ask-warn"), ...draw.offer("", "agentflow ai status", "Command that lists the waiting requests", ""));
      } else if (run.view.live && run.session) {
        out.push(...draw.offer("To follow this run in a terminal in this repository:", "agentflow ai status " + run.session + " --follow", "Command that follows the run of " + run.name, ""));
      }
      const meta = element("dl", "", "ai-facts ai-compare-run-facts");
      meta.append(term("Worktree", draw.marked(element("code"), run.worktree || "not reported")));
      if (run.branch) meta.append(term("Branch", element("code", run.branch)));
      if (run.session) meta.append(term("Session", element("code", run.session)));
      out.push(meta);
      return out;
    }
    const label = (value, extra = "") => {
      const node = element("p", value, "ai-ask-label");
      if (extra) node.append(" ", element("span", extra, "ai-count"));
      return node;
    };
    function buildFiles(run) {
      const total = run.files.length + run.moreFiles;
      const out = [label("Changed files", run.view.live || run.unlisted ? "" : String(total))];
      if (run.view.live) out.push(element("p", "Listed when the run ends.", "muted"));
      else if (run.unlisted === "git") out.push(element("p", "Not listed: Agentflow ran no git command to read this run's changes.", "muted"));
      else if (run.unlisted === "start") out.push(element("p", "Not listed: this run did not start.", "muted"));
      else if (run.unlisted === "unread") out.push(element("p", "Not listed: Agentflow did not read this run's changes.", "muted"));
      else if (!total) out.push(element("p", "Agentflow found no file that differs from the base commit.", "muted"));
      else {
        const files = element("ul", "", "ai-paths ai-compare-files");
        files.tabIndex = 0;
        files.setAttribute("aria-label", "Files " + run.name + " changed");
        for (const path of run.files) files.appendChild(element("li")).append(draw.marked(element("code"), path));
        out.push(files);
        if (run.moreFiles) out.push(element("p", "and " + plural(run.moreFiles, "more file") + " that this page does not list.", "muted"));
      }
      return out;
    }
    function buildDiff(run) {
      const out = [label("Diff against the base commit", !run.rows.length ? "" : run.clipped ? size(run.shownBytes) + " of " + size(run.diffBytes) + " shown" : size(run.diffBytes) + " shown")];
      if (run.view.live) { out.push(element("p", "Read when the run ends.", "muted")); return out; }
      if (run.stat) out.push(draw.textBox(run.stat, "Summary of the changes by " + run.name, "ai-compare-stat", maxStat));
      if (!run.rows.length) {
        out.push(element("p", run.unlisted === "start" ? "Nothing to show: this run did not start." : run.unlisted === "unread" ? "Nothing to show: Agentflow did not read this run's changes." : run.view.label === "No diff kept" ? "Agentflow kept no diff for this run." : run.files.length ? "Agentflow sent no diff for this run." : "Nothing to show: Agentflow found no changed file.", "muted"));
        return out;
      }
      // What is cut is said before the diff, so it is read first.
      if (run.cut) out.push(element("p", "This diff is cut to fit: it is longer than Agentflow shows. The rest is in the worktree.", "ai-ask-warn ai-compare-cut"));
      if (run.clipped) out.push(element("p", "This page shows the first " + (run.rows.left ? number(run.rows.length) + " lines" : number(maxDiff) + " characters") + " of what it received. The rest is in the worktree.", "ai-ask-warn ai-compare-cut"));
      const pre = element("pre", "", "ai-text ai-diff ai-compare-diff");
      pre.tabIndex = 0;
      pre.setAttribute("role", "group");
      pre.setAttribute("aria-label", "Diff of " + run.name);
      for (const row of run.rows) {
        const line = element("span", "", "ai-diff-row");
        line.dataset.op = row.op;
        draw.marked(line, block(row.text, maxDiff) || " ");
        pre.append(line);
      }
      out.push(pre);
      return out;
    }
    function buildTest(entry, run) {
      const out = [label("Tests")];
      if (!run.test) {
        out.push(element("p", entry.state === "testing" ? "Not run yet in this worktree." : "Not run.", "muted"));
        return out;
      }
      const [name, tone] = testCodes[run.test];
      out.push(stateTag(name, tone, "ai-compare-test"));
      if (run.test === "refused") out.push(element("p", "Agentflow refused to run the test command in this worktree.", "ai-session-detail"));
      if (run.test === "timeout") out.push(element("p", "The test command ran longer than your time limit, so Agentflow stopped it.", "ai-session-detail"));
      if (run.output) {
        out.push(element("p", "The end of the output. Agentflow keeps only the end of a long output" + (run.outputClipped ? ", and this page shows the last " + number(maxOutput) + " characters of it" : "") + ".", "muted ai-hint"),
          draw.textBox(run.output, "Test output of " + run.name, "ai-compare-output", maxOutput + 2));
      } else out.push(element("p", "The test command printed nothing that was kept.", "muted"));
      return out;
    }
    function renderRuns(entry, fresh) {
      if (fresh) { cards.clear(); runs.replaceChildren(); }
      const kept = new Set(entry.runs.map(run => run.harness));
      let held = false;
      for (const [key, card] of cards) {
        if (kept.has(key)) continue;
        held = held || card.node.contains(document.activeElement);
        card.node.remove();
        cards.delete(key);
      }
      let before = null;
      for (const run of entry.runs) {
        let card = cards.get(run.harness);
        if (!card) {
          card = {node: element("li", "", "ai-compare-run")};
          for (const name of ["head", "meta", "files", "diff", "test"]) card.node.append(card[name] = element("div", "", "ai-compare-run-" + name));
          cards.set(run.harness, card);
        }
        card.node.dataset.tone = run.unasked && run.view.tone !== "bad" ? "warn" : run.view.tone;
        held = draw.refill(card.head, JSON.stringify([run.name, run.harness, run.view, run.unasked, run.session, run.code]), () => buildHead(run)) || held;
        held = draw.refill(card.meta, JSON.stringify([run.state, run.view.live, run.waits, run.session, run.worktree, run.branch, run.name]), () => buildMeta(run)) || held;
        held = draw.refill(card.files, JSON.stringify([run.view.live, run.files, run.moreFiles, run.unlisted, run.name]), () => buildFiles(run)) || held;
        held = draw.refill(card.diff, JSON.stringify([run.view.live, run.view.label, run.stat, run.rows, run.rows.left, run.cut, run.clipped, run.diffBytes, run.unlisted, run.name, run.files.length]), () => buildDiff(run)) || held;
        held = draw.refill(card.test, JSON.stringify([entry.state === "testing", run.test, run.output, run.outputClipped, run.name]), () => buildTest(entry, run)) || held;
        const place = before ? before.nextSibling : runs.firstChild;
        if (card.node !== place) runs.insertBefore(card.node, place);
        before = card.node;
      }
      runs.dataset.count = String(Math.min(entry.runs.length, 4));
      return held;
    }

    // ---- The selected compare ----

    function renderItem() {
      const entry = item(), panel = find("ai-compare-item");
      panel.hidden = !entry;
      if (!entry) { shownItem = ""; return; }
      const fresh = shownItem !== entry.id;
      shownItem = entry.id;
      const view = entry.view;
      put(find("ai-compare-item-name"), title(entry));
      put(itemID, entry.id);
      setTag(find("ai-compare-item-state"), view.label, view.tone);
      put(find("ai-compare-item-detail"), view.detail);
      lost.hidden = !(view.live && offline());
      cancel.show({id: entry.id, can: cancellable(entry)});
      const requests = entry.runs.reduce((sum, run) => sum + run.waits, 0);
      put(waits, entry.waiting ? plural(entry.waiting, "run waits", "runs wait") + " for your answer" + (requests > entry.waiting ? " (" + requests + " requests)" : "") + ". " + (entry.waiting === 1 ? "Its card" : "Each one's card") + " below has the command that lists the request." : "");
      waits.hidden = !entry.waiting;
      // What the line asks for fits the state: tests cannot be held back once they run or ran.
      const acted = unaskedRuns(entry), one = acted.length === 1;
      const before = entry.state === "ended" ? "the diffs or run tests" : entry.state === "testing" || entry.state === "done" ? "the diffs or the test results" : "these runs";
      put(unasked, acted.length ? unaskedText(acted) + " " + (one ? "Its card" : "Each one's card") + " below says more. See what " + (one ? "it" : "they") + " did before you rely on " + before + "." : "");
      unasked.hidden = !acted.length;
      let held = draw.refill(tests, JSON.stringify([entry.id, entry.state, entry.tests, view.live, entry.runs.map(run => run.test)]), () => buildTests(entry));
      held = draw.refill(glance, JSON.stringify([entry.id, entry.state, entry.moreRuns, entry.runs.map(run => [run.name, run.view.label, run.view.live, run.unasked, run.files.length + run.moreFiles, run.unlisted, run.added, run.removed, run.rows.length, run.cut, run.clipped, run.test])]), () => buildGlance(entry)) || held;
      side.hidden = !entry.runs.length;
      // An invalid record has no runs, no tests and no start to show: its tag, its sentence and its ID are all there is.
      tests.hidden = glance.hidden = entry.state === "invalid";
      held = renderRuns(entry, fresh) || held;
      held = draw.refill(facts, JSON.stringify([entry.id, entry.base, entry.branch, entry.startedBy, entry.created, entry.ended]), () => {
        if (entry.state === "invalid") return [term("Compare", element("code", entry.id))];
        const out = [term("Compare", element("code", entry.id)), term("Started by", entry.startedBy === "agent" ? "An agent. Agentflow asks you before anything its runs do through it, except reading inside their worktree. A harness can also act with its own tools, which Agentflow cannot stop." : entry.startedBy === "person" ? "You" : "Not reported")];
        if (entry.base) out.push(term("Base commit", element("code", entry.base), " Every run started from it. Changes that were not committed then are not in the runs."));
        if (entry.branch) out.push(term("Branch", element("code", entry.branch)));
        if (entry.created) out.push(term("Started", clock(entry.created, now())));
        if (entry.ended) out.push(term("Ended", clock(entry.ended, now())));
        return out;
      }) || held;
      const over = ["ended", "done", "failed", "cancelled"].includes(entry.state);
      // A failed compare may not have created every worktree: the page does not say that each one exists.
      const part = entry.state === "failed";
      keep.hidden = !over;
      put(keepTitle, part ? "What was created is kept" : "The worktrees are kept");
      held = draw.refill(keepBody, JSON.stringify([entry.id, over, part]), () => over ? [
        element("p", part ? "Agentflow removes nothing by itself and merges nothing. Each worktree and branch that was created before the failure stays until you discard the compare."
          : "Agentflow removes nothing by itself and merges nothing. Each run's worktree and branch stay until you discard the compare.", "ai-delegate-step"),
        ...draw.offer(part ? "To remove what was created and this record, in a terminal in this repository:" : "To remove the worktrees, their branches and this record, in a terminal in this repository:", "agentflow ai discard " + entry.id, "Command that discards the compare", shared.discardEffect(" in each worktree"))
      ] : []) || held;
      if (held) find("ai-compare-item-title").focus({preventScroll: true});
    }

    // ---- The view ----

    function render() {
      if (!current) return;
      find("ai-compare").hidden = false;
      if (!current.items.some(entry => entry.id === selected)) {
        if (selected && find("ai-compare-item").contains(document.activeElement)) find("ai-compare-title").focus({preventScroll: true});
        selected = (current.items.find(entry => entry.waiting) || current.items.find(entry => entry.view.live) || current.items[0] || {id: ""}).id;
      }
      const any = current.items.length > 0;
      const running = current.items.filter(entry => entry.view.live).length, waiting = current.items.reduce((sum, entry) => sum + entry.waiting, 0);
      const none = find("ai-compare-none");
      put(none, current.offers ? "" : "This console's daemon does not show compares. Update Agentflow, then stop the console and open it again with agentflow ui.");
      none.hidden = current.offers;
      put(find("ai-compare-summary"), any ? plural(current.items.length, "compare") + (running ? " · " + running + " running" : "") + (waiting ? " · " + plural(waiting, "run waits", "runs wait") + " for your answer" : "") + "." + (current.full ? " Only the 20 newest are shown." : "") : "");
      find("ai-compare-summary").hidden = !any;
      find("ai-compare-results").hidden = !any;
      find("ai-compare-empty").hidden = any || !current.offers;
      const jump = find("ai-compare-jump");
      put(jump, "Compares" + (any ? " (" + current.items.length + (waiting ? ", " + plural(waiting, "run waits", "runs wait") : "") + ")" : ""));
      jump.hidden = false;
      renderList();
      renderItem();
    }

    // Show the ai state. With flash, changes are announced. null keeps the
    // last values.
    function show(raw, flash = false) {
      const next = read.state(raw);
      if (!next) return current;
      const before = flash ? current : null;
      const old = new Map((before?.items || []).map(entry => [entry.id, entry]));
      const said = [];
      for (const entry of next.items) {
        const was = old.get(entry.id), heard = told.get(entry.id) || 0;
        told.set(entry.id, entry.waiting);
        if (!before) continue;
        // A run that waits is said on every page: it waits for the reader.
        if (entry.waiting > heard) said.push({text: "A compare run waits for your answer. Answer it in a terminal" + (open() ? "" : ". The AI sessions page shows the command"), always: true});
        if (!was) said.push({text: title(entry) + " started"});
        else if (was.view.label !== entry.view.label) said.push({text: title(entry) + ": " + entry.view.label.toLowerCase()});
        // A run that acted without asking is said on every page, once per run: the reader should look before relying on it.
        const earlier = new Set(unaskedRuns(was || {runs: []}).map(run => run.harness));
        for (const run of unaskedRuns(entry)) if (was && !earlier.has(run.harness)) said.push({text: "Compare run " + run.name + " acted without asking Agentflow first", always: true});
      }
      for (const id of [...told.keys()]) if (!next.items.some(entry => entry.id === id)) told.delete(id);
      current = next;
      render();
      const audible = said.filter(entry => entry.always || open()).map(entry => entry.text);
      if (audible.length) {
        const first = audible.slice(0, 3);
        if (audible.length > first.length) first.push("and " + plural(audible.length - first.length, "more change"));
        options.announce(first.join(". ") + ".");
      }
      return current;
    }
    // The stream's state: {state, offline, ready, present}.
    function status(next) {
      live = next;
      if (current) renderItem();
    }

    find("ai-compare-jump").addEventListener("click", () => {
      find("ai-compare-title").focus({preventScroll: true});
      find("ai-compare").scrollIntoView({block: "start"});
    });

    return {
      show, status, select, read,
      get state() { return current; },
      get selected() { return selected; }
    };
  }

  scope.AgentflowAICompare = {createCompare, reader, stateView, runView, diffRows};
})(globalThis);
