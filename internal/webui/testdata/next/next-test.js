"use strict";

// Checks for the embedded React console (next_browser_test.go). This file is
// the first script of the React console's page and of the current console's
// page, so it hears every refusal of the console's policy.
(() => {
  const refused = [];
  document.addEventListener("securitypolicyviolation", event => refused.push(event.violatedDirective + " " + (event.blockedURI || "inline")));
  const failed = [];
  addEventListener("error", event => failed.push(event.message || "a file failed to load"));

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
  const react = location.pathname === "/w/first/next/";
  const phase = sessionStorage.getItem("fixture.phase") || "";

  // The current console's page: it only passes the tab on, or stays when asked for by its link.
  if (!react) {
    if (phase !== "back") return; // the launch: the page exchanges the ticket and opens the React console
    addEventListener("DOMContentLoaded", async () => {
      let result = "passed";
      try {
        await until(() => !document.getElementById("console-shell").hidden, () => "the current console did not open from the React console's link");
        await new Promise(resolve => setTimeout(resolve, 500));
        check(location.pathname === "/w/first/" && location.hash === "#overview", "the current console did not stay open: " + location.pathname + location.hash);
        check(document.getElementById("nav-next")?.getAttribute("href") === "next/", "the current console has no link to the React console");
        check(refused.length === 0, "the console's policy refused: " + refused.join("; "));
      } catch (error) { result = error.message; }
      await report(result);
    });
    return;
  }

  addEventListener("DOMContentLoaded", async () => {
    let result = "passed";
    try {
      if (!phase) {
        // A browser that never signed in: the page says so and still draws.
        await until(() => text("#stlive").includes("not signed in"), () => "a browser without a session was not told to sign in");
        check(document.querySelectorAll(".node").length === 8, "the flow did not draw without a session");
        // A plain `agentflow ui` opens a launch link for the overview.
        const ticket = await (await fetch("/fixture/ticket", {method: "POST"})).text();
        sessionStorage.setItem("fixture.phase", "launched");
        location.href = "/w/first/#launch=" + encodeURIComponent(ticket) + "&screen=overview";
        return;
      }
      check(phase === "launched", "unexpected phase " + phase);
      // The current console exchanged the ticket and handed this tab over with its session.
      check(sessionStorage.getItem("agentflow.session:/w/first/"), "the launch did not leave a tab session for this worktree");
      check(localStorage.getItem("agentflow.browser"), "the launch did not leave the browser grant");
      check(!location.hash.includes("launch"), "the launch ticket reached the React console's address");
      await until(() => text(".crumb .repo") !== "" && text(".crumb .repo") !== "repository", () => "the repository name did not arrive");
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
      // A screen that has not moved yet says so and links to the same screen of the classic console.
      for (const [view, name] of [["settings", "Settings"], ["plugins", "Plugins"], ["harnesses", "Harnesses"], ["ai", "AI sessions"]]) {
        document.querySelector('#rail button[data-view="' + view + '"]').click();
        await until(() => current() === view && location.hash === "#" + view, () => "the rail did not open " + view);
        const page = document.getElementById("v-" + view);
        check(page.querySelector("h1").textContent === name && page.querySelector("a[data-classic]")?.getAttribute("href") === "../#" + view, "the " + view + " page does not link to the classic console");
        await until(() => document.activeElement === page.querySelector("h1"), () => "the focus did not move to the heading of " + view);
      }
      history.back();
      await until(() => current() === "harnesses", () => "back did not return to the page before: " + location.hash);
      history.forward();
      await until(() => current() === "ai", () => "forward did not return to the page after: " + location.hash);
      location.hash = "#overview";
      await until(() => current() === "overview", () => "the address did not select the page");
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
      // The settings are examples: an edit stays a draft, and Save says it is not connected.
      document.querySelector('.node[data-id="commit"]').click();
      await until(() => document.querySelector('#rbody button[aria-label="Increase Subject length"]'), () => "the inspector did not open");
      document.querySelector('#rbody button[aria-label="Increase Subject length"]').click();
      await until(() => !document.getElementById("save").disabled, () => "the edit did not reach the draft");
      document.getElementById("save").click();
      await new Promise(resolve => setTimeout(resolve, 300));
      check(window.__sdk.use("console").store.get().dialog === null, "the example save dialog opened against a real repository");
      check([...document.querySelectorAll("body *")].some(n => n.children.length === 0 && n.textContent.includes("Saving is not connected")), "Save did not say why it does nothing");
      check(getComputedStyle(document.querySelector(".crumb")).fontFamily.includes("DM Mono") && document.fonts.check('12px "DM Mono"'), "the console's own font did not load");
      check(refused.length === 0, "the console's policy refused: " + refused.join("; "));
      check(failed.length === 0, "page errors: " + failed.join("; "));
      // The link back opens the current console, which does not send the tab here again.
      const back = document.getElementById("classic");
      check(back?.getAttribute("href") === "../#overview", "the React console has no link to the current console");
      sessionStorage.setItem("fixture.phase", "back");
      back.click();
      return;
    } catch (error) { result = error.message; }
    await report(result);
  });
})();
