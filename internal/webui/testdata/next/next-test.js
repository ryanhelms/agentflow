"use strict";

// Checks for the embedded React console (next_browser_test.go). This file is
// the page's first script, so it hears every refusal of the console's policy.
(() => {
  const refused = [];
  document.addEventListener("securitypolicyviolation", event => refused.push(event.violatedDirective + " " + (event.blockedURI || "inline")));
  const failed = [];
  addEventListener("error", event => failed.push(event.message || "a file failed to load"));

  function check(test, message) { if (!test) throw new Error(message); }
  async function until(test, message) {
    const end = Date.now() + 8000;
    while (!test()) {
      check(Date.now() < end, message + (refused.length ? " (policy refused: " + refused.join("; ") + ")" : "") + (failed.length ? " (errors: " + failed.join("; ") + ")" : ""));
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }
  const text = selector => document.querySelector(selector)?.textContent || "";

  addEventListener("DOMContentLoaded", async () => {
    let result = "passed";
    try {
      const phase = sessionStorage.getItem("fixture.phase");
      if (!phase) {
        // A browser the current console never signed in: the page says so and asks for nothing more.
        await until(() => text("#stlive").includes("not signed in"), "a browser without a grant was not told to sign in");
        check(document.querySelectorAll(".node").length === 8, "the flow did not draw without a session");
        localStorage.setItem("agentflow.browser", await (await fetch("/fixture/grant", {method: "POST"})).text());
        sessionStorage.setItem("fixture.phase", "signed-in");
        location.reload();
        return;
      }
      // The grant becomes a tab session, the worktree's facts replace the placeholders, the stream goes live.
      await until(() => text(".crumb .repo") !== "" && text(".crumb .repo") !== "repository", "the repository name did not arrive");
      await until(() => text(".crumb .bt").includes("main"), "the branch did not arrive");
      await until(() => text("#stlive").trim() === "live", "the stream did not go live: " + text("#stlive"));
      check(sessionStorage.getItem("agentflow.session:/w/first/"), "the tab session was not kept for this worktree");
      check(document.getElementById("preview")?.getAttribute("href") === "../", "the preview does not link to the current console");
      // The commit the stream delivers reaches the bus under its own type and the status bar.
      await until(() => text("#ticker").includes("commit.created") && text("#ticker").includes("feat: add lane layout"), "the commit event was not drawn: " + text("#ticker"));
      const seen = window.__sdk.use("stream").store.get().events.find(e => e.type === "commit.created");
      check(seen && seen.source === "daemon" && seen.payload.step === "commit" && seen.worktree === "first", "the commit event was not translated to the bus");
      // The settings are examples: an edit stays a draft, and Save says it is not connected.
      document.querySelector('.node[data-id="commit"]').click();
      await until(() => document.querySelector('#rbody button[aria-label="Increase Subject length"]'), "the inspector did not open");
      document.querySelector('#rbody button[aria-label="Increase Subject length"]').click();
      await until(() => !document.getElementById("save").disabled, "the edit did not reach the draft");
      document.getElementById("save").click();
      await new Promise(resolve => setTimeout(resolve, 300));
      check(window.__sdk.use("console").store.get().dialog === null, "the example save dialog opened against a real repository");
      check([...document.querySelectorAll("body *")].some(n => n.children.length === 0 && n.textContent.includes("Saving is not connected")), "Save did not say why it does nothing");
      check(getComputedStyle(document.querySelector(".crumb")).fontFamily.includes("DM Mono") && document.fonts.check('12px "DM Mono"'), "the console's own font did not load");
      check(refused.length === 0, "the console's policy refused: " + refused.join("; "));
      check(failed.length === 0, "page errors: " + failed.join("; "));
    } catch (error) { result = error.message; }
    await fetch("/result", {method: "POST", body: result});
  });
})();
