"use strict";

// Checks for the embedded console (next_browser_test.go). This file is the
// first script of the console's page, so it hears every refusal of the
// console's policy.
(() => {
  const refused = [];
  document.addEventListener("securitypolicyviolation", event => refused.push(event.violatedDirective + " " + (event.blockedURI || "inline")));
  const failed = [];
  addEventListener("error", event => failed.push(event.message || "a file failed to load"));

  // When the theme was first set: the appearance file must set it while the page is still
  // being read, before there is a body to paint.
  const themed = [];
  new MutationObserver(() => {
    if (!themed.length) themed.push({theme: document.documentElement.dataset.theme, state: document.readyState, body: Boolean(document.body)});
  }).observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme"]});

  // What the connection screen said while it stood: the opening phase lasts only until the session answers.
  const stood = [];
  new MutationObserver(() => {
    const title = document.getElementById("connection-title");
    if (!title) return;
    const now = [title.textContent, document.getElementById("connection-message")?.textContent || "", Boolean(document.getElementById("app")?.inert), Boolean(document.getElementById("copy-command")), document.title].join("|");
    if (stood[stood.length - 1] !== now) stood.push(now);
  }).observe(document.documentElement, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["inert"]});

  function check(test, message) { if (!test) throw new Error(message); }
  const trouble = () => (refused.length ? " (policy refused: " + refused.join("; ") + ")" : "") + (failed.length ? " (errors: " + failed.join("; ") + ")" : "");
  async function until(test, message) {
    const end = Date.now() + 8000;
    while (!test()) {
      check(Date.now() < end, message() + trouble());
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }
  const text = selector => document.querySelector(selector)?.textContent || "";
  const report = result => fetch("/result", {method: "POST", body: result});
  // A picture for a person's review; the fixture writes none unless asked.
  // A picture is drawn in the dark theme. The theme is set on the root element only, the way a host page sets it:
  // the console follows and draws its own element. Nothing here writes an attribute that React owns, and the test
  // goes on only when the console shows the theme that was put back.
  const picture = async (name, clip) => {
    const root = document.documentElement, app = () => document.querySelector(".agentflow-ui.af-app"), kept = root.dataset.theme;
    const shows = async theme => { for (let n = 0; n < 200 && app() && app().dataset.theme !== theme; n++) await new Promise(done => setTimeout(done, 25)); };
    root.dataset.theme = "dark";
    await shows("dark");
    try { await fetch("/fixture/shot?" + new URLSearchParams({name, width: "1440", scheme: "dark", clip}), {method: "POST"}); }
    finally { root.dataset.theme = kept; await shows(kept); }
  };
  const phase = sessionStorage.getItem("fixture.phase") || "";

  addEventListener("DOMContentLoaded", async () => {
    let result = "passed";
    try {
      if (!phase) {
        // A browser that never signed in: the page says so and still draws.
        await until(() => text("#stlive").includes("not signed in"), () => "a browser without a session was not told to sign in");
        check(document.querySelectorAll(".node").length === 8, "the flow did not draw without a session");
        // Appearance follows the system until the reader chooses, and is set before the first paint.
        const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
        check(themed[0]?.theme === system && themed[0].state === "loading" && !themed[0].body, "the theme was not set before the first paint: " + JSON.stringify(themed[0]));
        check(text("#appearance").trim() === "System", "the appearance menu does not show System: " + text("#appearance"));
        const choose = async label => {
          document.getElementById("appearance").click();
          await until(() => document.querySelector('.pop[role="listbox"]'), () => "the appearance menu did not open");
          const names = [...document.querySelectorAll('.pop [role="option"]')].map(option => option.textContent);
          check(names.join(",") === "System,Light,Dark", "the appearance menu does not offer System, Light and Dark: " + names.join(","));
          if (label !== "System") await picture("appearance-menu", ".pop");
          [...document.querySelectorAll('.pop [role="option"]')].find(option => option.textContent === label).click();
        };
        const other = system === "dark" ? "light" : "dark";
        await choose(other === "light" ? "Light" : "Dark");
        await until(() => document.documentElement.dataset.theme === other && document.querySelector(".agentflow-ui.af-app").dataset.theme === other, () => "choosing an appearance did not change the theme");
        check(localStorage.getItem("agentflow.appearance") === other, "the choice was not stored under the console's key");
        await choose("System");
        await until(() => document.documentElement.dataset.theme === system, () => "System did not return to the system's theme");
        check(localStorage.getItem("agentflow.appearance") === "system", "System was not stored");
        // Another tab's choice arrives as a storage event.
        dispatchEvent(new StorageEvent("storage", {key: "agentflow.appearance", newValue: other}));
        await until(() => document.documentElement.dataset.theme === other && text("#appearance").trim() !== "System", () => "another tab's choice was not followed");
        // The choice is remembered: the next page load is checked for it below.
        localStorage.setItem("agentflow.appearance", other);
        sessionStorage.setItem("fixture.theme", other);
        // Without a session the reconnect help covers the console: a chat request, the terminal
        // command for the page the address names, copy buttons that report, and no "Try again".
        const byID = id => document.getElementById(id);
        check(byID("connection") && text("#connection-title") === "Reconnect to agentflow" && text("#connection-message") === "Open a local session for this worktree to continue.", "the reconnect help did not open: " + text("#connection-title") + " / " + text("#connection-message"));
        check(byID("app").inert, "the console can be reached under the reconnect help");
        check(text("#chat-prompt") === "Open the agentflow repository overview for this repository." && text("#reconnect-command") === "agentflow ui --screen overview", "the reconnect help names the wrong screen: " + text("#reconnect-command"));
        check(!byID("connection-retry"), "Try again is offered without a session");
        check(document.title === "Reconnect · agentflow", "the page title does not say Reconnect: " + document.title);
        await picture("connection-reconnect", ".conn-card");
        byID("copy-command").click();
        await until(() => ["Command copied.", "Text selected. Use your browser’s Copy command."].includes(text("#connection-feedback")), () => "the copy button did not report: " + text("#connection-feedback"));
        byID("copy-prompt").click();
        await until(() => text("#connection-feedback") === "Chat request copied." || getSelection().toString() === text("#chat-prompt"), () => "the chat request was not copied or selected");
        // A link that was used or never was one: the help says so, the ticket leaves the address
        // and is not shown, and the screen the link names stays the one to reopen.
        location.hash = "launch=invalid-ticket&screen=configuration";
        await until(() => text("#connection-message") === "This one-time link was already used or has expired.", () => "an invalid ticket did not explain recovery: " + text("#connection-message"));
        check(location.hash === "#flow" && !location.href.includes("invalid-ticket"), "a spent ticket stayed in the address: " + location.hash);
        check(!byID("connection").innerText.includes("invalid-ticket"), "an invalid ticket was shown on the screen");
        check(text("#reconnect-command") === "agentflow ui --screen configuration", "the reconnect help lost the screen of the link: " + text("#reconnect-command"));
        // A launch link opened in this tab is accepted here: the ticket leaves the address before
        // it is exchanged, and the screen it names opens.
        const first = await (await fetch("/fixture/ticket", {method: "POST"})).text();
        location.hash = "launch=" + encodeURIComponent(first) + "&screen=plugins";
        await until(() => !location.href.includes("launch"), () => "the launch ticket stayed in the address");
        await until(() => !byID("connection") && !byID("app").inert, () => "the launch link did not open the console: " + text("#connection-message"));
        check(location.hash === "#plugins" && document.querySelector("#rail button[aria-current=page]")?.dataset.view === "plugins", "the launch did not open the screen it names: " + location.hash);
        check(sessionStorage.getItem("agentflow.session:/w/first/") && localStorage.getItem("agentflow.browser"), "the launch left no tab session or browser grant");
        await until(() => text(".crumb .repo") !== "" && text(".crumb .repo") !== "repository" && document.title.endsWith(" · agentflow") && !document.title.startsWith("Reconnect"), () => "the checkout did not load after the launch: " + document.title);
        // The same link again, in a tab that holds a session: the spent ticket is refused, and the
        // session still opens the screen the link names.
        location.hash = "launch=" + encodeURIComponent(first) + "&screen=harnesses";
        await until(() => location.hash === "#harnesses" && !byID("connection") && !byID("app").inert && !byID("refresh").disabled, () => "a tab with a session could not open a spent link: " + location.hash + " " + text("#connection-message"));
        // A screen name the console does not have, such as one of an earlier console, opens the
        // Overview with a note that names it; the note is text and can be dismissed.
        location.hash = "launch=" + encodeURIComponent(first) + "&screen=handoff";
        await until(() => location.hash === "#overview" && text("#navigation-note p") === "This console has no screen named “handoff”. Overview is open instead.", () => "an unknown screen did not open the Overview with a note: " + location.hash + " " + text("#navigation-note"));
        document.querySelector("#navigation-note button").click();
        await until(() => !byID("navigation-note"), () => "the note about an unknown screen could not be dismissed");
        location.hash = "#plugins";
        // The launches read the checkout again; the next step starts once that is done.
        await until(() => document.querySelector("#rail button[aria-current=page]")?.dataset.view === "plugins" && !byID("refresh").disabled && !byID("connection"), () => "the address did not select Plugins again");
        // A session that ends is renewed from the browser grant without a word.
        const before = sessionStorage.getItem("agentflow.session:/w/first/");
        await fetch("/fixture/expire", {method: "POST"});
        byID("refresh").click();
        await until(() => sessionStorage.getItem("agentflow.session:/w/first/") !== before && !byID("refresh").disabled, () => "a valid browser grant did not renew the session");
        check(!byID("connection"), "a renewed session still showed the reconnect help");
        // When the grant has ended too, the session expires: back to the reconnect help, which
        // takes the focus, names this page, and forgets the session and the grant.
        await fetch("/fixture/expire?remember", {method: "POST"});
        byID("refresh").click();
        await until(() => byID("connection") && text("#connection-message") === "Your local console session has ended.", () => "an expired session did not return to the reconnect help");
        check(byID("app").inert && document.activeElement === byID("connection-title"), "the reconnect help did not take the focus");
        check(!sessionStorage.getItem("agentflow.session:/w/first/") && !localStorage.getItem("agentflow.browser"), "an expired session or grant was kept");
        check(text("#reconnect-command") === "agentflow ui --screen plugins" && text("#chat-prompt") === "Open the agentflow plugins page for this repository.", "the reconnect help does not name the page that was open: " + text("#reconnect-command"));
        check(!byID("connection-retry"), "Try again is offered after the session ended");
        await picture("connection-expired", ".conn-card");
        location.hash = "#overview";
        // A plain `agentflow ui` opens a launch link for the overview.
        const ticket = await (await fetch("/fixture/ticket", {method: "POST"})).text();
        sessionStorage.setItem("fixture.phase", "launched");
        // The query makes this a new page load, as a link opened from a terminal is.
        location.href = "/w/first/?opened#launch=" + encodeURIComponent(ticket) + "&screen=overview";
        return;
      }
      if (phase === "retry") {
        // The checkout could not be read, but the session is good: the reconnect help says why
        // and "Try again" reads it again.
        await until(() => document.getElementById("connection-retry"), () => "a failed load did not offer Try again: " + text("#connection-message"));
        check(text("#connection-message") === "the fixture checkout is not ready", "the reconnect help does not say why the load failed: " + text("#connection-message"));
        await picture("connection-retry", ".conn-card");
        document.getElementById("connection-retry").click();
        await until(() => !document.getElementById("connection") && text("#stlive").trim() === "live", () => "Try again did not open the console");
        check(refused.length === 0 && failed.length === 0, "trouble after Try again" + trouble());
        // There is one console: no page or link leads to another.
        check(!document.getElementById("classic") && !document.querySelector("a[data-classic]") && !document.querySelector('a[href^="../"], a[href^="next/"]'), "the console links to another console");
        await report(result);
        return;
      }
      check(phase === "launched", "unexpected phase " + phase);
      // While the console connects, the opening screen covers it.
      check(document.getElementById("connection") ? text("#connection-title") === "Opening your console…" : true, "the opening screen has the wrong title: " + text("#connection-title"));
      // The remembered appearance was applied before the first paint of this load.
      const remembered = sessionStorage.getItem("fixture.theme");
      check(themed[0]?.theme === remembered && themed[0].state === "loading" && !themed[0].body && document.documentElement.dataset.theme === remembered, "the remembered appearance was not applied before the first paint: " + JSON.stringify(themed[0]));
      await until(() => text("#appearance").trim() === (remembered === "light" ? "Light" : "Dark"), () => "the appearance menu does not show the remembered choice: " + text("#appearance"));
      // The console exchanged the ticket of the address it was opened with.
      check(!location.hash.includes("launch"), "the launch ticket stayed in the address");
      await until(() => sessionStorage.getItem("agentflow.session:/w/first/"), () => "the launch did not leave a tab session for this worktree");
      check(localStorage.getItem("agentflow.browser"), "the launch did not leave the browser grant");
      await until(() => text(".crumb .repo") !== "" && text(".crumb .repo") !== "repository", () => "the repository name did not arrive");
      // While the checkout was read, the screen said that it was opening: no message, no reconnect help, and the console under it out of reach.
      check(stood[0] === "Opening your console…||true|false|agentflow · Repository console" && stood.length === 1, "the opening screen was not shown while connecting, or showed more: " + JSON.stringify(stood));
      await until(() => text(".crumb .bt").includes("main"), () => "the branch did not arrive");
      await until(() => text("#stlive").trim() === "live", () => "the stream did not go live: " + text("#stlive"));
      // The commit the stream delivers reaches the bus under its own type and the status bar.
      await until(() => text("#ticker").includes("commit.created") && text("#ticker").includes("feat: add lane layout"), () => "the commit event was not drawn: " + text("#ticker"));
      const seen = window.__sdk.use("stream").store.get().events.find(e => e.type === "commit.created");
      check(seen && seen.source === "daemon" && seen.payload.step === "commit" && seen.worktree === "first", "the commit event was not translated to the bus");
      // Example pages are hidden until they are real: no SDK or Components page in the rail, by
      // address, by command or in the palette, and no example plugin panel in the bottom dock.
      const con = window.__sdk.use("console");
      const rail = [...document.querySelectorAll("#rail button[data-view]")].map(button => button.dataset.view).join(",");
      check(rail === "overview,settings,plugins,harnesses,ai,flow,pipeline,files", "the rail does not list the screens that carry over, or lists an example page: " + rail);
      // The console opens on the Overview. Each page has an address, a new page takes the focus
      // to its heading, and back and forward move between pages.
      const current = () => document.querySelector("#rail button[aria-current=page]")?.dataset.view;
      check(location.hash === "#overview" && current() === "overview" && text("#v-overview h1") === "Overview", "the console did not open on the Overview: " + location.hash);
      for (const [view, name] of [["settings", "Settings"], ["plugins", "Plugins"], ["harnesses", "Harnesses"], ["ai", "AI sessions"]]) {
        document.querySelector('#rail button[data-view="' + view + '"]').click();
        await until(() => current() === view && location.hash === "#" + view, () => "the rail did not open " + view);
        const page = document.getElementById("v-" + view);
        check(page.querySelector("h1").textContent === name, "the " + view + " page has the wrong heading: " + page.querySelector("h1").textContent);
        await until(() => document.activeElement === page.querySelector("h1"), () => "the focus did not move to the heading of " + view);
      }
      history.back();
      await until(() => current() === "harnesses", () => "back did not return to the page before: " + location.hash);
      history.forward();
      await until(() => current() === "ai", () => "forward did not return to the page after: " + location.hash);
      location.hash = "#overview";
      await until(() => current() === "overview", () => "the address did not select the page");
      // The editor's pages and the Overview take the focus to their heading too, and every rail entry has a name.
      for (const view of ["flow", "pipeline", "files", "overview"]) {
        const entry = document.querySelector('#rail button[data-view="' + view + '"]');
        check(Boolean(entry.getAttribute("aria-label")), "the rail entry of " + view + " has no name");
        entry.focus();
        entry.click();
        await until(() => current() === view && location.hash === "#" + view, () => "the rail did not open " + view);
        const heading = document.querySelector("#v-" + view + " h1");
        check(Boolean(heading && heading.textContent.trim()), "the " + view + " page has no heading");
        await until(() => document.activeElement === heading, () => "the focus did not move to the heading of " + view + ": it is on " + (document.activeElement?.id || document.activeElement?.localName));
      }
      for (const view of ["sdk", "components"]) {
        let opened = false;
        try { opened = con.go({view}) !== false; } catch { /* refused */ }
        check(!opened && con.store.get().view !== view, "the example page " + view + " opened by command");
      }
      con.palette({open: true});
      await until(() => document.querySelector(".pal input"), () => "the command palette did not open");
      const options = () => [...document.querySelectorAll('.pal [role="option"] span:first-child')].map(span => span.textContent);
      const groups = () => [...document.querySelectorAll(".pal .gh")].map(head => head.textContent);
      check(options().includes("Flow") && options().includes("Plugins"), "the palette does not list the pages: " + options().join(", "));
      check(!options().includes("SDK") && !options().includes("Components"), "the palette lists an example page");
      const search = document.querySelector(".pal input");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, "sdk");
      search.dispatchEvent(new Event("input", {bubbles: true}));
      await until(() => !options().includes("Flow"), () => "the palette did not search");
      check(!options().includes("SDK") && !groups().includes("SDK commands") && !groups().includes("Views"), "a search for sdk found an example page: " + groups().join(", "));
      con.palette({open: false});
      await until(() => !document.querySelector(".pal"), () => "the command palette did not close");
      const panels = con.panels();
      check(panels.length > 0 && panels.every(panel => !panel.from && !["cost", "learning", "calendar"].includes(panel.id)), "the bottom dock has an example plugin panel: " + panels.map(panel => panel.id).join(", "));
      check(!window.__sdk.has("creator") && window.__sdk.use("plugins").installedList().length === 0 && window.__sdk.use("plugins").marketList().length === 0, "an example plugin or the plugin creator is in the real console");
      check(![...document.querySelectorAll('[role="tab"]')].some(tab => /CI cost|Learning|Release calendar/.test(tab.textContent)), "an example plugin panel has a tab");
      // The flow editor works on the repository's files: an edit becomes a draft of its file, and Save opens the review.
      document.querySelector('.node[data-id="commit"]').click();
      await until(() => document.querySelector('#rbody button[aria-label="Increase Subject length"]'), () => "the inspector did not open");
      document.querySelector('#rbody button[aria-label="Increase Subject length"]').click();
      await until(() => !document.getElementById("save").disabled, () => "the edit did not reach the draft");
      document.getElementById("save").click();
      await until(() => window.__sdk.use("console").store.get().dialog !== null && document.getElementById("commit-title") && document.getElementById("file"), () => "Save did not open the review of the repository file");
      check(!document.getElementById("published") || document.getElementById("published").hidden !== false || !document.getElementById("published").textContent, "the change was published without a review");
      window.__sdk.use("console").close();
      await until(() => window.__sdk.use("console").store.get().dialog === null, () => "the review did not close");
      check(getComputedStyle(document.querySelector(".crumb")).fontFamily.includes("DM Mono") && document.fonts.check('12px "DM Mono"'), "the console's own font did not load");
      check(refused.length === 0, "the console's policy refused: " + refused.join("; "));
      check(failed.length === 0, "page errors: " + failed.join("; "));
      // Next: a load that fails with a good session.
      await fetch("/fixture/expire?down", {method: "POST"});
      sessionStorage.setItem("fixture.phase", "retry");
      location.reload();
      return;
    } catch (error) { result = error.message; }
    await report(result);
  });
})();
