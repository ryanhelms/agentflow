"use strict";

// Checks for the console on two worktrees of one clone, with the real session
// exchange, the real tab hub and the real checkout (TestNextConnectionBrowser).
// The page is opened at /w/first/#providers?role=task_management without a
// session. The checks follow the tab through reloads and through a move to the
// other worktree and back; sessionStorage keeps the phase.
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
  const text = selector => document.querySelector(selector)?.textContent || "";
  const openTab = async query => (await fetch("/fixture/navigate?" + query, {method: "POST"})).json();
  const ticket = async () => (await fetch("/fixture/ticket", {method: "POST"})).text();
  const reopen = (key, screen, role) => {
    const params = new URLSearchParams({launch: key, screen});
    if (role) params.set("role", role);
    location.hash = params.toString();
  };
  const connected = () => !byID("connection") && byID("repo-metadata") && !byID("refresh")?.disabled;
  const current = () => document.querySelector("#rail button[aria-current=page]")?.dataset.view;
  const host = () => window.__sdk.use("daemon");
  const drafts = () => window.__sdk.use("config").real()?.store.get().drafts || {};
  const file = ".agentflow/config.yml";
  const staged = () => (drafts()[file]?.content || "").includes("require_key: true");
  const capKey = "agentflow.commander:/w/first/";
  const type = (node, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(node, value);
    node.dispatchEvent(new Event("input", {bubbles: true}));
  };
  // Ask the hub to send this tab to a worktree. The phase says where the checks go on.
  async function goWorktree(name, phase, screen, role) {
    sessionStorage.setItem("fixture.phase", phase);
    check((await fetch("/fixture/live")).ok, "the tab is not attached to the hub");
    check(await openTab("worktree=w/" + name + "&screen=" + screen + (role ? "&role=" + role : "")), "the request for another worktree was not acknowledged");
  }

  let result = "passed";
  try {
    const phase = sessionStorage.getItem("fixture.phase");
    if (phase === "second") {
      // The tab arrived on the second worktree with a launch of its own: a session of its own,
      // and nothing of the first worktree's draft.
      await until(() => location.pathname === "/w/second/" && connected(), () => "the second worktree did not open: " + location.pathname + " " + text("#connection-message"));
      check(current() === "flow" && location.hash === "#flow", "the second worktree did not open the screen that was asked for: " + location.hash);
      const first = sessionStorage.getItem("agentflow.session:/w/first/"), second = sessionStorage.getItem("agentflow.session:/w/second/");
      check(second && second !== first, "the worktrees share a session");
      check(!sessionStorage.getItem("agentflow.commander:/w/second/"), "the Commander grant reached a sibling worktree");
      check(!(localStorage.getItem("agentflow.drafts:/w/second/") || "").includes("require_key: true") && !staged(), "a worktree inherited another checkout's draft");
      await goWorktree("first", "returned", "providers", "task_management");
      return;
    }
    if (phase === "returned" || phase === "reloaded") {
      // Back on the first worktree, at the provider role that was asked for; the draft is still there, also after a reload.
      await until(() => location.pathname === "/w/first/" && connected() && current() === "settings", () => "the first worktree did not reopen at its provider settings: " + location.pathname + location.hash);
      check(location.hash === "#providers?role=task_management", "the role was lost on the way back: " + location.hash);
      await until(() => staged(), "the staged edit did not survive " + (phase === "returned" ? "the move to another worktree and back" : "a reload"));
      if (phase === "returned") {
        sessionStorage.setItem("fixture.phase", "reloaded");
        location.reload();
        return;
      }
      // The checkout changes under the draft.
      sessionStorage.setItem("fixture.phase", "stale");
      await fetch("/fixture/revise", {method: "POST"});
      location.reload();
      return;
    }
    if (phase === "stale") {
      // A draft of a file that changed on disk is kept, and cannot be previewed or published.
      await until(() => connected() && staged(), "the draft of a changed checkout was dropped");
      document.querySelector('#rail button[data-view="files"]').click();
      await until(() => byID("v-files")?.textContent.includes("checkout changed"), "the Files page does not say that the checkout changed");
      window.__sdk.use("console").open({dialog: "save"});
      await until(() => byID("preview"), "the review did not open on a stale draft");
      const alerts = () => [...document.querySelectorAll('[role="alert"]')].map(node => node.textContent).join(" ");
      await until(() => alerts().includes("The checkout changed. Recover or discard this draft before previewing."), () => "the review does not say why a stale draft cannot be previewed: " + alerts());
      check(byID("preview").disabled && !byID("publish"), "a stale draft can be previewed or published");
      await fetch("/result", {method: "POST", body: result});
      return;
    }

    // No session: the reconnect help names the provider role of the address.
    await until(() => byID("connection-options"), "the reconnect help did not open");
    check(byID("app").inert, "a tab without a session can reach the console");
    check(text("#chat-prompt") === "Open the agentflow task management provider editor for this repository.", "the chat request lost the destination: " + text("#chat-prompt"));
    check(text("#reconnect-command") === "agentflow ui --screen providers --role task_management", "the terminal command lost the role: " + text("#reconnect-command"));

    // A launch for a provider role opens that role's group of Settings and keeps it in the address.
    const first = await ticket();
    reopen(first, "providers", "task_management");
    await until(() => connected() && current() === "settings", () => "the provider settings did not open: " + text("#connection-message"));
    check(location.hash === "#providers?role=task_management", "the launch lost its role: " + location.hash);
    check(sessionStorage.getItem("agentflow.session:/w/first/") && !sessionStorage.getItem("agentflow.session:/w/second/"), "the session is shared across worktrees");
    // The launch came from Agent Commander: its worker request loads with the checkout.
    await until(() => host().store.get().requests.length === 1, "the worker request did not load with the checkout");

    // The hub navigates this tab. A background request leaves the screen alone.
    check((await fetch("/fixture/live")).ok, "the tab did not attach to the hub");
    check(await openTab("auto&screen=overview"), "a background request did not find the open tab");
    check(location.hash === "#providers?role=task_management", "a background request changed the screen: " + location.hash);
    check(await openTab("screen=autonomy"), "Autonomy was not opened from chat");
    await until(() => location.hash === "#autonomy" && current() === "settings", () => "Autonomy did not open its Settings group: " + location.hash);
    check(await openTab("screen=providers&role=notifications"), "the provider editor was not opened from chat");
    await until(() => location.hash === "#providers?role=notifications" && current() === "settings", () => "a navigation lost its role: " + location.hash);

    // The Commander grant of the launch stays in this tab, for this worktree.
    const grant = sessionStorage.getItem(capKey);
    check(grant && !Object.values(localStorage).some(value => value.includes(grant)), "the Commander grant left this tab");
    check(!sessionStorage.getItem("agentflow.commander:/w/second/"), "the Commander grant reached a sibling worktree");

    // A navigation clears the worker requests of the page it leaves and says how to get them
    // back; the grant survives it, so Resync loads them again.
    check(host().store.get().requests.length === 0, "a navigation kept the worker requests of the page it left");
    check(await openTab("screen=overview"), "the Overview was not opened from chat");
    await until(() => current() === "overview" && location.hash === "#overview", "the Overview did not open");
    check(!document.querySelector(".reply-form") && text("#activity-note").includes("Resync"), "cleared worker requests are not explained: " + text("#activity-note"));
    check(sessionStorage.getItem(capKey) === grant, "a navigation replaced the Commander grant");
    byID("refresh").click();
    await until(() => document.querySelector(".reply-form"), "Resync did not load the worker request again");

    // A screen name the console does not have arrives through the hub too: the Overview stays, with a note.
    check(await openTab("screen=handoff"), "a request for an unknown screen was not acknowledged");
    await until(() => text("#navigation-note p") === "This console has no screen named “handoff”. Overview is open instead.", () => "an unknown screen sent by the hub has no note: " + text("#navigation-note"));
    check(current() === "overview" && !document.querySelector(".reply-form"), "an unknown screen moved the page, or the navigation kept the worker request");
    byID("refresh").click();
    await until(() => document.querySelector(".reply-form") && !byID("refresh").disabled, "the worker request did not load after the note");

    // The Commander session ends while a reply is reviewed: the grant and the request go, the console stays.
    const worker = document.querySelector(".reply-form");
    type(worker.querySelector("textarea"), "fixture answer");
    worker.querySelector("button").click();
    await until(() => worker.querySelector("button").textContent === "Confirm send", "the reply did not reach review");
    worker.querySelector("button").click();
    await until(() => !sessionStorage.getItem(capKey) && !document.querySelector(".reply-form"), "an ended Commander session kept its grant or the worker request");
    check(connected() && text("#activity-note").includes("Commander"), "the end of the Commander session closed the console or is not explained: " + text("#activity-note"));

    // Stage an edit of the repository's configuration.
    document.querySelector('#rail button[data-view="files"]').click();
    const field = () => document.querySelector('[data-p=".agentflow/config.yml:commit/require_key"]');
    await until(() => field()?.querySelector("textarea"), "the Files page has no field for commit.require_key");
    type(field().querySelector("textarea"), "true");
    await new Promise(resolve => setTimeout(resolve, 0));
    [...field().querySelectorAll("button")].find(button => button.textContent === "Stage value").click();
    await until(() => staged(), "the edit was not staged");
    check((localStorage.getItem("agentflow.drafts:/w/first/") || "").includes("require_key: true"), "the staged edit is not kept in this browser");

    // The session ends and the browser grant with it. The reconnect help names this page; a new
    // launch in the same tab brings back the page, the draft and, from Agent Commander, the grant.
    check(localStorage.getItem("agentflow.browser"), "the browser grant is missing");
    await fetch("/fixture/expire?remember", {method: "POST"});
    byID("refresh").click();
    await until(() => byID("connection") && text("#connection-message") === "Your local console session has ended.", "an expired session did not show the reconnect help");
    check(text("#reconnect-command") === "agentflow ui --screen configuration" && byID("reconnect-drafts"), "the reconnect help lost the page or the staged edit: " + text("#reconnect-command"));
    reopen(await ticket(), "configuration");
    await until(() => connected() && current() === "flow", () => "the tab did not reconnect: " + text("#connection-message"));
    check(location.hash === "#flow" && staged(), "the reconnect lost the page or the draft: " + location.hash);
    check(sessionStorage.getItem(capKey), "a new launch from Agent Commander did not restore the grant");
    // A launch that carries no grant, as one from a terminal: another actor's grant is dropped, the draft stays.
    reopen(await ticket(), "configuration");
    await until(() => !sessionStorage.getItem(capKey) && connected(), "a launch without a grant kept another actor's grant");
    check(staged(), "a launch without a grant disturbed the draft");

    // The hub sends this tab to the other worktree of the clone.
    await goWorktree("second", "second", "configuration");
    return;
  } catch (error) { result = error.stack || error.message; }
  await fetch("/result", {method: "POST", body: String(result).slice(0, 4000)});
})();
