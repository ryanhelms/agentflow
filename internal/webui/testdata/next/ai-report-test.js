"use strict";

(async () => {
  // Before anything else: the browser keeps 250 resource entries by default, and this test's own polling of the
  // fixture can fill that before the page's requests are counted. A full buffer drops later entries.
  performance.setResourceTimingBufferSize(5000);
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
    {target:{index:1,kind:"file",id:"internal/a.go",label:"internal/a.go"},line:14,severity:"high",title:"The test reads a file that CI does not have " + hostile,detail:"go test fails with: open testdata/x.json: no such file.\n" + hostile + "\nline of the log".repeat(60)},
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
    // The React session and AI page were opened above.

    // Every request the page makes from here on is counted, whatever makes it; the fixture's own are left out.
    performance.setResourceTimingBufferSize(5000);
    // Only requests that start after this moment count: one the console made while it opened may finish later.
    const mark = performance.now();
    const started = () => performance.getEntriesByType("resource").filter(item => item.startTime > mark && !/\/fixture\/|\/result$/.test(item.name));
    const requests = () => started().length;
    // The counter counts a request once its answer has been read to the end.
    // The clock is coarse: a request sent in the same instant as the mark would not count as after it.
    await new Promise(resolve => setTimeout(resolve,5));
    const probe = requests();
    await (await fetch("assets/index.css?counted")).text();
    // The probe's own entry must show up: that is what proves the counter counts. (It did not in about 1 run in 5:
    // the test's polling had filled the browser's 250 entries before this point, so the probe was dropped. The
    // buffer is now enlarged at the top of this file.)
    await until(() => started().some(item => item.name.endsWith("assets/index.css?counted")),"the request counter does not count a request: " + probe + " before, now " + started().map(item => item.name).join(" "));
    // The baseline is taken once the console's own late requests have finished: the count has stood still for 400 ms.
    let opened = requests(), still = Date.now();
    while (Date.now() - still < 400) {
      await new Promise(resolve => setTimeout(resolve,50));
      if (requests() !== opened) { opened = requests(); still = Date.now(); }
    }
    check(box.hidden && byID("ai-report-jump").hidden,"the view shows before the first state");

    // The reader is defensive, and a result without a report, a summary or a finding draws nothing.
    const A = AgentflowAIReport, k = {record:v => v !== null && typeof v === "object" && !Array.isArray(v) ? v : null,list:v => Array.isArray(v) ? v : [],text:v => typeof v === "string" ? v : "",shown:(v, max) => (typeof v === "string" ? v : "").trim().slice(0,max),
      exact:v => v,pick:(v, known, fallback = "") => known.includes(v) ? v : fallback,count:v => Number.isSafeInteger(v) && v > 0 ? v : 0};
    const odd = A.read(k,{report:7,summary:null,findings:[{severity:"x",title:"T",line:-3,target:"y",detail:9},{title:5},null,"z"]});
    check(A.read(k,null) === null && A.read(k,"x") === null && odd.report === "" && odd.summary === "" && odd.findings.length === 1 && odd.findings[0].severity === "unknown" && odd.findings[0].file === "" && odd.findings[0].line === 0 && odd.findings[0].detail === ""
      && A.parts(null,{}).length === 0 && A.parts({report:"",summary:"",findings:[]},{}).length === 0 && A.read(k,{findings:Array(60).fill({severity:"low",title:"t"})}).more === 10,"a damaged result is not read safely: " + JSON.stringify(odd));
    // An entry that is no finding is not counted as one the page left out, and it hides no finding.
    const fine = {severity:"low",title:"t"}, counted = n => A.read(k,{findings:[null,{title:""},"x",...Array(n).fill(fine),{severity:"high"},7]});
    check(counted(5).findings.length === 5 && counted(5).more === 0 && counted(50).findings.length === 50 && counted(50).more === 0 && counted(52).findings.length === 50 && counted(52).more === 2,"entries that are no findings are counted: " + counted(5).more + " " + counted(52).more);
    // A text longer than the page shows is marked as cut, and is never cut inside a character.
    const long = A.read(k,{report:"r".repeat(16384),summary:"s".repeat(16383) + "😀",findings:[{title:"t",detail:"d".repeat(20000)},{title:"u",detail:"d"}]});
    check(long.report.length === 16384 && !long.cut.report && long.summary.length === 16383 && long.cut.summary && long.findings[0].cut && long.findings[0].detail.length === 16384 && !long.findings[1].cut,"a cut text is not marked: " + JSON.stringify([long.cut,long.summary.length]));
    // The words of an end-of-day candidate are offered as a command only when they are "agentflow eod post" and KEY=NOTE words: a flag such as --yes would accept the command's confirmation.
    const offered = cli => aiPage.drafts.read.draft(draft(2,"eod",{candidates:[{operation:"eod.post",cli,fields:[]}]})).result.candidates[0];
    for (const cli of [["agentflow","eod","post"],["agentflow","eod","post","--yes","PROJ-1=x"],["agentflow","eod","post","PROJ-1=x","--yes"],["agentflow","eod","post","--yes=PROJ-1"],["agentflow","eod","post","PROJ-1=x","-yes=1"],["agentflow","eod","post","PROJ-1= "],["agentflow","eod","post","PROJ=x"],
      ["agentflow","eod","post","PROJ-1"],["agentflow","eod","send","PROJ-1=x"],["agentflow","commit","PROJ-1=x"],["agentflow","eod","post","PROJ-1=x","; rm -rf ~"]]) check(offered(cli).command === "" && offered(cli).odd && offered(cli).hidden,"a command that does not only post notes is offered: " + cli.join(" "));
    check(offered(["agentflow","eod","post","PROJ-1=x","my_proj-2-30=a note\nof two lines"]).command.startsWith("agentflow eod post PROJ-1=x ") && !offered(["agentflow","eod","post","PROJ-1=x"]).odd,"the command that posts notes is not offered");

    // A daemon that sends no drafts: the view does not say that nothing was drafted, it says that the daemon is too old.
    await post("emit",snapshot(1,[entry({...state([]),drafts:undefined})]));
    await until(() => !box.hidden,"the view did not show with the first state");
    check(visible(byID("ai-report-none")) && byID("ai-report-none").textContent === "This console's daemon does not show reports. Update Agentflow, then stop the console and open it again with agentflow ui." && !visible(byID("ai-report-empty")) && !visible(byID("ai-report-results")),"an old daemon reads as nothing drafted");

    // Nothing drafted yet: the view says so and points to the draft view.
    await post("emit",snapshot(2,[entry(state([draft(9,"commit")]))]));
    await until(() => visible(byID("ai-report-empty")),"the empty view did not show");
    check(!visible(byID("ai-report-none")) && !visible(byID("ai-report-results")) && byID("ai-report-jump").textContent === "Reports" && !box.querySelector("form, input, select, textarea"),"the empty view is wrong");
    byID("ai-report-jump").click();
    check(document.activeElement === byID("ai-report-title"),"the jump did not move focus to the view");
    byID("ai-report-request").click();
    check(document.activeElement === byID("ai-draft-title"),"Draft with AI did not move focus to the draft view");
    // The draft view offers the three report features (ai.Features() order).
    check(JSON.stringify([...byID("ai-draft-features").querySelectorAll("h3")].map(node => node.textContent)) === JSON.stringify(["commit","standup","eod","ci"]) && byID("ai-draft-features").querySelectorAll(".ai-draft-open").length === 4,"the draft view drops a report feature");

    // A standup summary: the report as text, with what the model wrote kept in its own box.
    const triage = draft(3,"ci",{summary:"Two checks failed. " + hostile,findings},{session:ais(7),turn:2,route:routed});
    const first = [draft(1,"standup",{report}),draft(2,"eod",{candidates:[notes]}),draft(9,"commit"),triage,draft(4,"ci",{summary:"One check failed.",findings:[findings[1]]},{route:{target:"new",harness:"claude-acp",ceiling:"confirm",reason:"x"}}),
      draft(5,"standup",{},{state:"running",draft:undefined,ended_at:undefined})];
    const kept = [{session:ais(4),kind:"",changed_files:3}];
    await post("emit",snapshot(3,[entry(state(first,{sessions:[listed(7,{changed_files:["internal/a.go","b<U+202E>.go",hostile]})],history:kept}))]));
    await until(() => rows().length === 5,"the reports did not show");
    // A report that arrives is announced by the draft view as what it is, never as "0 candidates".
    await until(() => said().includes("CI failure triage draft from turn 2: ready to read, 5 findings"),"a report was not announced as what it is: " + said());
    check(!said().includes("0 candidates"),"a report is announced as no candidates: " + said());
    // The one being written is chosen; the commit draft is not a report.
    check(byID("ai-report-jump").textContent === "Reports (5)" && byID("ai-report-summary").textContent === "5 reports · 1 being written." && row(ais(5)).getAttribute("aria-current") === "true" && tag() === "Writing" && name() === "Standup summary"
      && body.textContent.includes("The report shows here when the harness has written it.") && !body.querySelector(".ai-report-said") && !row(ais(9)),"the list is wrong: " + byID("ai-report-summary").textContent);
    // A turn's row names the turn: the stream says who started the session, not who asked for the turn.
    check(row(ais(7) + ":2").querySelector(".ai-row-start").textContent === "Written by turn 2 of a session" && !row(ais(7) + ":2").textContent.includes("Requested by") && row(ais(1)).querySelector(".ai-row-start").textContent.startsWith("Requested by you at "),"a turn's row names a requester: " + row(ais(7) + ":2").textContent);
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
    await picture("ai-report-notes","#ai-report");

    // A CI triage a session received: the findings, where the work went, the allow-rules warning and the session's changed files.
    row(ais(7) + ":2").click();
    check(name() === "CI failure triage" && body.querySelector(".ai-report-count").textContent === "5 findings" && JSON.stringify(found(body)) === JSON.stringify([["high","High","In internal/a.go, line 14",true],["medium","Medium","About the change as a whole",false],
      ["low","Low","In b<U+202E>.go",false],["note","Note","About the change as a whole",false],["unknown","Unknown severity","About the change as a whole",false]]) && body.querySelector(".ai-report-detail").textContent.includes("<img src=x"),"the findings are wrong: " + JSON.stringify(found(body)));
    // The two entries that are no findings are not "more findings", and "CI" keeps its capitals in the names a screen reader hears.
    check(!body.querySelector(".ai-report-wrote").textContent.includes("more finding") && body.querySelector(".ai-report-findings").getAttribute("aria-label") === "Findings of the CI failure triage"
      && body.querySelector(".ai-report-text").getAttribute("aria-label") === "Summary of the CI failure triage, written by the model","the findings are counted or named wrongly: " + body.querySelector(".ai-report-findings").getAttribute("aria-label"));
    const route = body.querySelector(".ai-report-route");
    check(route.textContent.includes("A turn of this worktree's session") && route.textContent.includes("Turn 2 of the session") && route.textContent.includes(ais(7)) && route.querySelector(".ai-warn").textContent.startsWith("This session uses your allow rules.")
      && byID("ai-report-item-detail").textContent.includes("the session that received the work may have changed files") && !byID("ai-report-item-detail").textContent.includes("Nothing has been applied")
      && route.textContent.includes("3 files changed in the worktree so far. The list is the whole session's, not only this turn's.") && route.querySelectorAll(".ai-report-files li").length === 3 && route.querySelector(".ai-report-files").tabIndex === 0
      && route.querySelector(".ai-report-files .ai-mark") && button("Show the session"),"where the work went is wrong: " + route.textContent);
    await picture("ai-report-triage","#ai-report");
    button("Show the session").click();
    check(aiPage.selected === ais(7) && document.activeElement === byID("ai-session-title"),"Show the session did not open the stream view");

    // The session's files change while a finding's detail is read: only the files are drawn again. The detail keeps its place and focus.
    const detail = body.querySelector(".ai-report-detail"), many = Array.from({length:40},(_, n) => "pkg/file" + n + ".go");
    const files = () => body.querySelector(".ai-report-files");
    detail.focus();
    detail.scrollTop = 40;
    check(detail.scrollTop === 40,"the fixture's detail does not scroll");
    // A CI triage that the session is still writing, one with more findings than the page shows, and a report longer than the page shows.
    const writing = draft(10,"ci",{},{session:ais(7),turn:3,route:routed,state:"running",draft:undefined,ended_at:undefined});
    const crowded = draft(11,"ci",{findings:[null,{title:""},...Array.from({length:52},(_, n) => ({severity:"low",title:"Finding " + n})),"x"]});
    const cutReport = draft(12,"standup",{report:"word ".repeat(4000)});
    const flagged = draft(13,"eod",{candidates:[{...notes,cli:["agentflow","eod","post","--yes","PROJ-1=Fixed"]}]});
    const second = [...first,writing,crowded,cutReport,flagged];
    await post("emit",delta(4,"ai.session.updated",[entry(state(second,{sessions:[listed(7,{changed_files:many})],history:kept}))]));
    await until(() => body.querySelectorAll(".ai-report-files li").length === 40,"the changed files did not show");
    check(detail.isConnected && document.activeElement === detail && detail.scrollTop === 40,"a change to the session's files drew the findings again: " + [detail.isConnected,document.activeElement?.className,detail.scrollTop]);
    // The route changes while the files are read: the files keep their place and focus, and so does the detail.
    const paths = files();
    paths.focus();
    paths.scrollTop = 30;
    check(paths.scrollTop === 30,"the fixture's files do not scroll");
    await post("emit",delta(5,"ai.session.updated",[entry(state(second.map(each => each === triage ? {...triage,route:{...routed,ceiling:"confirm"}} : each),{sessions:[listed(7,{changed_files:many})],history:kept}))]));
    await until(() => body.querySelector(".ai-report-route .ai-warn").textContent.startsWith("This turn may have run under your allow rules."),"the route did not change");
    check(paths.isConnected && document.activeElement === paths && paths.scrollTop === 30 && detail.isConnected && detail.scrollTop === 40,"a change to the route drew the files or the findings again: " + [paths.isConnected,detail.isConnected,document.activeElement?.className]);
    // The files change while they are read: the new list has the focus and the place, not the heading.
    await post("emit",delta(6,"ai.session.updated",[entry(state(second,{sessions:[listed(7,{changed_files:many.slice(0,35)})],history:kept}))]));
    await until(() => body.querySelectorAll(".ai-report-files li").length === 35,"the changed files did not change");
    check(document.activeElement === files() && files().scrollTop === 30 && detail.isConnected && detail.scrollTop === 40,"a change to the files took the reader out of them: " + document.activeElement?.id);

    // Work a session received may change files in every state, so no state says that nothing is applied or that it runs in an empty folder.
    const view = (state, feature, target) => AgentflowAIDraft.stateView({state,feature,route:{target}}).detail;
    for (const phase of ["starting","running","cancelling","ready","invalid","failed","cancelled","other"]) for (const target of ["session","new","unknown"]) {
      check(/may (change|have changed) files\.$/.test(view(phase,"ci",target)) && !/[Nn]othing (is|was|has been) applied|empty folder/.test(view(phase,"ci",target)),"a CI triage a session received says that nothing was applied, " + phase + " " + target + ": " + view(phase,"ci",target));
      check(!view(phase,"ci","draft").includes("may") && view(phase,"ci","draft") === view(phase,"commit","draft") && view(phase,"commit",target) === view(phase,"commit","draft"),"a draft session's words changed, " + phase);
    }
    check(view("starting","ci","draft") === "Agentflow is starting the harness in an empty folder." && view("running","ci","draft").endsWith("Nothing is applied when it finishes.") && view("invalid","ci","draft").endsWith("Nothing has been applied.") && view("cancelled","ci","draft").endsWith("Nothing was applied."),"a draft session's words changed");
    row(ais(7) + ":3").click();
    const live = byID("ai-report-item-detail").textContent;
    check(tag() === "Writing" && live === "The session that received the work is writing the draft. This page applies nothing, but the session that received the work may change files. See where the work went, below." && body.querySelector(".ai-report-files"),"a report a session is writing says that nothing is applied: " + live);
    button("Show the draft").click();
    check(aiPage.drafts.selected === ais(7) + ":3" && byID("ai-draft-item-detail").textContent === "The session that received the work is writing the draft. This page applies nothing, but the session that received the work may change files.","the draft view says that nothing is applied of work a session is doing: " + byID("ai-draft-item-detail").textContent);
    // The Reports view says the same of every report a session received, in each state.
    for (const phase of ["starting","invalid","cancelled"]) {
      const shown = aiPage.reports.show(state(second.map(each => each === writing ? {...writing,feature:"standup",state:phase} : each),{sessions:[listed(7,{changed_files:many.slice(0,35)})],history:kept})).items.find(each => each.key === ais(7) + ":3").view.detail;
      check(/may (change|have changed) files\. See where the work went, below\.$/.test(shown) && !/[Nn]othing (is|was|has been) applied|empty folder/.test(shown),"a " + phase + " report a session received says that nothing was applied: " + shown);
    }
    aiPage.reports.show(state(second,{sessions:[listed(7,{changed_files:many.slice(0,35)})],history:kept}));

    // More findings than the page shows: it says how many it left out, and counts only findings.
    row(ais(11)).click();
    check(body.querySelector(".ai-report-count").textContent === "50 findings" && body.querySelectorAll(".ai-report-finding").length === 50 && [...body.querySelectorAll(".ai-said-note")].some(node => node.textContent === "and 2 more findings that this page does not show."),"the findings left out are counted wrongly: " + [...body.querySelectorAll(".ai-said-note")].map(node => node.textContent));
    // A report longer than the page shows: the page says that it cut it, and so does the copy.
    row(ais(12)).click();
    check(body.querySelector(".ai-report-cut").textContent === "This page shows the first 16.0 KiB of this text and cut the rest. A copy holds only the part shown." && button("Copy the part shown") && !button("Copy text")
      && button("Copy the part shown").getAttribute("aria-label") === "Copy the part shown: The part shown of the report of the standup summary" && body.querySelector(".ai-report-head .ai-count").textContent === "16.0 KiB shown","a cut report is not marked: " + body.querySelector(".ai-report-wrote").textContent.slice(-200));
    // Notes whose command has a flag among its words: neither view offers it, and the draft view says why.
    row(ais(13)).click();
    check(commands(body).length === 0 && !button("Copy command") && body.querySelectorAll(".ai-report-note").length === 2 && body.textContent.includes("This page offers no command for these notes here."),"a command with a flag is offered: " + JSON.stringify(commands(body)));
    button("Show the draft").click();
    check(aiPage.drafts.selected === ais(13) && !byID("ai-draft-item-body").querySelector(".ai-draft-command") && byID("ai-draft-item-body").textContent.includes("is not agentflow eod post with only KEY=NOTE words, so this console does not offer it."),"the draft view offers a command with a flag");
    row(ais(7) + ":2").click();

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
    await post("emit",delta(7,"ai.session.ended",[entry(state([draft(2,"eod",{candidates:[notes]}),draft(3,"ci",{summary:"Two checks failed.",findings},{session:ais(7),turn:2,route:{...routed,ceiling:"confirm"}}),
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
    await post("emit",delta(8,"ai.session.ended",[entry(state([draft(6,"standup",{report:"Short."})]))]));
    await until(() => rows().length === 1,"the removed reports stayed");
    check(aiPage.reports.selected === ais(6) && document.activeElement === byID("ai-report-title"),"the view did not move on from a removed report");

    // The view announced nothing of its own, sent nothing, and nothing made untrusted text an element.
    check(!said().includes("0 candidates"),"a report was announced as no candidates: " + said());
    check((await sent()).length === 0 && requests() === opened && !box.querySelector("form, input, select, textarea"),"the view sent a request or has a field: " + started().slice(opened).map(item => item.name));
    check(inert(),"untrusted text became part of the page");
    check(!byID("page-ai").querySelector("img, script, iframe, a[href^=\"javascript:\"]"), "untrusted AI text became markup");
    check(refused.length === 0, "the console policy refused: " + refused.join("; "));
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
