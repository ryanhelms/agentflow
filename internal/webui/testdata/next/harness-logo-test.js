"use strict";

// The registry's mark on a harness card (TestNextHarnessLogosBrowser).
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
  const post = (path, body) => fetch("/fixture/stream/" + path, {method: "POST", body});
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name, width: "1440", scheme: "dark", clip}), {method: "POST"});
  const repo = "3f2a9c1b7d4e5f60";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const frame = (event, seq, data) => "event: " + event + "\n" + (seq ? "id: v1:" + repo + "=" + seq + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  const overview = {projection: "overview", repo, worktree: "first", state: {branch: "main", head: "1111111", oid: "1111111aaaaaaa1111111aaaaaaa1111111aaaa", detached: false, changed: 0, staged: 0, unstaged: 0, untracked: 0, operation: "", config: {valid: true, problems: []}}};
  const snapshot = (seq, state) => frame("snapshot", seq, {cursor: "v1:" + repo + "=" + seq, states: [overview, {projection: "harnesses", repo, state}]});
  const harness = (id, name, extra = {}) => ({id, name, kind: "native", state: "native", code: "ok", sources: ["registry"], command: id, path: "~/.local/bin/" + id, version: "1.0.0", registry_version: "1.0.0",
    probe: {status: "ok", code: "ok", probed_at: at(-600000), duration_ms: 812}, auth: {status: "unknown", code: "no_check"}, ...extra});
  const registry = {commit: "4273056f03b93f8ce41e9276256ea47b057b794c", committed_at: "2026-11-26T23:54:34Z", agents: 46};
  const list = [harness("gemini", "Gemini CLI"), harness("claude-acp", "Claude Agent", {kind: "adapter", state: "adapter_installed"}), harness("codex-acp", "Codex CLI", {kind: "adapter", state: "adapter_installed"}),
    harness("my-agent", "My agent", {sources: ["personal"]}), harness("Odd ID", "Odd")];
  // The state names more than it should: an ID that is not on the page, one that is not an ID, and one that is not text.
  const state = {detector: true, registry, auto_probe: true, harnesses: list, checked_at: at(-5000), icons: ["gemini", "claude-acp", "codex-acp", "ghost", "Odd ID", "../../api/state", 7]};

  const card = key => document.querySelector('#page-harnesses .hn-card[data-key="' + key + '"]');
  const icon = key => card(key).querySelector(".hn-icon");
  const mask = node => { const style = getComputedStyle(node); return style.maskImage || style.webkitMaskImage || ""; };
  const cspViolations = [];
  document.addEventListener("securitypolicyviolation", event => cspViolations.push(event.violatedDirective + " " + event.blockedURI));

  let result = "passed";
  try {
    await until(() => byID("connection-options"), "the console did not ask for a session");
    const ticket = await (await fetch("/fixture/ticket", {method: "POST"})).text();
    location.hash = new URLSearchParams({launch: ticket, screen: "harnesses"}).toString();
    await until(() => !byID("connection") && document.querySelector("#rail button[aria-current=page]")?.dataset.view === "harnesses", "the Harnesses page did not open");
    await post("emit", snapshot(1, state));
    await until(() => card("gemini") && card("my-agent"), "the harness cards did not show");

    // A harness the state names carries its mark, from this console's own icon route.
    const address = id => new URL("harness-icons/" + id + ".svg", location.origin + "/w/first/").href;
    for (const id of ["gemini", "claude-acp", "codex-acp"]) {
      check(icon(id).classList.contains("hn-logo") && icon(id).getAttribute("aria-hidden") === "true", "no mark on " + id);
      check(mask(icon(id)) === 'url("' + address(id) + '")', id + " does not draw its own mark: " + mask(icon(id)));
      const box = icon(id).getBoundingClientRect();
      check(box.width === box.height && box.width >= 20 && getComputedStyle(icon(id), "::before").content === "none", "the mark is not a square of its own: " + JSON.stringify(box));
      const file = await fetch(address(id));
      check(file.ok && file.headers.get("Content-Type") === "image/svg+xml" && file.headers.get("Content-Security-Policy").includes("default-src 'none'") && (await file.text()).includes("<svg"), "the icon route does not serve " + id);
    }
    // The mark takes the text colour, so it reads in every theme.
    check(getComputedStyle(icon("gemini")).backgroundColor === getComputedStyle(card("gemini").querySelector(".hn-name")).color, "the mark is not drawn in the text colour");
    // The file is never put in the page: no image or SVG element, and the name is still the card's name.
    check(!document.querySelector("#page-harnesses img, #page-harnesses svg, #page-harnesses object, #page-harnesses iframe"), "an icon was put in the page as an element");
    check(card("gemini").querySelector("h3").textContent.trim() === "Gemini CLI", "the mark changed the card's name");
    // A harness the state does not name, or whose ID is not one, keeps the drawing of its kind and asks for nothing.
    for (const key of ["my-agent", "Odd ID"]) {
      check(!icon(key).classList.contains("hn-logo") && mask(icon(key)) === "none" && getComputedStyle(icon(key), "::before").content !== "none", key + " carries a mark it was not given");
    }
    await until(() => performance.getEntriesByType("resource").some(item => item.name === address("gemini")), "the mark was never loaded");
    const asked = performance.getEntriesByType("resource").map(item => item.name).filter(name => name.includes("harness-icons") || /\.(svg|png|gif|jpe?g|webp)(\?|$)/.test(name));
    check(asked.every(name => [address("gemini"), address("claude-acp"), address("codex-acp")].includes(name)), "the page asked for another image: " + asked.join());
    check((await fetch(address("no-such-agent"))).status === 404, "the icon route serves an unknown name");
    await picture("harness-logos", "#harnesses-ready-list");

    // A later state without the list takes the marks away again.
    await post("emit", snapshot(2, {...state, icons: undefined}));
    await until(() => !icon("gemini").classList.contains("hn-logo"), "a state without icons kept a mark");
    check(cspViolations.length === 0, "content security policy refused " + cspViolations.join(", "));
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result", {method: "POST", body: String(result).slice(0, 4000)});
})();
