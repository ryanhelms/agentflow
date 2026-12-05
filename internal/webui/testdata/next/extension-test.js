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
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
