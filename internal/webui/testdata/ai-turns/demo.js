"use strict";

// Scripted follow-up turns for looking at the AI sessions page
// (TestAITurnsDemo in ai_phase10a_browser_test.go). It runs in the page and
// writes the stream frames lane 10A.1's ai projection sends. It is for
// design review only; no harness, session or turn is started.
//
//   /w/first/              a session you started, between turns, with a routed draft turn and one turn queued
//   /w/first/?view=play    the same session moving through its turns: idle, queued, running, a raised ceiling
//   /w/first/?view=raised  a later turn came from someone else, so every write and command asks
//
// ?view=raised and the last step of ?view=play cannot happen today: under R30 only a
// person may queue on a session a person started, so R28 never raises its ceiling (it
// raises only an agent's session, which already asks). They show how the page would
// read if that rule changed.
//
// Cancel works: the fake endpoint accepts it, and this script ends the session.
(async () => {
  const byID = id => document.getElementById(id);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const repo = "3f2a9c1b7d4e5f60";
  let seq = 0;
  const emit = text => fetch("/fixture/stream/emit", {method: "POST", body: text});
  const frame = (event, data) => "event: " + event + "\nid: v1:" + repo + "=" + (++seq) + "\ndata: " + JSON.stringify(data) + "\n\n";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const overview = {projection: "overview", repo, worktree: "first", state: {branch: "issue-189-ai-turns", head: "1111111", oid: "1111111aaaaaaa1111111aaaaaaa1111111aaaa", detached: false, changed: 0, staged: 0, unstaged: 0, untracked: 0, operation: "", config: {valid: true, problems: []}}};
  const view = new URLSearchParams(location.search).get("view") || "";
  const id = n => "ais_" + String(n).repeat(32).slice(0, 32);

  let n = 0;
  const item = (kind, text) => ({seq: ++n, time: at(-600000 + n * 9000), kind, text});
  const record = JSON.stringify({feature: "commit", parts: [{kind: "files", label: "changed files"}, {kind: "diff", label: "staged changes"}]}, null, 2);
  const turn1 = [item("prompt", "Make the cache keep its entries across restarts."), item("message", "I'll read the cache code first, then add a file store behind it."), item("message", "\n\nDone: the cache now writes to ~/.cache/app/entries.json and reads it at start.")];
  const turn2 = [item("prompt", "Now add a test for a restart with an empty file."), item("message", "Added TestRestartEmpty in cache_test.go. It passes.")];
  const turn3 = [item("prompt", record), item("message", "Wrote the commit message draft.")];
  // Phase 11: each turn's prompt says its number and who asked for it.
  [[turn1, "person"], [turn2, "person"], [turn3, "console"]].forEach(([items, requester], index) => Object.assign(items[0], {turn: index + 1, requester}));
  const raise = [item("info", "Turn 4 came from someone other than the person or agent who started the session: from this turn on, every write and command asks."), item("prompt", "Rename the store to FileStore everywhere."), item("message", "Renaming. The next write will ask you first.")];

  const session = (extra = {}) => ({id: id(1), harness: "claude-acp", harness_name: "Claude Agent", worktree: "~/wt/agentflow/issue-189", worktree_id: "first", branch: "issue-189-ai-turns", state: "idle", started_by: "person", client: "cli", home: "real", created_at: at(-600000),
    prompt: turn1[0].text, items: [...turn1, ...turn2, ...turn3], truncated: false, tool_calls: [], counters: {tools: 2, asks: 0, allowed: 0, denied: 0}, turns: 3, queued: 1, ...extra});
  const draftOf = (turn, extra = {}) => ({session: id(1), feature: "commit", harness: "claude-acp", harness_name: "Claude Agent", worktree: "~/wt/agentflow/issue-189", worktree_id: "first", branch: "issue-189-ai-turns", state: "ready", started_by: "person", created_at: at(-600000),
    manifest: null, denied: 0, turn, route: {target: "session", session: id(1), harness: "claude-acp", ceiling: "", reason: "A follow-up turn on the session already running in this worktree."},
    draft: {session: id(1), feature: "commit", state: "ready", finished: at(-60000), note: "x", candidates: [{operation: "commit.prepare", tool: "agentflow_commit_prepare", cli: ["agentflow", "commit", "--prepare", "-m", "feat: keep cache entries across restarts"], fields: [{name: "message", label: "Message", value: "feat: keep cache entries across restarts"}]}]}, ...extra});
  const fresh = {session: id(2), feature: "pr", harness: "claude-acp", harness_name: "Claude Agent", worktree: "~/wt/agentflow/issue-189", worktree_id: "first", branch: "issue-189-ai-turns", state: "ready", started_by: "person", created_at: at(-3600000), ended_at: at(-3500000),
    manifest: null, denied: 0, turn: 0, route: {target: "draft", harness: "claude-acp", reason: "A fresh draft session in an empty folder: it cannot change files."},
    draft: {session: id(2), feature: "pr", state: "ready", finished: at(-3500000), note: "x", candidates: [{operation: "pr.prepare", tool: "agentflow_pr_prepare", cli: ["agentflow", "pr", "--prepare", "--title", "Keep cache entries", "--body", "Writes the cache to disk."], fields: [{name: "title", label: "Title", value: "Keep cache entries"}, {name: "body", label: "Body", value: "Writes the cache to disk."}]}]}};
  const features = ["commit", "pr", "ticket", "ac", "reply"].map(f => ({id: f, label: {commit: "Commit message", pr: "PR title and body", ticket: "Ticket", ac: "Acceptance-criteria check", reply: "Review replies"}[f], harness: "claude-acp", harness_name: "Claude Agent", available: true}));
  const state = (s, drafts) => ({projection: "ai", repo, state: {sessions: s, running: s.filter(x => x.state !== "ended").length, max_running: 2, drafts, features, delegations: [], compares: []}});
  const snapshot = st => frame("snapshot", {cursor: "v1:" + repo + "=" + (seq + 1), states: [overview, st]});
  const delta = (type, st) => frame("delta", {event: {id: "e" + (seq + 1), type, repo, seq: seq + 1}, states: [st]});

  const raised = session({state: "running", ceiling: "confirm", turns: 4, queued: 0, items: [...turn1, ...turn2, ...turn3, ...raise]});
  let current = view === "raised" ? state([raised], [draftOf(3, {route: {...draftOf(3).route, ceiling: "confirm"}}), fresh]) : state([session()], [draftOf(3), fresh]);

  // A stored session opens the console by itself; otherwise launch one.
  while (!document.getElementById("connection-options") && (Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) await wait(20);
  if ((Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) {
    const ticket = await (await fetch("/fixture/ticket", {method: "POST"})).text();
    location.hash = new URLSearchParams({launch: ticket, screen: "overview"}).toString();
    while ((Boolean(document.getElementById("connection")) || !document.getElementById("repo-metadata"))) await wait(20);
  }
  location.hash = "#ai";
  await emit(snapshot(current));
  document.documentElement.dataset.demo = "ready";

  // Cancel ends the session.
  const known = new Set();
  setInterval(async () => {
    const requests = await (await fetch("/fixture/ai/requests")).json();
    for (const r of requests) {
      if (known.has(r.body)) continue;
      known.add(r.body);
      if (r.route !== "cancel") continue;
      const s = current.state.sessions[0];
      current = state([{...s, state: "ended", code: "cancelled", queued: 0, ended_at: at(0)}], current.state.drafts);
      await emit(delta("ai.session.changed", current));
    }
  }, 500);

  if (view !== "play") return;
  const steps = [
    ["ai.session.turn", state([session({queued: 2})], [draftOf(3), fresh])],
    ["ai.session.turn", state([session({state: "running", turns: 4, queued: 1, items: [...turn1, ...turn2, ...turn3, item("prompt", "Rename the store to FileStore everywhere."), item("message", "Renaming.")]})], [draftOf(3), fresh])],
    ["ai.session.changed", state([session({state: "idle", turns: 4, queued: 1})], [draftOf(3), fresh])],
    ["ai.session.turn", state([raised], [draftOf(3, {route: {...draftOf(3).route, ceiling: "confirm"}}), fresh])]
  ];
  for (const [type, st] of steps) {
    await wait(4000);
    current = st;
    await emit(delta(type, st));
  }
})();
