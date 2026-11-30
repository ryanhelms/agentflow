"use strict";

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
  const sent = async () => (await fetch("/fixture/ai/requests")).json();
  const repo = "3f2a9c1b7d4e5f60";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const frame = (event, seq, data) => "event: " + event + "\n" + (seq ? "id: v1:" + repo + "=" + seq + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  const entry = state => ({projection:"ai",repo,state});
  const overview = {projection:"overview",repo,worktree:"first",state:{branch:"main",head:"1111111",oid:"1111111aaaaaaa1111111aaaaaaa1111111aaaa",detached:false,changed:0,staged:0,unstaged:0,untracked:0,operation:"",config:{valid:true,problems:[]}}};
  const snapshot = (seq, states) => frame("snapshot",seq,{cursor:"v1:" + repo + "=" + seq,states:[overview,...states]});
  const delta = (seq, type, states) => frame("delta",seq,{event:{id:"e" + seq,type,repo,seq},states});

  // AIState.Drafts of standup, eod and ci with ai.Draft's report, candidate
  // and findings ("Phase 10B report features", "Phase 10B CI triage"), as
  // lanes 10B.1 and 10B.2 send them.
  const ais = n => "ais_" + String(n).padStart(32,"0");
  const hostile = "<img src=x onerror=\"document.title='owned'\"><script>document.title='owned'</script> [click](javascript:alert(1)) https://evil.example/x";
  const fresh = {target:"draft",harness:"claude-acp",reason:"A fresh draft session in an empty folder: it cannot change files."};
  const draft = (n, feature, result = {}, extra = {}) => ({session:ais(n),feature,harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/x",worktree_id:"first",branch:"issue-" + n,state:"ready",started_by:"person",created_at:at(-60000 * n),ended_at:at(-60000 * n + 30000),
    manifest:null,denied:0,turn:0,route:fresh,draft:{session:ais(n),feature,state:"ready",finished:at(-60000 * n + 30000),note:"x",candidates:[],...result},...extra});
  const listed = (n, extra = {}) => ({id:ais(n),harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/x",worktree_id:"first",branch:"issue-" + n,state:"idle",started_by:"person",client:"cli",home:"real",created_at:at(-900000),
    prompt:"Work",items:[],truncated:false,tool_calls:[],counters:{tools:0,asks:0,allowed:0,denied:0},turns:2,queued:0,...extra});
  const features = ["commit","standup","eod","ci"].map(id => ({id,label:id,harness:"claude-acp",harness_name:"Claude Agent",available:true}));
  const state = (drafts, extra = {}) => ({sessions:[],running:0,max_running:2,drafts,features,delegations:[],compares:[],history:[],usage:{since:at(-86400000),sessions:0,rows:[]},...extra});
  const report = "Yesterday: merged the quota check.\nToday: " + hostile + "\n‮hidden";
  const notes = {operation:"eod.post",tool:"agentflow_eod_post",cli:["agentflow","eod","post","PROJ-1=Fixed $(touch p) the 'quota' check","PROJ-2=Reviewed"],
    fields:[{name:"note",label:"Note for PROJ-1",value:"Fixed $(touch p) the 'quota' check"},{name:"note",label:"Note for PROJ-2",value:"Reviewed"}]};
  const findings = [
    {target:{index:1,kind:"file",id:"internal/a.go",label:"internal/a.go"},line:14,severity:"high",title:"The test reads a file that CI does not have " + hostile,detail:"go test fails with: open testdata/x.json: no such file.\n" + hostile},
    {severity:"medium",title:"The lint job uses another Go version"},
    {target:{index:2,kind:"file",label:"b<U+202E>.go"},severity:"low",title:"Unused import"},
    {severity:"note",title:"The deploy check was skipped"},
    {severity:"urgent",title:"A severity this console does not know"},
    {severity:"high",title:""},null
  ];
  const routed = {target:"session",session:ais(7),harness:"claude-acp",ceiling:"",reason:"A follow-up turn on the session already running in this worktree."};

  const page = byID("page-ai"), box = byID("ai-report"), body = byID("ai-report-item-body");
  const rows = () => [...byID("ai-report-list").querySelectorAll(".ai-row")];
  const row = key => byID("ai-report-list").querySelector('.ai-row[data-report="' + key + '"]');
  const said = () => byID("live-announcer").textContent;
  const tag = () => byID("ai-report-item-state").textContent;
  const name = () => byID("ai-report-item-name").textContent;
  const visible = node => Boolean(node) && node.closest("[hidden]") === null;
  const commands = within => [...(within || box).querySelectorAll(".ai-command code")].filter(visible).map(node => node.textContent);
  const button = (text, within = body) => [...within.querySelectorAll("button")].find(node => node.textContent === text && visible(node));
  const found = within => [...within.querySelectorAll(".ai-report-finding")].map(node => [node.dataset.severity,node.querySelector(".ai-report-severity").textContent,node.querySelector(".ai-report-place").textContent,Boolean(node.querySelector(".ai-report-detail"))]);
  // Untrusted text may never become an element of the page.
  const inert = () => document.title !== "owned" && !page.querySelector("img, script, iframe, a[href^='javascript'], a[href^='http']");

  let result = "passed";
  try {
    await until(() => !byID("connection-options").hidden,"the console did not ask for a session");
    const ticket = await (await fetch("/fixture/ticket",{method:"POST"})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:"overview"}).toString();
    await until(() => !byID("console-shell").hidden && !byID("page-overview").hidden,"the overview did not open");
    document.querySelector('.rail nav a[data-page="ai"]').click();
    await until(() => !page.hidden,"the AI sessions page did not open");
    // Every request the page makes from here on is counted, whatever makes it; the fixture's own are left out.
    performance.setResourceTimingBufferSize(5000);
    // Only requests that start after this moment count: one the console made while it opened may finish later.
    const mark = performance.now();
    const started = () => performance.getEntriesByType("resource").filter(item => item.startTime > mark && !/\/fixture\/|\/result$/.test(item.name));
    const requests = () => started().length;
    // The counter counts a request once its answer has been read to the end.
    const probe = requests();
    await (await fetch("style.css?counted")).text();
    await until(() => requests() === probe + 1,"the request counter does not count a request");
    const opened = requests();
    check(box.hidden && byID("ai-report-jump").hidden,"the view shows before the first state");

    // The reader is defensive, and a result without a report, a summary or a finding draws nothing.
    const A = AgentflowAIReport, k = {record:v => v !== null && typeof v === "object" && !Array.isArray(v) ? v : null,list:v => Array.isArray(v) ? v : [],text:v => typeof v === "string" ? v : "",shown:(v, max) => (typeof v === "string" ? v : "").trim().slice(0,max),
      exact:v => v,pick:(v, known, fallback = "") => known.includes(v) ? v : fallback,count:v => Number.isSafeInteger(v) && v > 0 ? v : 0};
    const odd = A.read(k,{report:7,summary:null,findings:[{severity:"x",title:"T",line:-3,target:"y",detail:9},{title:5},null,"z"]});
    check(A.read(k,null) === null && A.read(k,"x") === null && odd.report === "" && odd.summary === "" && odd.findings.length === 1 && odd.findings[0].severity === "unknown" && odd.findings[0].file === "" && odd.findings[0].line === 0 && odd.findings[0].detail === ""
      && A.parts(null,{}).length === 0 && A.parts({report:"",summary:"",findings:[]},{}).length === 0 && A.read(k,{findings:Array(60).fill({severity:"low",title:"t"})}).more === 10,"a damaged result is not read safely: " + JSON.stringify(odd));

    // Nothing drafted yet: the view says so and points to the draft view.
    await post("emit",snapshot(1,[entry(state([draft(9,"commit")]))]));
    await until(() => !box.hidden,"the view did not show with the first state");
    check(visible(byID("ai-report-empty")) && !visible(byID("ai-report-results")) && byID("ai-report-jump").textContent === "Reports" && !box.querySelector("form, input, select, textarea"),"the empty view is wrong");
    byID("ai-report-jump").click();
    check(document.activeElement === byID("ai-report-title"),"the jump did not move focus to the view");
    byID("ai-report-request").click();
    check(document.activeElement === byID("ai-draft-title"),"Draft with AI did not move focus to the draft view");
    // The draft view offers the three report features (ai.Features() order).
    check(JSON.stringify([...byID("ai-draft-features").querySelectorAll("h3")].map(node => node.textContent)) === JSON.stringify(["commit","standup","eod","ci"]) && byID("ai-draft-features").querySelectorAll(".ai-draft-open").length === 4,"the draft view drops a report feature");

    // A standup summary: the report as text, with what the model wrote kept in its own box.
    await post("emit",snapshot(2,[entry(state([draft(1,"standup",{report}),draft(2,"eod",{candidates:[notes]}),draft(9,"commit"),
      draft(3,"ci",{summary:"Two checks failed. " + hostile,findings},{session:ais(7),turn:2,route:routed}),draft(4,"ci",{summary:"One check failed.",findings:[findings[1]]},{route:{target:"new",harness:"claude-acp",ceiling:"confirm",reason:"x"}}),
      draft(5,"standup",{},{state:"running",draft:undefined,ended_at:undefined})],{sessions:[listed(7,{changed_files:["internal/a.go","b<U+202E>.go",hostile]})],history:[{session:ais(4),kind:"",changed_files:3}]}))]));
    await until(() => rows().length === 5,"the reports did not show");
    // A report that arrives is announced by the draft view as what it is, never as "0 candidates".
    await until(() => said().includes("CI failure triage draft from turn 2: ready to read, 5 findings"),"a report was not announced as what it is: " + said());
    check(!said().includes("0 candidates"),"a report is announced as no candidates: " + said());
    // The one being written is chosen; the commit draft is not a report.
    check(byID("ai-report-jump").textContent === "Reports (5)" && byID("ai-report-summary").textContent === "5 reports · 1 being written." && row(ais(5)).getAttribute("aria-current") === "true" && tag() === "Writing" && name() === "Standup summary"
      && body.textContent.includes("The report shows here when the harness has written it.") && !body.querySelector(".ai-report-said") && !row(ais(9)) && row(ais(7) + ":2").textContent.includes("turn 2"),"the list is wrong: " + byID("ai-report-summary").textContent);
    row(ais(1)).click();
    const text = body.querySelector(".ai-report-text");
    check(document.activeElement === byID("ai-report-item-title") && tag() === "Ready to read" && body.querySelector(".ai-said-label").textContent.startsWith("Written by the model.") && text.textContent.includes("<script>") && text.textContent.includes("�hidden") && text.tabIndex === 0
      && text.getAttribute("aria-label") === "Report of the standup summary, written by the model" && !button("Copy text") && body.textContent.includes("not offered to copy") && !body.textContent.includes("has no report")
      && body.querySelector(".ai-report-route").textContent.includes("A fresh draft session") && !body.querySelector(".ai-report-files-title") && commands(body).length === 0,"the standup summary is wrong: " + body.textContent.slice(0,300));

    // End-of-day notes: each note as text, and the candidate's command quoted for a shell. Nothing is posted.
    row(ais(2)).click();
    const line = aiPage.drafts.read.draft(draft(2,"eod",{candidates:[notes]})).result.candidates[0].command;
    check(name() === "End-of-day notes" && [...body.querySelectorAll(".ai-report-name")].map(node => node.textContent).join("|") === "Note for PROJ-1|Note for PROJ-2" && body.querySelectorAll(".ai-report-note").length === 2 && button("Copy text")
      && JSON.stringify(commands(body)) === JSON.stringify([line]) && line.startsWith("agentflow eod post ") && !line.includes(" $(touch p) the 'quota'") && button("Copy command") && body.textContent.includes("Nothing is posted until you run it. This page runs nothing."),"the end-of-day notes are wrong: " + JSON.stringify(commands(body)));

    // A CI triage a session received: the findings, where the work went, the allow-rules warning and the session's changed files.
    row(ais(7) + ":2").click();
    check(name() === "CI failure triage" && body.querySelector(".ai-report-count").textContent === "5 findings" && JSON.stringify(found(body)) === JSON.stringify([["high","High","In internal/a.go, line 14",true],["medium","Medium","About the change as a whole",false],
      ["low","Low","In b<U+202E>.go",false],["note","Note","About the change as a whole",false],["unknown","Unknown severity","About the change as a whole",false]]) && body.querySelector(".ai-report-detail").textContent.includes("<img src=x"),"the findings are wrong: " + JSON.stringify(found(body)));
    const route = body.querySelector(".ai-report-route");
    check(route.textContent.includes("A turn of this worktree's session") && route.textContent.includes("Turn 2 of the session") && route.textContent.includes(ais(7)) && route.querySelector(".ai-warn").textContent.startsWith("This session uses your allow rules.")
      && byID("ai-report-item-detail").textContent.includes("the session that received the work may have changed files") && !byID("ai-report-item-detail").textContent.includes("Nothing has been applied")
      && route.textContent.includes("3 files changed in the worktree so far. The list is the whole session's, not only this turn's.") && route.querySelectorAll(".ai-report-files li").length === 3 && route.querySelector(".ai-report-files").tabIndex === 0
      && route.querySelector(".ai-report-files .ai-mark") && button("Show the session"),"where the work went is wrong: " + route.textContent);
    button("Show the session").click();
    check(aiPage.selected === ais(7) && document.activeElement === byID("ai-session-title"),"Show the session did not open the stream view");

    // A CI triage a new session received that this page does not list: the count history kept, and the command that shows the session.
    row(ais(4)).click();
    const fresher = body.querySelector(".ai-report-route");
    check(fresher.textContent.includes("A new session in this worktree") && fresher.textContent.includes("asks you before every write and command") && !fresher.querySelector(".ai-warn") && !button("Show the session")
      && fresher.textContent.includes("3 files changed in the worktree when the session ended.") && JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai status " + ais(4)]),"a session this page does not list is wrong: " + fresher.textContent);

    // The same report reads the same in the draft view, which no longer says that it has no candidate.
    button("Show the draft").click();
    const item = byID("ai-draft-item-body");
    // The draft view does not say that nothing was applied of a CI triage a session received; of a draft session's it still does.
    check(byID("ai-draft-item-detail").textContent.includes("the session that received the work may have changed files") && !byID("ai-draft-item-detail").textContent.includes("Nothing has been applied")
      && AgentflowAIDraft.stateView({state:"ready",feature:"ci",route:{target:"draft"}}).detail.endsWith("Nothing has been applied.") && AgentflowAIDraft.stateView({state:"ready",feature:"commit",route:{target:"session"}}).detail.endsWith("Nothing has been applied."),"the draft view says that nothing was applied: " + byID("ai-draft-item-detail").textContent);
    check(aiPage.drafts.selected === ais(4) && document.activeElement === byID("ai-draft-item-title") && item.querySelector(".ai-report-said") && item.querySelectorAll(".ai-report-finding").length === 1 && !item.textContent.includes("The draft has no candidate."),"the draft view does not show the findings");
    aiPage.drafts.select(ais(1),true);
    check(item.querySelector(".ai-report-text").textContent.includes("<script>") && !item.textContent.includes("0 candidates") && !item.textContent.includes("The draft has no candidate.") && byID("ai-draft-item-name").textContent.includes("Standup summary"),"the draft view does not show the report: " + item.textContent.slice(0,200));
    aiPage.drafts.select(ais(2),true);
    check(item.querySelector(".ai-draft-candidate-title").textContent === "End-of-day notes" && item.querySelector(".ai-draft-command code").textContent === line,"the draft view does not show the end-of-day candidate");

    // On Windows no command is offered; a report whose session ended says so; a report that is gone gives way to the newest.
    aiPage.drafts.windows = true;
    aiPage.reports.select(ais(2),true);
    await post("emit",delta(3,"ai.session.ended",[entry(state([draft(2,"eod",{candidates:[notes]}),draft(3,"ci",{summary:"Two checks failed.",findings},{session:ais(7),turn:2,route:{...routed,ceiling:"confirm"}}),
      draft(6,"standup",{report:"Short."}),draft(8,"eod",{issues:[{code:"no_notes",message:"The model wrote no note for task 2."}]},{state:"invalid"})],{sessions:[listed(7,{state:"ended",code:"end_turn",changed_files:[]})]}))]));
    await until(() => rows().length === 4,"the update did not show");
    check(aiPage.reports.selected === ais(2) && commands(body).length === 0 && body.textContent.includes("This page offers no command for these notes here."),"a command is offered on Windows");
    aiPage.drafts.windows = false;
    row(ais(7) + ":2").click();
    // A session that asks first now may still have run this turn under your allow rules: the view says so, as the draft view does.
    check(body.querySelector(".ai-warn").textContent.startsWith("This turn may have run under your allow rules.") && body.querySelector(".ai-report-route").textContent.includes("The session changed no file in its worktree.") && !body.querySelector(".ai-report-files"),"an ended session without changes is wrong: " + body.querySelector(".ai-report-route").textContent);
    row(ais(6)).click();
    check(button("Copy text") && button("Copy text").getAttribute("aria-label") === "Copy text: Report of the standup summary","a short report is not offered to copy");
    row(ais(8)).click();
    check(tag() === "Not usable" && body.textContent.includes("The draft has no notes.") && body.textContent.includes("The model wrote no note for task 2."),"an unusable draft is wrong: " + body.textContent.slice(0,300));
    byID("ai-report-item-title").focus();
    await post("emit",delta(4,"ai.session.ended",[entry(state([draft(6,"standup",{report:"Short."})]))]));
    await until(() => rows().length === 1,"the removed reports stayed");
    check(aiPage.reports.selected === ais(6) && document.activeElement === byID("ai-report-title"),"the view did not move on from a removed report");

    // The view announced nothing of its own, sent nothing, and nothing made untrusted text an element.
    check(!said().includes("0 candidates"),"a report was announced as no candidates: " + said());
    check((await sent()).length === 0 && requests() === opened && !box.querySelector("form, input, select, textarea"),"the view sent a request or has a field: " + started().slice(opened).map(item => item.name));
    check(inert(),"untrusted text became part of the page");
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
