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

    // A Settings control: registered in the console.settings.widget seam, a field that names its kind gets it, and it reports edits like every control; gone when taken away.
    const W = window.AgentflowSettingsWidgets;
    const colour = {schema:{type:"string"},meta:{widget:"colour"}};
    const kinds = W.kinds.join();
    check(W.kindOf(colour) === "text","an unknown kind does not fall back to the control its schema implies");
    let edit = null;
    const removeWidget = sdk.port("settings").contribute("console.settings.widget","colour",{kind:"colour",Control:props => { edit = props.onChange; return "Colour control from a plugin: " + props.value; }});
    check(W.kindOf(colour) === "colour" && W.kinds.join() === kinds + ",colour","a registered control is not chosen for its kind: " + W.kinds.join());
    const seen = [];
    const made = W.create(colour,{id:"colour-bench",label:"Colour",suggest:() => [],change:next => seen.push(next)});
    made.set("teal");
    check(made.kind === "colour" && made.node.textContent === "Colour control from a plugin: teal","the registered control is not drawn with its value: " + made.node.textContent);
    edit({value:"plum"});
    check(seen.length === 1 && seen[0].value === "plum" && made.get() === "plum" && made.node.textContent.endsWith("plum"),"the registered control's edit did not reach the page");
    made.node.remove();
    removeWidget();
    check(W.kindOf(colour) === "text" && W.kinds.join() === kinds,"a control taken out of the seam is still chosen");

    // A view of the AI sessions page: registered in the console.ai.view seam, it is drawn at its place among the views
    // with its entry in the "Further down this page" line; gone when taken away.
    location.hash = "#ai";
    await until(() => byID("page-ai") && byID("ai-history") && byID("ai-history-usage"),"the AI sessions page did not open");
    const page = byID("page-ai"), jumps = page.querySelector(".ai-delegate-jumps");
    const removeView = sdk.port("ai").contribute("console.ai.view","reviews",{id:"reviews",order:850,View:() => "Reviews view from a plugin",Jump:() => "Reviews jump from a plugin"});
    await until(() => page.textContent.includes("Reviews view from a plugin") && jumps.textContent.includes("Reviews jump from a plugin"),"a registered view of the AI sessions page is not drawn");
    const place = [...page.childNodes].findIndex(node => node.textContent === "Reviews view from a plugin"), nodes = [...page.childNodes];
    check(place > nodes.indexOf(byID("ai-history")) && place < nodes.indexOf(byID("ai-history-usage")),"the registered view is not at the place its order names");
    removeView();
    await until(() => !page.textContent.includes("Reviews view from a plugin") && !jumps.textContent.includes("Reviews jump from a plugin") && byID("ai-history") && byID("ai-history-usage"),"a view taken out of the seam stays, or took another with it");

    // A permission-card kind: registered in the console.ai.ask seam, a request of that kind is drawn with it, in the card that
    // keeps its heading, its clock and its two buttons; gone when taken away.
    const repo = "3f2a9c1b7d4e5f60";
    const overview = {projection:"overview",repo,worktree:"first",state:{branch:"main",head:"1111111",oid:"1111111aaaaaaa1111111aaaaaaa1111111aaaa",detached:false,changed:0,staged:0,unstaged:0,untracked:0,operation:"",config:{valid:true,problems:[]}}};
    const ask = {id:"ask_1111111111111111",kind:"terminal",title:"Run the tests",line:"go test ./...",cwd:"",program:"/usr/local/go/bin/go",env_names:[],env:[],reason:"terminal",can_allow:true,
      expires_at:new Date(Date.now() + 280000).toISOString(),fingerprint:"a".repeat(64)};
    const session = {id:"ais_" + "1".repeat(32),harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/one",state:"waiting",started_by:"person",created_at:new Date().toISOString(),prompt:"x",items:[],tool_calls:[],asks:[ask],counters:{}};
    await fetch("/fixture/stream/emit",{method:"POST",body:"event: snapshot\nid: v1:" + repo + "=9\ndata: " + JSON.stringify({cursor:"v1:" + repo + "=9",states:[overview,{projection:"ai",repo,state:{sessions:[session],running:1,max_running:2}}]}) + "\n\n"});
    await until(() => byID("ai-ask-list")?.children.length === 1,"the request did not show");
    const card = byID("ai-ask-list").children[0], names = () => [...card.querySelectorAll(".ai-ask-actions button")].map(node => node.textContent).join();
    check(card.querySelector(".ai-ask-resolved") && !card.textContent.includes("from a plugin"),"a command request is not drawn with the built-in body");
    const removeAsk = sdk.port("ai").contribute("console.ai.ask","plugin-terminal",{kind:"terminal",Body:props => "Command card from a plugin: " + props.ask.line + " in " + props.worktree});
    await until(() => card.textContent.includes("Command card from a plugin: go test ./... in ~/wt/one"),"a registered card body is not drawn for its kind");
    check(byID("ai-ask-list").children[0] === card && !card.querySelector(".ai-ask-resolved") && card.querySelector(".ai-ask-title").textContent === "Run a command" && names() === "Reject,Allow once"
      && card.querySelector('[data-part="time"]').textContent.startsWith("Answer within "),"the registered body replaced the card's heading, clock or buttons: " + card.textContent.slice(0,300));
    removeAsk();
    await until(() => card.querySelector(".ai-ask-resolved") && !card.textContent.includes("from a plugin"),"a card body taken out of the seam is still drawn");
    check(card.isConnected && names() === "Reject,Allow once","taking the card body away changed the card");
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
