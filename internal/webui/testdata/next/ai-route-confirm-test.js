"use strict";

// The console's confirm step for a routed draft (phase 10A, PR #198's
// POST /api/ai/draft answer: {confirm, manifest, route, warning}). Before
// Send it shows where the draft would run, the harness that gets the data,
// what asks first and the warning as Agentflow wrote it; Send is described
// by them, they are announced once, and a draft queued on a session says it
// waits for that session's turn and has no Cancel draft.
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
  // React creates its page and controllers after the host session opens.
  const refused = [];
  document.addEventListener("securitypolicyviolation", event => refused.push(event.violatedDirective + " " + (event.blockedURI || "inline")));
  try {
    await until(() => byID("connection-options"), "the console did not ask for a session");
    const launchTicket = await (await fetch("/fixture/ticket", {method:"POST"})).text();
    location.hash = new URLSearchParams({launch:launchTicket,screen:"ai"}).toString();
    await until(() => !byID("connection") && window.aiPage && byID("v-ai")?.classList.contains("on"), "the AI page did not open");
  } catch (error) {
    await fetch("/result", {method:"POST", body:String(error.stack || error.message).slice(0,4000)});
    return;
  }
  const post = (path, body) => fetch("/fixture/stream/" + path,{method:"POST",body});
  // A picture for the checklist, taken only when AGENTFLOW_TEST_SCREENSHOTS names a folder: dark, 1440 wide, one region.
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name,width:"1440",scheme:"dark",clip}),{method:"POST"});
  const drafted = async route => (await (await fetch("/fixture/draft/requests")).json()).filter(item => !route || item.route === route);
  const answer = (route, status, body) => fetch("/fixture/draft/answer?route=" + route + "&status=" + status,{method:"POST",body:JSON.stringify(body)});
  const repo = "3f2a9c1b7d4e5f60";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const frame = (event, seq, data) => "event: " + event + "\n" + (seq ? "id: v1:" + repo + "=" + seq + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  const entry = state => ({projection:"ai",repo,state});
  const overview = {projection:"overview",repo,worktree:"first",state:{branch:"main",head:"1111111",oid:"1111111aaaaaaa1111111aaaaaaa1111111aaaa",detached:false,changed:0,staged:0,unstaged:0,untracked:0,operation:"",config:{valid:true,problems:[]}}};
  const snapshot = (seq, states) => frame("snapshot",seq,{cursor:"v1:" + repo + "=" + seq,states:[overview,...states]});
  const delta = (seq, type, states) => frame("delta",seq,{event:{id:"e" + seq,type,repo,seq},states});

  const ais = n => "ais_" + String(n).repeat(32);
  const confirmID = n => "cf_" + String(n).repeat(32);
  const warning = "This session uses your allow rules. The data in this request was written by others and can make it write without asking.";
  const manifest = () => ({feature:"commit",harness:"claude-acp",harness_name:"Claude Agent",version:"1.2.3",path:"~/bin/claude-acp",worktree:"~/wt/one",branch:"issue-1",started_by:{kind:"person",surface:"console"},
    parts:[{kind:"diff",label:"staged changes",source:"git",bytes:98,original_bytes:98}],bytes:2000,prompt_sha256:"ab".repeat(32),max_duration:180e9,never_sent:["environment values"]});
  const routeSession = {target:"session",session:ais(1),harness:"claude-acp",reason:"A follow-up turn on the session already running in this worktree."};
  const features = [{id:"commit",label:"Commit message",harness:"claude-acp",harness_name:"Claude Agent",available:true}];
  const session = extra => ({id:ais(1),harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/one",worktree_id:"first",branch:"issue-1",state:"running",started_by:"person",home:"real",created_at:at(-60000),
    prompt:"Fix it",items:[{seq:1,time:at(-60000),kind:"prompt",text:"Fix it"}],truncated:false,tool_calls:[],counters:{},turns:1,queued:0,...extra});
  const state = (sessions, drafts) => ({sessions,running:sessions.length,max_running:2,drafts,features,delegations:[],compares:[]});

  const said = () => byID("live-announcer").textContent;
  const note = () => byID("ai-draft-status").textContent;
  const list = byID("ai-draft-confirm"), send = byID("ai-draft-send");
  const armed = () => !list.hidden && !send.hidden && !send.hasAttribute("aria-disabled");
  const going = () => byID("ai-draft-confirm-route");
  const open = () => byID("ai-draft-features").querySelector('[data-feature="commit"] .ai-draft-open');

  let result = "passed";
  try {
    // The React session and AI page were opened above.

    await post("emit",snapshot(1,[entry(state([session()],[]))]));
    await until(() => open(),"the commit feature did not show");

    // An older console sends no route: the confirm step looks as before.
    await answer("draft",200,{confirm:confirmID(1),manifest:manifest()});
    open().click();
    byID("ai-draft-prepare").click();
    await until(() => !list.hidden,"the list did not show");
    check(going().hidden && send.getAttribute("aria-describedby") === "ai-draft-confirm-title ai-draft-confirm-status","a confirm step without a route shows one");
    byID("ai-draft-discard").click();
    byID("live-announcer").textContent = "";

    // A Session route for a session the person started: where, who gets the data, what asks, and the warning verbatim, before Send.
    await answer("draft",200,{confirm:confirmID(2),manifest:manifest(),route:routeSession,warning});
    await answer("confirm",202,{});
    byID("ai-draft-prepare").click();
    await until(() => !list.hidden && !going().hidden,"the route did not show before Send");
    const box = going();
    check(box.textContent.includes("Where it will runA turn of this worktree's session") && box.textContent.includes("Data goes toClaude Agent") && box.textContent.includes("Asks you firstAnything your allow rules do not allow.")
      && box.textContent.includes("Why thereA follow-up turn on the session already running in this worktree.") && box.textContent.includes("Cancel draft cannot stop it: only Cancel session on that session does.")
      && box.querySelector(".ai-warn").textContent === warning,"the route is wrong: " + box.textContent);
    check(box.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING && box.getAttribute("role") === "group" && box.getAttribute("aria-label") === "Where this draft would run"
      && send.getAttribute("aria-describedby") === "ai-draft-confirm-title ai-draft-confirm-route ai-draft-confirm-status","Send is not described by the route, or the route is not before it");
    await until(() => said().includes(warning),"the warning was not announced: " + said());
    const first = said();
    check(first.includes("It would run as a turn of the agentflow session in this worktree.") && first.split(warning).length === 2,"the route was not announced once: " + first);
    // A later render (the countdown) says nothing more.
    byID("live-announcer").textContent = "";
    await new Promise(resolve => setTimeout(resolve,1300));
    check(!said().includes(warning),"the warning was announced again: " + said());

    // Send queues the turn: the console answers 202 with nothing, and the page says where the draft appears and that Cancel draft cannot stop it.
    await until(armed,"Send did not become ready");
    send.click();
    await until(async () => (await drafted("confirm")).length === 1 && list.hidden,"Send was not sent");
    check(note().startsWith("Sent to Claude Agent as a queued turn of the session in this worktree.") && note().includes("when that turn ends") && note().includes("Cancel draft cannot stop it"),"the queued turn is not explained: " + note());
    // The note does not turn into "has not shown up yet" while the turn waits.
    await new Promise(resolve => setTimeout(resolve,1100));
    check(!note().includes("has not shown up yet"),"a queued turn reads as a draft that did not start");
    // The turn's draft arrives when the turn ends, and is selected.
    const turnDraft = {session:ais(1),feature:"commit",harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/one",worktree_id:"first",branch:"issue-1",state:"ready",started_by:"person",created_at:at(-60000),manifest:null,denied:0,turn:2,
      route:{...routeSession,ceiling:""},draft:{session:ais(1),feature:"commit",state:"ready",note:"x",candidates:[]}};
    await post("emit",delta(2,"ai.draft.finished",[entry(state([session({state:"idle",turns:2})],[turnDraft]))]));
    await until(() => aiPage.drafts.selected === ais(1) + ":2" && note() === "","the turn's draft was not taken as the one sent: " + aiPage.drafts.selected + " | " + note());

    // A New route starts a session. Without the session's plan ("start") the page cannot show what the session may use, so it offers no Send and names the command line.
    const lead = () => byID("ai-draft-confirm-lead").textContent, blocked = () => byID("ai-draft-confirm-blocked");
    const routeNew = {target:"new",harness:"claude-acp",reason:""};
    open().click();
    await answer("draft",200,{confirm:confirmID(3),manifest:manifest(),route:routeNew});
    await answer("confirm",202,{});
    byID("ai-draft-prepare").click();
    await until(() => !list.hidden && going().dataset.target === "new","the new route did not show");
    check(going().textContent.includes("Asks you firstEvery write and command.") && !going().querySelector(".ai-warn") && !going().textContent.includes("Cancel draft cannot"),"the new route is wrong: " + going().textContent);
    check(send.hidden && !blocked().hidden && blocked().textContent === "The console did not say what the new session may use, so this page cannot start it. Run agentflow ai draft commit in a terminal instead: it shows the session before it asks you."
      && lead().startsWith("Nothing has been sent yet. Send starts a new session in this worktree, not only a draft:") && !going().querySelector(".ai-draft-start"),"a new session without its plan can be sent: " + blocked().textContent);
    await until(() => said().includes("The console did not say what the new session may use"),"the missing plan was not announced: " + said());
    // Send does nothing even when it is clicked by a script.
    const before = (await drafted("confirm")).length;
    await new Promise(resolve => setTimeout(resolve,1300));
    send.click();
    await new Promise(resolve => setTimeout(resolve,200));
    check((await drafted("confirm")).length === before && !list.hidden,"a new session without its plan was sent");
    byID("ai-draft-discard").click();
    byID("live-announcer").textContent = "";

    // The plan with every field of aisession.Plan, as PR #229 sends it: the facts the terminal prints (printStart), and the rest. Everything is text.
    const hostile = "<img src=x onerror=\"document.title='owned'\"><script>document.title='owned'</script>.md";
    const start = {harness:"claude-acp",harness_name:"Claude Agent",version:"1.2.3",command:"claude-acp",path:"~/bin/claude-acp",args:["--acp","--model=opus 4","$(touch p)"],identity:"sha256:" + "cd".repeat(8),worktree:"~/wt/one",branch:"issue-1",
      started_by:{kind:"person",surface:"console",client:"web"},ceiling:"confirm",home:"isolated",env_names:["PATH","HOME","LANG"],credential_env:["ANTHROPIC_API_KEY"],mcp:false,mcp_skipped:"mcp_skipped",
      limits:{max_running:2,max_duration:1800e9,idle_timeout:300e9,ask_timeout:120e9},control_files:["CLAUDE.md",".claude/settings.json",hostile,"docs/<U+202E>gpj.md"],prompt:"Triage the failed checks of 1111111.\n" + hostile,detached:true,
      resumes:{session:ais(9),turns:3},sandbox:{network:false}};
    await answer("draft",200,{confirm:confirmID(4),manifest:manifest(),route:routeNew,start});
    byID("ai-draft-prepare").click();
    await until(() => !list.hidden && going().querySelector(".ai-draft-start"),"the session's plan did not show");
    const plan = going(), fact = name => [...plan.querySelectorAll(".ai-draft-start > div, .ai-draft-start dt")].map(node => node.tagName === "DT" ? node.parentElement : node).find(node => node.querySelector("dt")?.textContent === name)?.querySelector("dd");
    const items = name => [...fact(name).querySelectorAll("li")].map(node => node.textContent);
    check(lead().startsWith("Nothing has been sent yet. Send starts a new session in this worktree, not only a draft: that session can change files and run commands.") && lead().includes("Discard sends nothing and starts nothing.")
      && send.querySelector(".ai-draft-send-label").textContent === "Start a session and send to Claude Agent" && plan.querySelector(".ai-draft-start-title").textContent === "The session that Send starts","the lead does not say that Send starts a session: " + lead());
    // The changed control files and their warning come first, each as text, with a hidden character Agentflow marked drawn as a mark.
    await picture("ai-draft-start","#ai-draft-confirm-route");
    const warn = plan.querySelector(".ai-draft-start-files");
    check(warn.classList.contains("ai-warn") && warn.querySelector("p").textContent === "Warning: these control files changed. The harness loads them when it starts, before it asks you anything. Read them first."
      && JSON.stringify([...warn.querySelectorAll("li")].map(node => node.textContent)) === JSON.stringify(["CLAUDE.md",".claude/settings.json",hostile,"docs/<U+202E>gpj.md"]) && warn.querySelector(".ai-mark").textContent === "<U+202E>" && [...plan.querySelectorAll(".ai-draft-start-list")].every(node => node.tabIndex === 0 && node.getAttribute("aria-label"))
      && warn.compareDocumentPosition(plan.querySelector(".ai-draft-start")) & Node.DOCUMENT_POSITION_FOLLOWING,"the changed control files are wrong: " + warn.textContent);
    check(fact("Session").textContent === "A new session in this worktree. Every write and command asks you." && fact("Ceiling").textContent === "confirm" && fact("Program").textContent === "~/bin/claude-acp"
      && JSON.stringify(items("Arguments")) === JSON.stringify(["--acp","--model=opus 4","$(touch p)"]) && fact("Home").textContent === "A separate, empty home folder." && JSON.stringify(items("Variables")) === JSON.stringify(["PATH","HOME","LANG"])
      && JSON.stringify(items("Sign-in variables passed to the harness")) === JSON.stringify(["ANTHROPIC_API_KEY"]) && fact("MCP").textContent === "None (mcp_skipped)","the terminal's facts are wrong: " + plan.querySelector(".ai-draft-start").textContent);
    check(fact("Harness").textContent === "Claude Agent (claude-acp), version 1.2.3" && fact("Configured command").textContent === "claude-acp" && fact("Identity").textContent === "sha256:" + "cd".repeat(8) && fact("Worktree").textContent === "~/wt/one"
      && fact("Branch").textContent === "issue-1" && fact("Started by").textContent === "You, from the console (web)" && fact("Limits").textContent === "ends after 30 min; ends after 5 min without activity; a question waits 2 min for your answer; at most 2 sessions at a time."
      && fact("Runs").textContent === "In the background, after this page closes too." && fact("Continues").textContent === JSON.stringify(start.resumes) && fact("Also in the plan: sandbox").textContent === "{\"network\":false}"
      && plan.querySelector(".ai-draft-start-prompt").textContent.includes("<script>") && plan.textContent.includes("This console does not know the fields marked"),"the rest of the plan is wrong: " + plan.querySelector(".ai-draft-start").textContent);
    check(document.title !== "owned" && !byID("page-ai").querySelector("img, script, iframe, a[href^='javascript']"),"text of the plan became part of the page");
    check(!send.hidden && blocked().hidden && send.getAttribute("aria-describedby").includes("ai-draft-confirm-route"),"a whole plan cannot be sent");
    await until(() => said().includes("Send starts a new session in this worktree, not only a draft.") && said().includes("Warning: 4 control files changed. The harness loads them when it starts."),"the session and its warning were not announced: " + said());
    // Send starts it.
    await until(armed,"Send did not become ready for the session");
    send.click();
    await until(async () => (await drafted("confirm")).length === before + 1 && list.hidden,"the session was not sent");

    // A plan the page cannot show as it is (a hidden character Agentflow did not mark, or no program) is not offered either; and one whose ceiling is not "confirm" does not read as asking first.
    for (const [n, odd, shown] of [[5,{...start,control_files:["a\u202eb.md"]},"a\ufffdb.md"],[6,{...start,args:["--acp",7]},"7"],[7,{...start,path:""},"Not reported"],[8,{...start,env_names:"PATH"},"None"]]) {
      open().click();
      await answer("draft",200,{confirm:confirmID(n),manifest:manifest(),route:routeNew,start:odd});
      byID("ai-draft-prepare").click();
      await until(() => !list.hidden && going().querySelector(".ai-draft-start"),"plan " + n + " did not show");
      check(send.hidden && blocked().textContent.startsWith("This page cannot show all of what the new session may use as it is") && going().textContent.includes(shown),"a plan the page cannot show can be sent, " + n + ": " + going().textContent.slice(0,300));
      byID("ai-draft-discard").click();
    }
    open().click();
    await answer("draft",200,{confirm:confirmID(9),manifest:manifest(),route:routeNew,start:{...start,ceiling:"",control_files:["CLAUDE.md"],credential_env:undefined,mcp:true,home:"real",detached:false,args:null,prompt:""}});
    byID("ai-draft-prepare").click();
    await until(() => !list.hidden && going().querySelector(".ai-draft-start"),"the last plan did not show");
    const last = going();
    check(last.textContent.includes("Asks you firstThe plan does not say. Its ceiling is listed below.") && last.textContent.includes("The plan does not say that every write and command asks you.") && last.textContent.includes("CeilingNot reported")
      && last.textContent.includes("Warning: this control file changed. The harness loads it when it starts") && last.textContent.includes("MCPAgentflow's read-only tools.") && last.textContent.includes("HomeYour own home folder, so the harness uses your sign-in.")
      && !last.textContent.includes("Sign-in variables") && last.textContent.includes("RunsIn the foreground.") && last.textContent.includes("ArgumentsNone") && !last.querySelector(".ai-draft-start-prompt") && !send.hidden,"a plan without a ceiling reads as asking first: " + last.textContent);
    byID("ai-draft-discard").click();

    // A.2: a queued turn that is dropped. The session's stream records it, and the page stops waiting at once
    // (it used to wait an hour) and says that no draft was written.
    const older = {seq:2,time:at(-50000),kind:"info",text:"Queued turn 2 was dropped: cancelled.",turn:2,requester:"agent",dropped:{turn:2,code:"cancelled"}};
    await post("emit",delta(3,"ai.session.output",[entry(state([session({state:"running",turns:2,items:[session().items[0],older]})],[]))]));
    open().click();
    await answer("draft",200,{confirm:confirmID("a"),manifest:manifest(),route:routeSession,warning});
    await answer("confirm",202,{});
    byID("ai-draft-prepare").click();
    await until(armed,"Send did not become ready for the second queued turn");
    send.click();
    await until(() => note().startsWith("Sent to Claude Agent as a queued turn"),"the second turn was not queued: " + note());
    // A record that was there before the turn was queued does not count.
    await post("emit",delta(4,"ai.session.turn",[entry(state([session({state:"running",turns:2,queued:1,items:[session().items[0],older]})],[]))]));
    await new Promise(resolve => setTimeout(resolve,200));
    check(note().startsWith("Sent to Claude Agent as a queued turn"),"an older dropped turn ended the wait: " + note());
    byID("live-announcer").textContent = "";
    const dropped = {seq:3,time:at(0),kind:"info",text:"Queued turn 3 was dropped: cancelled.",turn:3,requester:"console",dropped:{turn:3,code:"cancelled"}};
    await post("emit",delta(5,"ai.session.ended",[entry(state([session({state:"ended",code:"cancelled",ended_at:at(0),turns:2,items:[session().items[0],older,dropped]})],[]))]));
    await until(() => note().startsWith("The queued turn never ran"),"the page still waits for a dropped turn: " + note());
    check(note().includes("No draft was written") && byID("ai-draft-status").dataset.state === "bad","the dropped turn is not explained: " + note());
    // The line is said by its own live region, once: it is not also sent to the announcer.
    await new Promise(resolve => setTimeout(resolve,200));
    check(byID("ai-draft-status").getAttribute("role") === "status" && byID("ai-draft-status").getAttribute("aria-live") === "polite" && !said().includes("The queued turn never ran"),"the dropped turn is not said once, by its status line: " + said());
    // The sessions page shows the record in the stream, with the turn, the reason and who asked.
    const gone = [...byID("ai-items").children].filter(node => node.dataset.kind === "dropped");
    check(gone.length === 2 && gone[1].dataset.tone === "warn" && gone[1].textContent === "Never ran Turn 3 was queued and never ran: the session was cancelled first. Asked from this console. Nothing waits for it any longer."
      && gone[0].textContent.includes("Turn 2") && gone[0].textContent.includes("Asked by an agent."),"the stream does not show the dropped turns: " + gone.map(node => node.textContent).join(" | "));
    check(!byID("page-ai").querySelector("img, script, iframe, a[href^=\"javascript:\"]"), "untrusted AI text became markup");
    check(refused.length === 0, "the console policy refused: " + refused.join("; "));
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
