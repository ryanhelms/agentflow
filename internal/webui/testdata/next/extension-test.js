"use strict";

// Checks that the React console is extended by registering, not by editing
// its core (TestNextExtensionPointsBrowser). One check per extension point
// named in docs/plans/react-console/architecture.md.

(async () => {
  const byID = id => document.getElementById(id);
  function check(test, message) { if (!test) throw new Error(message); }
  async function until(test, message) {
    const end = Date.now() + 8000;
    while (!(await test())) {
      check(Date.now() < end,message);
      await new Promise(resolve => setTimeout(resolve,20));
    }
  }

  let result = "passed";
  try {
    await until(() => byID("connection-options"),"the console did not ask for a session");
    const ticket = await (await fetch("/fixture/ticket",{method:"POST"})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:"overview"}).toString();
    await until(() => !byID("connection") && byID("approvals-panel") && byID("activity-panel"),"the overview did not open");
    const sdk = window.__sdk;

    // An Overview panel: registered in the seam, drawn in its order, gone when taken away.
    const sections = () => [...byID("page-overview").children].map(node => node.id || node.dataset.panel || node.className);
    const remove = sdk.port("overview").contribute("console.overview.panel","deploys",{id:"deploys",order:15,Panel:() => "Deploys panel from a plugin"});
    await until(() => byID("page-overview").textContent.includes("Deploys panel from a plugin"),"a registered Overview panel is not drawn");
    const text = byID("page-overview").innerText;
    check(text.indexOf("Approvals") < text.indexOf("Deploys panel from a plugin") && text.indexOf("Deploys panel from a plugin") < text.indexOf("Activity"),"the registered panel is not drawn in its order: " + sections().join());
    remove();
    await until(() => !byID("page-overview").textContent.includes("Deploys panel from a plugin"),"a panel taken out of the seam is still drawn");
    check(byID("approvals-panel") && byID("activity-panel"),"taking one panel away removed another");

    // A page: registered in the console.screen seam, it gets a rail entry in its order, a count, a number key and an address; gone when taken away.
    const rail = () => [...byID("rail").querySelectorAll("button[data-view]")].map(node => node.dataset.view);
    const builtIn = rail().join();
    const removeScreen = sdk.port("screens").contribute("console.screen","deploys",{id:"deploys",name:"Deploys",icon:"layers",order:25,
      Page:() => "Deploys page from a plugin",useAttention:() => ({n:2,label:", 2 deploys wait"})});
    await until(() => rail().includes("deploys"),"a registered page has no rail entry");
    check(rail().join() === builtIn.replace("settings,plugins","settings,deploys,plugins"),"the registered page is not in its order on the rail: " + rail().join());
    const entry = byID("rail").querySelector("button[data-view=deploys]");
    check(entry.getAttribute("aria-label") === "Deploys, 2 deploys wait" && byID("deploys-nav-count").textContent === "2" && !byID("deploys-nav-count").hidden && entry.dataset.key === "3","the registered page's rail entry has no count, name or key");
    entry.click();
    await until(() => document.body.innerText.includes("Deploys page from a plugin") && location.hash === "#deploys" && entry.getAttribute("aria-current") === "page","the registered page did not open");
    location.hash = "#overview";
    await until(() => byID("rail").querySelector("button[data-view=overview]").getAttribute("aria-current") === "page","the address did not leave the registered page");
    location.hash = "#deploys";
    await until(() => entry.getAttribute("aria-current") === "page","the address does not open the registered page");
    removeScreen();
    await until(() => !rail().includes("deploys") && byID("rail").querySelector("button[data-view=overview]").getAttribute("aria-current") === "page","a page taken out of the seam stays, or the console did not go back to its first page");
    check(rail().join() === builtIn && !document.body.innerText.includes("Deploys page from a plugin"),"taking one page away changed another");
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
