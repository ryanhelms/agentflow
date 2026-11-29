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
  const post = (path, body) => fetch("/fixture/stream/" + path,{method:"POST",body});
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
    await until(() => !byID("connection-options").hidden,"the console did not ask for a session");
    const ticket = await (await fetch("/fixture/ticket",{method:"POST"})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:"overview"}).toString();
    await until(() => !byID("console-shell").hidden && !byID("page-overview").hidden,"the overview did not open");
    document.querySelector('.rail nav a[data-page="ai"]').click();
    await until(() => !byID("page-ai").hidden,"the AI sessions page did not open");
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

    // A New route has no warning and always asks first.
    open().click();
    await answer("draft",200,{confirm:confirmID(3),manifest:manifest(),route:{target:"new",harness:"claude-acp",reason:""}});
    byID("ai-draft-prepare").click();
    await until(() => !list.hidden && going().dataset.target === "new","the new route did not show");
    check(going().textContent.includes("Asks you firstEvery write and command.") && !going().querySelector(".ai-warn") && !going().textContent.includes("Cancel draft cannot"),"the new route is wrong: " + going().textContent);
    byID("ai-draft-discard").click();
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
