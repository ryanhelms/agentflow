"use strict";

// Installing a harness from the Harnesses page (TestNextHarnessInstallBrowser):
// the card's Install button, the dialog with the exact command, the request,
// the output as the stream brings it, and how the install ends.
(async () => {
  const byID = id => document.getElementById(id);
  function check(test, message) { if (!test) throw new Error(message); }
  async function until(test, message) {
    const end = Date.now() + 8000;
    while (!(await test())) {
      check(Date.now() < end, typeof message === "function" ? message() : message);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const post = (path, body) => fetch("/fixture/stream/" + path, {method: "POST", body});
  const sent = async route => (await (await fetch("/fixture/harnesses/requests")).json()).filter(item => item.route === route);
  const answer = (route, code) => fetch("/fixture/harnesses/status?route=" + route + "&code=" + code, {method: "POST"});
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name, width: "1440", scheme: "dark", clip}), {method: "POST"});
  const repo = "3f2a9c1b7d4e5f60";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const frame = (event, seq, data) => "event: " + event + "\n" + (seq ? "id: v1:" + repo + "=" + seq + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  const overview = {projection: "overview", repo, worktree: "first", state: {branch: "main", head: "1111111", oid: "1111111aaaaaaa1111111aaaaaaa1111111aaaa", detached: false, changed: 0, staged: 0, unstaged: 0, untracked: 0, operation: "", config: {valid: true, problems: []}}};
  const entry = state => ({projection: "harnesses", repo, state});
  const snapshot = (seq, state) => frame("snapshot", seq, {cursor: "v1:" + repo + "=" + seq, states: [overview, entry(state)]});
  const delta = (seq, type, state) => frame("delta", seq, {event: {id: "e" + seq, type, repo: "global", seq}, states: [entry(state)]});

  const claudeRuns = "npm install -g --prefix ~/.agentflow/tools/npm @agentclientprotocol/claude-agent-acp@0.113.0";
  const codexRuns = "npm install -g --prefix ~/.agentflow/tools/npm @agentclientprotocol/codex-acp@2.12.1";
  const missing = (id, name, base, pkg, runs) => ({id, name, kind: "adapter", state: "adapter_available", code: "base_only", sources: ["registry", "agentflow"], command: id === "claude-acp" ? "claude-agent-acp" : id,
    registry_version: pkg.split("@").pop(), base: {name: base, command: base.toLowerCase(), path: "~/.local/bin/" + base.toLowerCase()}, probe: {status: "none", code: "not_probed"}, auth: {status: "unknown", code: "base_missing"},
    fix: {text: base + " is installed, but its ACP adapter is not. agentflow installs it when you ask: press Install on the Harnesses page, or run `agentflow ai harnesses fix " + id + "` in your own terminal.",
      command: "npm install -g " + pkg, url: "https://github.com/agentclientprotocol/" + id, ...(runs ? {runs} : {})}});
  const claude = missing("claude-acp", "Claude Agent", "Claude Code", "@agentclientprotocol/claude-agent-acp@0.113.0", claudeRuns);
  const codex = missing("codex-acp", "Codex CLI", "Codex", "@agentclientprotocol/codex-acp@2.12.1", codexRuns);
  // A harness Agentflow cannot install keeps the command to run by hand.
  const pi = {...missing("pi-acp", "pi ACP", "pi", "pi-acp@0.0.26", ""), fix: {text: "pi is installed, but its ACP adapter is not. Install it yourself.", command: "npm install -g pi-acp@0.0.26"}};
  const installed = {...claude, state: "adapter_installed", code: "ok", path: "~/.agentflow/tools/npm/bin/claude-agent-acp", version: "0.113.0", fix: undefined,
    probe: {status: "ok", code: "ok", probed_at: at(-1000), duration_ms: 640}, acp: {protocol_version: 1, agent_name: "claude-agent-acp", load_session: true, image: true, audio: false, embedded_context: true, mcp_http: true, mcp_sse: false, logout: false},
    auth: {status: "signed_in", code: "ok", checked_at: at(-900)}};
  const registry = {commit: "4273056f03b93f8ce41e9276256ea47b057b794c", committed_at: "2026-11-26T23:54:34Z", agents: 46};
  const state = (harnesses, fix) => ({detector: true, registry, auto_probe: true, harnesses, checked_at: at(-5000), ...(fix ? {fix} : {})});
  const run = (extra = {}) => ({harness: "claude-acp", command: claudeRuns, status: "running", exit_code: 0, lines: [], lines_total: 0, started_at: at(-3000), ...extra});

  const card = key => document.querySelector('#page-harnesses .hn-card[data-key="' + key + '"]');
  const open = key => card(key)?.querySelector('[data-part="install-open"]');
  const dialog = () => byID("harness-install");
  const output = () => byID("harness-install-output").textContent;
  const said = () => byID("live-announcer").textContent;
  const shown = id => { const node = byID(id); return !!node && !node.hidden && getComputedStyle(node).display !== "none"; };
  const cspViolations = [];
  document.addEventListener("securitypolicyviolation", event => cspViolations.push(event.violatedDirective + " " + event.blockedURI));

  let result = "passed";
  try {
    await until(() => byID("connection-options"), "the console did not ask for a session");
    const ticket = await (await fetch("/fixture/ticket", {method: "POST"})).text();
    location.hash = new URLSearchParams({launch: ticket, screen: "harnesses"}).toString();
    await until(() => !byID("connection") && document.querySelector("#rail button[aria-current=page]")?.dataset.view === "harnesses", "the Harnesses page did not open");
    await post("emit", snapshot(1, state([claude, codex, pi])));
    await until(() => card("claude-acp") && card("pi-acp"), "the harness cards did not show");

    // A harness Agentflow can install has an Install button and no command to copy.
    check(open("claude-acp") && open("claude-acp").textContent === "Install" && open("claude-acp").getAttribute("aria-label") === "Install: Claude Agent", "the card has no Install button: " + open("claude-acp")?.outerHTML);
    check(!card("claude-acp").querySelector(".hn-command") && !card("claude-acp").textContent.includes("Copy"), "a harness with an Install button still asks the reader to copy a command");
    check(card("claude-acp").querySelector(".hn-run-line").textContent === "Runs " + claudeRuns, "the card does not say what Install runs: " + card("claude-acp").querySelector(".hn-run-line").textContent);
    const sentence = card("claude-acp").querySelector(".hn-fix-text").textContent;
    check(sentence === "Claude Code is installed, but its ACP adapter is not. Agentflow installs it when you press Install.", "the fix text still points to another place: " + sentence);
    check(byID("page-harnesses").querySelector(".page-heading p").textContent.includes("installs one only when you press Install"), "the page still says that Agentflow never installs");
    // One that it cannot install keeps its command.
    check(!open("pi-acp") && card("pi-acp").querySelector(".hn-command code").textContent === "npm install -g pi-acp@0.0.26", "a harness without an install lost its command");
    check(!dialog().open, "the install dialog is open before it is asked for");

    // Install opens the dialog in the middle of the page with the exact command. Nothing runs yet.
    open("claude-acp").click();
    await until(() => dialog().open, "Install did not open the dialog");
    check(dialog().matches(":modal"), "the install dialog is not modal");
    const box = dialog().getBoundingClientRect();
    check(Math.abs(box.left + box.width / 2 - innerWidth / 2) < 2 && Math.abs(box.top + box.height / 2 - innerHeight / 2) < 2, "the dialog is not in the middle of the page: " + JSON.stringify(box));
    check(byID("harness-install-title").textContent === "Install Claude Agent" && document.activeElement === byID("harness-install-title"), "the dialog is not named, or focus did not move to it: " + byID("harness-install-title").textContent);
    check(byID("harness-install-state").textContent === "Not started" && output().startsWith("$ " + claudeRuns), "the dialog does not show the command before it runs: " + output());
    check(shown("harness-install-run") && !byID("harness-install-stop") && !shown("harness-install-result") && !shown("harness-install-error"), "the dialog's first controls are wrong");
    check((await sent("fix")).length === 0, "opening the dialog started an install");
    await picture("harness-install-ready", "#harness-install");

    // Cancel closes it and asks the daemon for nothing.
    [...dialog().querySelectorAll("button")].find(button => button.textContent === "Cancel").click();
    await until(() => !dialog().open, "Cancel did not close the dialog");
    check((await sent("fix")).length + (await sent("fix-dismiss")).length === 0, "Cancel sent a request");

    // Run sends the harness and the command that was shown, and nothing else.
    open("claude-acp").click();
    await until(() => dialog().open, "the dialog did not open again");
    byID("harness-install-run").click();
    await until(async () => (await sent("fix")).length === 1, "Run did not ask for the install");
    const asked = (await sent("fix"))[0];
    check(asked.body === JSON.stringify({id: "claude-acp", command: claudeRuns}) && asked.content_type === "application/json" && asked.console === "console", "the install request is wrong: " + JSON.stringify(asked));
    await until(() => byID("harness-install-state").textContent.startsWith("Running") && output().includes("Waiting for output"), "the dialog does not show that the install was asked for");
    // A second press while it starts asks once.
    byID("harness-install-stop").click();
    await pause(100);
    check((await sent("fix")).length === 1 && (await sent("fix-cancel")).length === 0, "an install that has not started was stopped, or asked for twice");

    // The stream brings the running install and its output, shown as text.
    await post("emit", delta(2, "harness.fix.changed", state([claude, codex, pi], run())));
    await until(() => open("claude-acp").textContent === "Installing… Show progress", "the card does not show the running install");
    check(open("codex-acp").getAttribute("aria-disabled") === "true" && card("codex-acp").querySelector(".hn-run-line").textContent === "Another install or sign-in is running.", "another harness's Install does not wait");
    const lines = ["npm warn deprecated example@1.0.0: use something else", "<img src=x onerror=alert(1)> <b>bold</b>", "  indented line", "added 108 packages in 6s"];
    await post("emit", delta(3, "harness.fix.output", state([claude, codex, pi], run({lines, lines_total: 520}))));
    await until(() => output().includes("added 108 packages in 6s"), "the output did not arrive");
    check(output().includes("<img src=x onerror=alert(1)> <b>bold</b>") && !dialog().querySelector("img, b") && output().includes("\n  indented line\n"), "output is drawn as markup, or lost its spacing");
    check(output().includes("… 516 earlier lines not shown"), "the dialog does not say that earlier output is gone: " + output());
    check(/^Running · \d+ s$/.test(byID("harness-install-state").textContent) && dialog().dataset.state === "running", "the running state is not shown: " + byID("harness-install-state").textContent);
    check(byID("harness-install-output").getAttribute("role") === "log" && byID("harness-install-output").tabIndex === 0, "the output cannot be reached or is not a log");
    await picture("harness-install-running", "#harness-install");

    // Another harness's button says why it waits and asks for nothing.
    byID("harness-install-hide").click();
    await until(() => !dialog().open, "Hide did not close the dialog");
    check((await sent("fix-dismiss")).length + (await sent("fix-cancel")).length === 0, "hiding a running install stopped or dismissed it");
    byID("live-announcer").textContent = "";
    open("codex-acp").click();
    await until(() => said().includes("Another install or sign-in is running"), "a waiting Install does not say why: " + said());
    check(!dialog().open && (await sent("fix")).length === 1, "a second install was started");

    // The card opens the running install again, with its output.
    open("claude-acp").click();
    await until(() => dialog().open && output().includes("added 108 packages in 6s"), "the running install did not open again");
    // Stop asks the daemon to stop it.
    byID("harness-install-stop").click();
    await until(async () => (await sent("fix-cancel")).length === 1, "Stop did not ask for the install to stop");

    // The install ends: the result, the new state of the card, and one announcement.
    byID("live-announcer").textContent = "";
    const done = run({status: "installed", code: "ok", message: "Installed. Claude Agent answered and is ready.", lines, lines_total: 4, ended_at: at(0)});
    await post("emit", delta(4, "harness.fix.changed", state([installed, codex, pi], done)));
    await until(() => byID("harness-install-state").textContent === "Installed", "the dialog does not show that the install ended: " + byID("harness-install-state").textContent);
    check(shown("harness-install-result") && byID("harness-install-result").textContent === "Installed. Claude Agent answered and is ready." && !byID("harness-install-result").classList.contains("error"), "the result is missing or drawn as an error");
    check(/Exit code 0 after \d+ s/.test(output()) && byID("harness-install-title").textContent === "Install Claude Agent", "the dialog lost what it reports on: " + output());
    check(shown("harness-install-close") && !byID("harness-install-again") && !byID("harness-install-stop"), "an ended install has the wrong controls");
    await until(() => said().includes("Installed. Installed. Claude Agent answered and is ready.") || said().includes("Installed. Claude Agent answered"), "the end of the install was not announced: " + said());
    await until(() => card("claude-acp").closest("#harnesses-ready-list"), "the installed harness did not move to Ready");
    check(!open("claude-acp") && !open("codex-acp").hasAttribute("aria-disabled"), "the installed harness still offers Install, or the other one still waits");
    await picture("harness-install-done", "#harness-install");

    // Close forgets the report.
    byID("harness-install-close").click();
    await until(async () => !dialog().open && (await sent("fix-dismiss")).length === 1, "Close did not dismiss the ended install");
    await post("emit", delta(5, "harness.fix.changed", state([installed, codex, pi])));

    // The daemon refuses a second install: the dialog says so and stays ready.
    await answer("fix", 409);
    open("codex-acp").click();
    await until(() => dialog().open && byID("harness-install-title").textContent === "Install Codex CLI" && output().startsWith("$ " + codexRuns), "the dialog did not open for another harness");
    byID("harness-install-run").click();
    await until(() => shown("harness-install-error") && byID("harness-install-error").textContent.startsWith("The install did not start. "), () => "a refused install is not explained: " + byID("harness-install-error").textContent);
    check(byID("harness-install-state").textContent === "Not started" && shown("harness-install-run"), "a refused install looks started");
    await answer("fix", 0);

    // An install that fails offers to run again, and says what the package manager said.
    byID("harness-install-run").click();
    await until(async () => (await sent("fix")).length === 3, "Run did not ask again");
    const failed = {harness: "codex-acp", command: codexRuns, status: "failed", code: "failed", exit_code: 1, message: "npm ended with an error. Its output says why.", lines: ["npm error code E404", "npm error 404 Not Found"], lines_total: 2, started_at: at(-4000), ended_at: at(0)};
    await post("emit", delta(6, "harness.fix.changed", state([installed, codex, pi], failed)));
    await until(() => byID("harness-install-state").textContent === "Did not install", "a failed install is not shown");
    check(byID("harness-install-result").classList.contains("error") && output().includes("npm error 404 Not Found") && /Exit code 1/.test(output()) && shown("harness-install-again"), "a failed install does not say why or cannot be run again");
    check(open("codex-acp").textContent === "Show result", "the card of a failed install does not lead back to its result");
    await picture("harness-install-failed", "#harness-install");
    byID("harness-install-again").click();
    await until(async () => (await sent("fix")).length === 4, "Run again did not ask for the install");
    check(JSON.parse((await sent("fix"))[3].body).id === "codex-acp", "Run again installed another harness");

    // Escape closes the dialog like Close does.
    await post("emit", delta(7, "harness.fix.changed", state([installed, codex, pi], failed)));
    dialog().close();
    await until(async () => !dialog().open && (await sent("fix-dismiss")).length === 2, "closing the dialog did not dismiss the ended install");

    // Signing in: the fix of a harness that needs it, and a method the harness advertised.
    const loginRuns = "gemini login", methodRuns = "kimi --cli auth login";
    const needs = {id: "gemini", name: "Gemini CLI", kind: "native", state: "needs_auth", code: "signed_out", sources: ["registry"], command: "gemini", path: "~/.local/bin/gemini", version: "1.0.0",
      probe: {status: "ok", code: "ok", probed_at: at(-1000), duration_ms: 90}, auth: {status: "signed_out", code: "signed_out", checked_at: at(-900)},
      fix: {text: "Sign in to Gemini CLI, then probe again.", command: loginRuns, runs: loginRuns, kind: "sign_in"},
      sign_in: [{method: "google", type: "terminal", name: "Log in with Google", command: loginRuns, runs: loginRuns}]};
    const kimi = {id: "kimi", name: "Kimi", kind: "native", state: "native", code: "ok", sources: ["registry"], command: "kimi", path: "~/.local/bin/kimi", version: "1.0.0",
      probe: {status: "ok", code: "ok", probed_at: at(-1000), duration_ms: 90}, auth: {status: "unknown", code: "no_check"},
      sign_in: [{method: "cli-login", type: "terminal", name: "Log in", command: methodRuns, runs: methodRuns}, {method: "other", type: "terminal", name: "By hand", command: "kimi login --manual"}]};
    await post("emit", delta(8, "harness.changed", state([installed, codex, pi, needs, kimi])));
    await until(() => card("gemini") && card("kimi"), "the sign-in harnesses did not show");
    const signButton = key => card(key)?.querySelector('[data-part="install-open"], [data-part="sign-in-open"]');
    check(signButton("gemini").textContent === "Sign in" && signButton("gemini").getAttribute("aria-label") === "Sign in: Gemini CLI" && card("gemini").querySelector(".hn-run-line").textContent === "Runs " + loginRuns,
      "the card of a harness that needs a sign-in has no Sign in button: " + signButton("gemini")?.outerHTML);
    check([...card("gemini").querySelectorAll(".hn-command code")].some(code => code.textContent === loginRuns), "the sign-in command can no longer be copied");
    const methodButtons = [...card("kimi").querySelectorAll('[data-part="sign-in-open"]')];
    check(methodButtons.length === 1 && methodButtons[0].getAttribute("aria-label") === "Sign in: Log in", "only the advertised method that can run has a Sign in button: " + methodButtons.length);
    check([...card("kimi").querySelectorAll(".hn-command code")].map(code => code.textContent).join("|") === methodRuns + "|kimi login --manual", "the methods lost their copy boxes");

    signButton("gemini").click();
    await until(() => dialog().open && byID("harness-install-title").textContent === "Sign in to Gemini CLI", "Sign in did not open the dialog");
    check(byID("harness-install-output").textContent.startsWith("$ " + loginRuns) && dialog().querySelector(".hn-install-about").textContent.includes("cannot type into it"), "the sign-in dialog does not say what it does");
    check(byID("harness-install-output").getAttribute("aria-label") === "Sign-in output", "the log is not named for a sign-in");
    byID("harness-install-run").click();
    await until(async () => (await sent("fix")).length === 5, "Run did not ask for the sign-in");
    check((await sent("fix"))[4].body === JSON.stringify({id: "gemini", command: loginRuns, kind: "sign_in"}), "the sign-in request is wrong: " + (await sent("fix"))[4].body);
    const signing = (status, extra = {}) => ({harness: "gemini", kind: "sign_in", command: loginRuns, status, exit_code: 0, lines: [], lines_total: 0, started_at: at(-3000), ...extra});
    const printed = ["Open https://example.invalid/sign-in?code=abc123 to continue", "waiting"];
    await post("emit", delta(9, "harness.fix.output", state([installed, codex, pi, needs, kimi], signing("running", {lines: printed, lines_total: 2}))));
    await until(() => byID("harness-install-link"), "the sign-in page is not offered as a link");
    check(byID("harness-install-link").href === "https://example.invalid/sign-in?code=abc123" && byID("harness-install-link").rel === "noopener noreferrer" && byID("harness-install-link").target === "_blank", "the link is wrong: " + byID("harness-install-link").outerHTML);
    check(byID("harness-install-output").textContent.includes(printed[0]), "the printed address is not in the output as text");
    await picture("harness-sign-in-running", "#harness-install");
    // A method's button asks for that method.
    await post("emit", delta(10, "harness.fix.changed", state([installed, codex, pi, needs, kimi], signing("installed", {message: "Signed in. Gemini CLI is ready.", ended_at: at(0)}))));
    await until(() => byID("harness-install-state").textContent === "Signed in" && byID("harness-install-result").textContent === "Signed in. Gemini CLI is ready." && !byID("harness-install-link"), "a finished sign-in is not shown, or its link stayed");
    byID("harness-install-close").click();
    await until(async () => !dialog().open && (await sent("fix-dismiss")).length === 3, "Close did not dismiss the sign-in");
    await post("emit", delta(11, "harness.fix.changed", state([installed, codex, pi, needs, kimi])));
    methodButtons[0].click();
    await until(() => dialog().open && byID("harness-install-title").textContent === "Sign in to Kimi" && byID("harness-install-output").textContent.startsWith("$ " + methodRuns), "a method's Sign in did not open its dialog");
    byID("harness-install-run").click();
    await until(async () => (await sent("fix")).length === 6, "Run did not ask for the method's sign-in");
    check((await sent("fix"))[5].body === JSON.stringify({id: "kimi", command: methodRuns, kind: "sign_in", method: "cli-login"}), "the method's request is wrong: " + (await sent("fix"))[5].body);
    await post("emit", delta(12, "harness.fix.changed", state([installed, codex, pi, needs, kimi], {harness: "kimi", kind: "sign_in", command: methodRuns, status: "failed", code: "failed", exit_code: 1, message: "kimi ended with an error. Its output says why. If it needs you to type something, run it in your own terminal: " + methodRuns, lines: [], lines_total: 0, started_at: at(-2000), ended_at: at(0)})));
    await until(() => byID("harness-install-state").textContent === "Did not sign in" && byID("harness-install-result").classList.contains("error"), "a failed sign-in is not shown");
    dialog().close();
    await until(async () => !dialog().open && (await sent("fix-dismiss")).length === 4, "closing the failed sign-in did not dismiss it");

    // A copy-only method says why Agentflow does not run it.
    const manual = card("kimi").querySelector('[data-part="sign-in-copy-only"]');
    check(manual && manual.textContent.includes("starts no shell") && manual.textContent.includes("never on Windows"), "a method Agentflow does not run does not say why: " + manual?.textContent);

    // An install that ends with a harness that needs a sign-in offers the sign-in in the same dialog.
    const installedDone = {harness: "gemini", kind: "install", command: "npm install -g demo", status: "installed", code: "ok", exit_code: 0, message: "Installed. Gemini CLI now needs you to sign in.", lines: [], lines_total: 0, started_at: at(-4000), ended_at: at(-1000)};
    await post("emit", delta(13, "harness.fix.changed", state([installed, codex, pi, needs, kimi], installedDone)));
    await until(() => open("gemini")?.textContent === "Show result", "the card does not offer the finished install");
    open("gemini").click();
    await until(() => dialog().open && byID("harness-install-next"), "the finished install does not offer the sign-in");
    check(byID("harness-install-next").textContent === "Sign in to Gemini CLI" && byID("harness-install-close").className.includes("secondary"), "the next step is wrong: " + byID("harness-install-next").outerHTML);
    const dismissed = (await sent("fix-dismiss")).length;
    byID("harness-install-next").click();
    await until(async () => (await sent("fix-dismiss")).length === dismissed + 1, "the next step did not dismiss the finished install");
    await post("emit", delta(14, "harness.fix.changed", state([installed, codex, pi, needs, kimi])));
    await until(() => dialog().open && byID("harness-install-title").textContent === "Sign in to Gemini CLI" && byID("harness-install-output").textContent.startsWith("$ " + loginRuns) && shown("harness-install-run") && !byID("harness-install-next"), "the sign-in dialog did not open after the install");
    dialog().close();
    await until(() => !dialog().open, "the sign-in dialog did not close");

    // A damaged install in the state is not read as one.
    const H = window.AgentflowHarnesses;
    check(H.harnessesState(state([claude], {harness: "Bad ID", command: "x", status: "running"})).install === null && H.harnessesState(state([claude], {harness: "claude-acp", command: "a\nb"})).install === null
      && H.harnessesState(state([claude], "x")).install === null, "a damaged install is read as one");
    const odd = H.harnessesState(state([claude], {harness: "claude-acp", command: "npm x", status: "future", lines: ["a\u001b[31mb", 7], lines_total: -4, exit_code: "x"})).install;
    check(odd.status === "failed" && odd.lines[0] === "a[31mb" && odd.dropped === 0 && odd.exitCode === 0 && odd.started === 0, "a damaged install is not read safely: " + JSON.stringify(odd));
    check(cspViolations.length === 0, "content security policy refused " + cspViolations.join(", "));
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result", {method: "POST", body: String(result).slice(0, 4000)});
})();
