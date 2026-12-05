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
  const sent = async () => (await fetch("/fixture/ai/requests")).json();
  const repo = "3f2a9c1b7d4e5f60";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const frame = (event, seq, data) => "event: " + event + "\n" + (seq ? "id: v1:" + repo + "=" + seq + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  const entry = (state, projection = "ai") => ({projection,repo,state});
  const overview = {projection:"overview",repo,worktree:"first",state:{branch:"main",head:"1111111",oid:"1111111aaaaaaa1111111aaaaaaa1111111aaaa",detached:false,changed:0,staged:0,unstaged:0,untracked:0,operation:"",config:{valid:true,problems:[]}}};
  const snapshot = (seq, states) => frame("snapshot",seq,{cursor:"v1:" + repo + "=" + seq,states:[overview,...states]});
  const delta = (seq, type, states) => frame("delta",seq,{event:{id:"e" + seq,type,repo,seq},states});

  // AIState.History and AIState.Usage from the ADR ("Phase 10B AI projection
  // additions"), as lanes 10B.3 and 10B.4's projection sends them.
  const ais = n => "ais_" + String(n).padStart(32,"0");
  const hostile = "<img src=x onerror=\"document.title='owned'\"><script>document.title='owned'</script> [click](javascript:alert(1)) https://evil.example/x";
  const kept = (n, extra = {}) => ({session:ais(n),kind:"",harness:"claude-acp",harness_name:"Claude Agent",branch:"issue-" + n,code:"end_turn",started_by:"person",created_at:at(-3600000 * n - 200000),ended_at:at(-3600000 * n),
    prompt:"Prompt number " + n,changed_files:n,transcript:true,resumable:true,...extra});
  const usage = (rows, extra = {}) => ({since:at(-30 * 86400000),sessions:rows.reduce((sum, row) => sum + row.sessions,0),rows,...extra});
  const line = (feature, harness, extra = {}) => ({feature,harness,harness_name:{"claude-acp":"Claude Agent",codex:"Codex CLI"}[harness] || harness,sessions:1,failed:0,duration_ms:1000,...extra});
  const listed = n => ({id:ais(n),harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/x",worktree_id:"first",branch:"issue-" + n,state:"ended",code:"end_turn",started_by:"person",client:"cli",home:"real",created_at:at(-3600000 * n - 200000),ended_at:at(-3600000 * n),
    prompt:"Prompt number " + n,items:[],truncated:false,tool_calls:[],counters:{tools:0,asks:0,allowed:0,denied:0},turns:1,queued:0});
  const state = (history, used, extra = {}) => ({sessions:[],running:0,max_running:2,drafts:[],features:[],delegations:[],compares:[],history,usage:used,...extra});
  const mixed = () => [
    kept(1,{prompt:"Keep the CACHE across restarts " + hostile,harness_name:"Claude ✅ Agent"}),
    kept(2,{resumable:false,resumed_by:ais(6),code:"limit_idle",harness:"codex",harness_name:"Codex CLI"}),
    kept(3,{kind:"draft",feature:"commit",prompt:"",transcript:false,resumable:true,changed_files:0}),
    kept(4,{kind:"delegate",started_by:"agent",code:"auth_required"}),
    kept(5,{kind:"compare",code:"",branch:"compare/x/<U+202E>one"}),
    kept(6,{resumes:ais(2),resumed_by:ais(99)})
  ];

  const page = byID("page-ai"), box = byID("ai-history"), used = byID("ai-history-usage"), body = byID("ai-history-item-body");
  const rows = () => [...byID("ai-history-list").querySelectorAll(".ai-row")];
  const row = n => byID("ai-history-list").querySelector('.ai-row[data-session="' + ais(n) + '"]');
  const said = () => byID("live-announcer").textContent;
  const tag = () => byID("ai-history-item-state").textContent;
  const name = () => byID("ai-history-item-name").textContent;
  const summary = () => byID("ai-history-summary").textContent;
  const visible = node => Boolean(node) && node.closest("[hidden]") === null;
  const commands = within => [...(within || box).querySelectorAll(".ai-command code")].filter(visible).map(node => node.textContent);
  const button = text => [...body.querySelectorAll("button")].find(node => node.textContent === text && visible(node));
  const facts = () => Object.fromEntries([...body.querySelectorAll(".ai-history-facts > div")].map(node => [node.querySelector("dt").textContent,node.querySelector("dd").textContent]));
  const choose = (id, value) => { byID(id).value = value; byID(id).dispatchEvent(new Event("change",{bubbles:true})); };
  const type = value => { byID("ai-history-text").value = value; byID("ai-history-text").dispatchEvent(new Event("input",{bubbles:true})); };
  const options = id => [...byID(id).options].map(option => option.textContent);
  const cells = () => [...used.querySelectorAll("tbody tr, tfoot tr")].map(tr => [...tr.children].map(cell => cell.textContent));
  // Untrusted text may never become an element of the page.
  // Timeline is not mounted in this React branch; still check all AI history markup.
  const inert = () => document.title !== "owned" && !page.querySelector("img, script, iframe, a[href^='javascript'], a[href^='http']");

  // A picture for the checklist, taken only when AGENTFLOW_TEST_SCREENSHOTS names a folder: dark, 1440 wide, one region.
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name,width:"1440",scheme:"dark",clip}),{method:"POST"});
  let result = "passed";
  try {
    const H = AgentflowAIHistory;
    check(H.span(0) === "0 s" && H.span(400) === "under 1 s" && H.span(45000) === "45 s" && H.span(192000) === "3 min 12 s" && H.span(7500000) === "2 h 05 min" && H.span(-5) === "0 s" && H.span(NaN) === "0 s","a time span is not worded: " + H.span(192000));
    check(H.money(1.239,"USD") === "1.24 USD" && H.money(0.0042,"EUR") === "0.0042 EUR" && H.money(0,"USD") === "0.00 USD" && H.money(1234.5,"USD") === "1,234.50 USD","a cost is not worded: " + H.money(0.0042,"EUR"));

    // The React session and AI page were opened above.

    // Every request the page makes from here on is counted, whatever makes it; the fixture's own are left out.
    performance.setResourceTimingBufferSize(5000);
    // Only requests that start after this moment count: one the console made while it opened may finish later.
    const mark = performance.now();
    const started = () => performance.getEntriesByType("resource").filter(item => item.startTime > mark && !/\/fixture\/|\/result$/.test(item.name));
    const requests = () => started().length;
    // The counter counts: a request of the page's own shows in it once it has finished. Resource Timing records a request
    // when its response has been read to the end, so one whose answer is never read would not show.
    // The clock is coarse: a request sent in the same instant as the mark would not count as after it.
    await new Promise(resolve => setTimeout(resolve,5));
    const probe = requests();
    const probed = await fetch("style.css?counted");
    await probed.text();
    // The probe's own entry must show up: that is what proves the counter counts. (It did not in about 1 run in 5:
    // the test's polling had filled the browser's 250 entries before this point, so the probe was dropped. The
    // buffer is now enlarged at the top of this file.)
    await until(() => started().some(item => item.name.endsWith("style.css?counted")),"the request counter does not count a request: " + probe + " before, now " + started().map(item => item.name).join(" "));
    // The baseline is taken once the console's own late requests have finished: the count has stood still for 400 ms.
    let opened = requests(), still = Date.now();
    while (Date.now() - still < 400) {
      await new Promise(resolve => setTimeout(resolve,50));
      if (requests() !== opened) { opened = requests(); still = Date.now(); }
    }
    check(box.hidden && used.hidden && byID("ai-history-jump").hidden && byID("ai-history-usage-jump").hidden,"the views show before the first state");

    // The readers are defensive: a missing or damaged value never throws.
    const R = aiPage.history.read;
    check(R.state(null) === null && R.state("x") === null && R.state({}).items.length === 0 && R.state({}).offers === false && R.state({history:[]}).offers === true && R.usage(null) === null && R.usage({}).offers === false && R.usage({usage:{}}).offers === true,"an empty state is not read safely");
    const odd = R.state({history:[{session:ais(1),kind:"future",feature:"<b>",harness:7,harness_name:null,branch:9,code:"<b>",started_by:"root",created_at:"never",ended_at:5,prompt:7,changed_files:-2,resumes:"ais_1; rm",resumed_by:"x",transcript:"yes",resumable:"yes"},{session:ais(1)},{session:"ais_../x"},null,7]});
    const first = odd.items[0];
    check(odd.items.length === 1 && first.kind === "unknown" && first.feature === "" && first.harness === "" && first.name === "Harness" && first.code === "" && first.startedBy === "" && first.created === 0 && first.ended === 0 && first.ran === 0 && first.prompt === ""
      && first.changed === 0 && first.resumes === "" && first.resumedBy === "" && first.transcript === false && first.resumable === false && first.view.label === "Ended" && first.title === "Session of an unknown kind","a damaged entry is not read safely: " + JSON.stringify(first));
    const one = extra => R.entry(kept(1,extra));
    // Only an ai run session can be resumed, whatever the record says; a record without a kind is an ai run session.
    check(one({}).resumable && !one({kind:"draft"}).resumable && !one({kind:"compare"}).resumable && !one({resumable:"true"}).resumable && R.entry({session:ais(1),resumable:true}).kind === "" && R.entry({session:ais(1),resumable:true}).resumable,"resumable is not read from the kind");
    check(one({kind:"draft",feature:"standup"}).title === "Standup summary draft" && one({kind:"draft",feature:"new_one"}).title === "Draft" && one({kind:"delegate"}).title === "Delegated session" && one({}).title === "Session" && one({code:"auth_required"}).view.tone === "bad"
      && one({harness_name:"Claude ✅ Passed"}).name === "Claude Passed" && one({}).ran === 200000,"an entry's title, tone or name is wrong: " + one({harness_name:"Claude ✅ Passed"}).name);
    check(H.unresumable(one({kind:"draft"})).includes("A draft cannot be resumed") && H.unresumable(one({kind:"delegate"})).includes("delegated session") && H.unresumable(one({kind:"compare"})).includes("compare run") && H.unresumable(one({resumable:false})).includes("kept no harness session ID"),"why a session cannot be resumed is not said");
    const U = R.usage({usage:{since:"never",sessions:-1,rows:[{feature:"run",harness:"a",sessions:2,failed:1,duration_ms:5,cost:[{currency:"USD",amount:1,sessions:1},{currency:"USD",amount:2},{currency:"usd",amount:1},{currency:"EUR",amount:-1},{currency:"EUR",amount:"1"},{currency:"<b>",amount:1},null]},{feature:"run",harness:"a"},{feature:"<b>",harness:"a"},{feature:"run"},null]}});
    // A cost or a time too large for a line: the cost reads as none, and the time stops at a cap.
    const huge = R.row(line("run","a",{duration_ms:9e15,cost:[{currency:"USD",amount:1e300,sessions:1},{currency:"EUR",amount:1e9,sessions:1}]}));
    check(huge.costs.length === 1 && huge.costs[0].currency === "EUR" && huge.duration === 360000000000 && H.span(huge.duration) === "100000 h 00 min","a huge cost or time is not capped: " + JSON.stringify(huge));
    check(U.since === 0 && U.sessions === 0 && U.rows.length === 1 && U.rows[0].label === "Session" && U.rows[0].costs.length === 1 && U.rows[0].costs[0].amount === 1 && R.row(line("ci","a")).label === "CI triage draft" && R.row(line("new_one","a")).label === "","damaged usage is not read safely: " + JSON.stringify(U));

    // A daemon that sends neither says so; the views never guess.
    await post("emit",snapshot(1,[entry({sessions:[],running:0,max_running:2})]));
    await until(() => !box.hidden && !used.hidden,"the views did not show with the first state");
    check(visible(byID("ai-history-none")) && byID("ai-history-none").textContent.includes("does not show the history") && !visible(byID("ai-history-body")) && !visible(byID("ai-history-empty"))
      && visible(byID("ai-history-usage-none")) && byID("ai-history-usage-none").textContent.includes("does not show usage") && !visible(byID("ai-history-usage-body")) && !visible(byID("ai-history-usage-summary")),"a state without history or usage is not explained");

    // Empty: both say so, and nothing is offered.
    await post("emit",snapshot(2,[entry(state([],usage([])))]));
    await until(() => visible(byID("ai-history-empty")),"the empty history did not show");
    check(!visible(byID("ai-history-none")) && !visible(byID("ai-history-body")) && byID("ai-history-jump").textContent === "History" && byID("ai-history-usage-summary").textContent.startsWith("No session of this repository has ended since ")
      && !visible(byID("ai-history-usage-body")) && !visible(byID("ai-history-usage-notes")) && !said(),"the empty views are wrong: " + byID("ai-history-usage-summary").textContent);
    // A daemon without the usage ledger sends rows of none and no start: the view does not say since when.
    await post("emit",snapshot(2,[entry(state([],{since:"0001-01-01T00:00:00Z",sessions:0,rows:[]}))]));
    await until(() => byID("ai-history-usage-summary").textContent === "No usage is recorded for this repository yet.","usage without a start is worded wrongly: " + byID("ai-history-usage-summary").textContent);
    byID("ai-history-jump").click();
    check(document.activeElement === byID("ai-history-title"),"the jump did not move focus to the history");
    byID("ai-history-usage-jump").click();
    check(document.activeElement === byID("ai-history-usage-title"),"the jump did not move focus to the usage");

    // Six kept entries of every kind. The newest is chosen; hostile text stays text.
    await post("emit",snapshot(3,[entry(state(mixed(),usage([]),{sessions:[listed(1)]}))]));
    await until(() => rows().length === 6,"the history did not show");
    check(byID("ai-history-jump").textContent === "History (6)" && summary() === "6 ended sessions and drafts kept." && row(1).getAttribute("aria-current") === "true" && name() === "Session" && tag() === "Finished"
      && row(1).querySelector(".ai-row-name").textContent === "Session" && row(1).textContent.includes("Claude Agent") && !row(1).textContent.includes("✅") && row(1).querySelector(".ai-history-row-prompt").textContent.startsWith("Keep the CACHE across restarts <img")
      && row(3).querySelector(".ai-row-name").textContent === "Commit message draft" && !row(3).querySelector(".ai-history-row-prompt") && row(4).querySelector(".ai-state").textContent === "Failed" && row(5).querySelector(".ai-state").textContent === "Ended"
      && row(2).querySelector(".ai-state").textContent === "Stopped" && !said().includes("kept"),"the list is wrong: " + summary() + " | " + row(1).textContent + " | " + said());
    check(JSON.stringify(options("ai-history-kind")) === JSON.stringify(["All kinds","Sessions","Drafts","Delegated sessions","Compare runs"]) && JSON.stringify(options("ai-history-harness")) === JSON.stringify(["All harnesses","Claude Agent","Codex CLI"])
      && JSON.stringify(options("ai-history-code")) === JSON.stringify(["Any ending","Ended","Failed (auth_required)","Finished (end_turn)","Stopped (limit_idle)"]) && !visible(byID("ai-history-reset"))
      && !byID("ai-history-summary").hasAttribute("role") && !byID("ai-history-summary").hasAttribute("aria-live"),"the filters are wrong: " + JSON.stringify(options("ai-history-code")));

    // A resumable session that this page lists: the stream view opens it, and the resume command holds only the ID and a placeholder.
    check(JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai resume " + ais(1) + ' "PROMPT"']) && body.textContent.includes("asks you to confirm first") && body.textContent.includes("This page resumes nothing.")
      && button("Show the session") && !body.querySelector(".ai-history-why") && body.querySelector(".ai-history-prompt-text").textContent.includes("<script>") && body.querySelector(".ai-history-prompt-text").tabIndex === 0
      && facts()["Session"] === ais(1) && facts()["Kind"] === "Session" && facts()["Harness"] === "Claude Agent (claude-acp)" && facts()["Started by"] === "You" && facts()["Branch"] === "issue-1" && facts()["Ran for"] === "3 min 20 s"
      && facts()["End code"] === "end_turn" && facts()["Changed files"] === "1 file in its worktree when it ended" && facts()["Transcript"] === "Kept","the selected session is wrong: " + JSON.stringify(facts()) + " | " + JSON.stringify(commands(body)));
    button("Show the session").click();
    check(aiPage.selected === ais(1) && document.activeElement === byID("ai-session-title"),"Show the session did not open the stream view");

    // A session this page does not list: the command that reads it. One that cannot be resumed says why, and names the session that continues it.
    row(2).click();
    check(document.activeElement === byID("ai-history-item-title") && tag() === "Stopped" && JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai status " + ais(2)]) && !button("Show the session")
      && body.querySelector(".ai-history-why").textContent === "This page offers no command to continue it. Agentflow kept no harness session ID for this session, so the harness cannot reload its conversation."
      && body.querySelector(".ai-history-resume").textContent.includes("A newer session continues it: " + ais(6)) && button("Show it in this list") && facts()["Harness"] === "Codex CLI (codex)","a session that cannot be resumed is wrong: " + body.querySelector(".ai-history-resume").textContent);
    button("Show it in this list").click();
    check(aiPage.history.selected === ais(6) && document.activeElement === byID("ai-history-item-title") && body.querySelector(".ai-history-resume").textContent.includes("It continues an earlier session: " + ais(2))
      && body.querySelector(".ai-history-resume").textContent.includes("A newer session already continues it: " + ais(99) + ". It is no longer kept.") && commands(body).includes("agentflow ai resume " + ais(6) + ' "PROMPT"'),"the linked sessions are wrong: " + body.querySelector(".ai-history-resume").textContent);

    // A draft: never resumable, and without a transcript nothing is offered to read.
    row(3).click();
    check(name() === "Commit message draft" && commands(body).length === 0 && body.querySelector(".ai-history-open").textContent.includes("Its transcript is not kept") && body.querySelector(".ai-history-why").textContent.includes("A draft cannot be resumed. Request a new draft instead.")
      && !visible(body.querySelector(".ai-history-prompt")) && facts()["Kind"] === "Draft: Commit message" && facts()["Changed files"] === "None recorded" && facts()["Transcript"] === "Not kept","a kept draft is wrong: " + body.textContent.slice(0,400));
    row(4).click();
    check(name() === "Delegated session" && tag() === "Failed" && body.querySelector(".ai-history-why").textContent.includes("A delegated session cannot be resumed.") && facts()["Started by"] === "An agent" && body.textContent.includes("The start of the prompt, as plain text. An agent wrote it.") && !body.textContent.includes("200 bytes"),"a delegated session is wrong");
    row(5).click();
    check(name() === "Compare run" && tag() === "Ended" && facts()["End code"] === "None recorded" && body.querySelector(".ai-history-why").textContent.includes("A compare run cannot be resumed."),"a compare run is wrong");

    // The filters: kind, harness, how it ended, and text. Each change says the count.
    await picture("ai-history","#ai-history");
    choose("ai-history-kind","draft");
    await until(() => said() === "The filters show 1 of 6 kept.","a filter change was not announced: " + said());
    check(rows().length === 1 && row(3) && summary() === "The filters show 1 of 6 kept." && visible(byID("ai-history-reset")) && aiPage.history.selected === ais(3) && name() === "Commit message draft","the kind filter is wrong: " + summary());
    choose("ai-history-kind","run");
    check(rows().length === 3 && row(1) && row(2) && row(6),"the kind filter does not show the ai run sessions");
    choose("ai-history-harness","codex");
    check(rows().length === 1 && row(2) && aiPage.history.selected === ais(2),"the harness filter is wrong");
    choose("ai-history-code","end_turn");
    check(rows().length === 0 && visible(byID("ai-history-nomatch")) && !visible(byID("ai-history-results")) && summary() === "The filters show 0 of 6 kept.","filters that match nothing are not explained: " + summary());
    byID("ai-history-reset").click();
    check(rows().length === 6 && !visible(byID("ai-history-reset")) && document.activeElement === byID("ai-history-kind") && byID("ai-history-kind").value === "" && summary() === "6 ended sessions and drafts kept.","Clear filters did not clear them");
    // Find looks at the listed fields without regard to case, as plain text. What is typed never reaches a command.
    type("  cache ACROSS ");
    check(rows().length === 1 && row(1),"Find did not match the prompt: " + rows().length);
    type(".*");
    check(rows().length === 0,"Find read its text as a pattern");
    type("COMPARE/X");
    check(rows().length === 1 && row(5),"Find did not match the branch");
    await new Promise(resolve => setTimeout(resolve,600));
    byID("live-announcer").textContent = "";
    type(ais(4).slice(-6) + "\"; rm -rf ~ #");
    check(rows().length === 0 && !commands(page).some(text => text.includes("rm -rf")),"typed text reached a command");
    type(ais(4));
    check(rows().length === 1 && row(4),"Find did not match the ID");
    // Typing is said once, when the reader pauses.
    await until(() => said() === "The filters show 1 of 6 kept.","Find was not announced once: " + said());
    // A session the filters hide is shown by clearing them.
    aiPage.history.select(ais(2),true);
    check(byID("ai-history-text").value === "" && rows().length === 6 && aiPage.history.selected === ais(2),"selecting a hidden session did not clear the filters");
    check(byID("ai-history-find-hint").textContent.includes("It does not search what a session said.") && commands(box).includes('agentflow ai history --grep "TEXT"') && box.querySelector(".ai-history-search").textContent.includes("never as a pattern"),"the view does not say what Find searches");

    // A stream update that removes every entry a filter matches keeps the filter: the chosen value stays an option, the view
    // says that nothing matches, and Clear filters keeps the focus it has. One harness ID with two names is one option, under the ID.
    choose("ai-history-harness","codex");
    choose("ai-history-code","limit_idle");
    byID("ai-history-reset").focus();
    await post("emit",delta(31,"ai.session.ended",[entry(state([kept(1),kept(3,{harness_name:"Claude Agent (old)"})],usage([]),{sessions:[listed(1)]}))]));
    await until(() => visible(byID("ai-history-nomatch")),"a filter whose entries went away was dropped: " + summary());
    check(byID("ai-history-harness").value === "codex" && JSON.stringify(options("ai-history-harness")) === JSON.stringify(["All harnesses","claude-acp","Codex CLI"]) && byID("ai-history-code").value === "limit_idle" && options("ai-history-code").includes("Stopped (limit_idle)")
      && rows().length === 0 && summary() === "The filters show 0 of 2 kept." && visible(byID("ai-history-reset")) && document.activeElement === byID("ai-history-reset"),"a filter whose entries went away is wrong: " + JSON.stringify(options("ai-history-harness")) + " | " + document.activeElement.id);
    byID("ai-history-reset").click();
    check(rows().length === 2 && JSON.stringify(options("ai-history-harness")) === JSON.stringify(["All harnesses","claude-acp"]) && !options("ai-history-code").includes("Stopped (limit_idle)") && document.activeElement === byID("ai-history-kind"),"the option of a cleared filter stayed");
    // A history that empties while a filter has focus: focus goes to the panel's heading, not to nowhere.
    byID("ai-history-text").focus();
    await post("emit",delta(32,"ai.session.ended",[entry(state([],usage([])))]));
    await until(() => visible(byID("ai-history-empty")),"the emptied history did not show");
    check(document.activeElement === byID("ai-history-title") && !visible(byID("ai-history-body")),"an emptied history dropped the focus: " + document.activeElement.tagName);
    await post("emit",delta(33,"ai.session.ended",[entry(state(mixed(),usage([]),{sessions:[listed(1)]}))]));
    await until(() => rows().length === 6,"the history did not come back");
    aiPage.history.select(ais(2),true);

    // More than a page: the list grows on request, and a live update keeps the selection and announces nothing.
    const many = [...mixed(),...Array.from({length:20},(_, n) => kept(10 + n))];
    await new Promise(resolve => setTimeout(resolve,600));
    byID("live-announcer").textContent = "";
    await post("emit",delta(4,"ai.session.ended",[entry(state(many,usage([]),{sessions:[listed(1)]}))]));
    await until(() => rows().length === 12,"the first page did not show");
    check(byID("ai-history-more").textContent === "Show 12 more" && visible(byID("ai-history-more")) && aiPage.history.selected === ais(2) && summary() === "26 ended sessions and drafts kept." && !said(),"a live update moved the selection or was announced: " + said());
    byID("ai-history-more").click();
    check(rows().length === 24 && byID("ai-history-more").textContent === "Show 2 more" && document.activeElement === rows()[12],"Show more did not move focus to the first new row");
    byID("ai-history-more").click();
    check(rows().length === 26 && !visible(byID("ai-history-more")) && document.activeElement === rows()[24],"the last page did not show");
    // The selected entry is on the page shown, however far down the list it is.
    rows()[25].click();
    choose("ai-history-kind","run");
    check(aiPage.history.selected === ais(29) && rows().length === 23 && row(29),"a filter change lost the selected entry");
    byID("ai-history-reset").click();
    check(rows().length === 26 && row(29).getAttribute("aria-current") === "true","the selected entry is not on the page shown");

    // An entry retention removed: the view moves to the newest, and focus leaves the part that went away.
    byID("ai-history-item-title").focus();
    await post("emit",delta(5,"ai.session.ended",[entry(state(mixed(),usage([]),{sessions:[]}))]));
    await until(() => rows().length === 6,"the removed entries stayed");
    check(aiPage.history.selected === ais(1) && document.activeElement === byID("ai-history-title") && !button("Show the session") && JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai status " + ais(1),"agentflow ai resume " + ais(1) + ' "PROMPT"']),"the view did not move on from a removed entry: " + JSON.stringify(commands(body)));
    // A kept draft that the draft view lists opens there.
    const draft = {session:ais(7),feature:"commit",harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/x",worktree_id:"first",state:"ready",started_by:"person",created_at:at(-9000),ended_at:at(-8000),manifest:null,denied:0,turn:0,
      draft:{session:ais(7),feature:"commit",state:"ready",finished:at(-8000),note:"x",candidates:[]}};
    await post("emit",delta(6,"ai.session.ended",[entry(state([kept(7,{kind:"draft",feature:"commit",prompt:"",transcript:false}),...mixed()],usage([]),{drafts:[draft],features:[{id:"commit",label:"Commit message",available:false,code:"feature_off"}]}))]));
    await until(() => rows().length === 7,"the kept draft did not show");
    row(7).click();
    // It opens there with or without a transcript: a draft's result is kept apart from it.
    check(button("Show the draft") && commands(body).length === 0 && body.querySelector(".ai-history-open").textContent.includes("Its transcript is not kept") && body.querySelector(".ai-history-open").textContent.includes("The draft's result is kept apart from it.")
      && !body.querySelector(".ai-history-open").textContent.includes("all that remains"),"a listed draft is not offered to open: " + body.querySelector(".ai-history-open").textContent);
    button("Show the draft").click();
    check(aiPage.drafts.selected === ais(7) && document.activeElement === byID("ai-draft-item-title"),"Show the draft did not open the draft view");

    // Usage: one row per feature and harness, cost per currency and never added across currencies.
    const table = [
      line("run","claude-acp",{sessions:12,failed:2,duration_ms:7500000,cost:[{currency:"USD",amount:4.2,sessions:9},{currency:"EUR",amount:0.0042,sessions:1}]}),
      line("commit","claude-acp",{sessions:30,duration_ms:192000,cost:[{currency:"USD",amount:0.8,sessions:30}]}),
      line("ci","codex",{sessions:3,failed:3,duration_ms:400,harness_name:hostile}),
      line("new_one","codex",{sessions:1,duration_ms:0})
    ];
    await post("emit",delta(7,"ai.session.ended",[entry(state(mixed(),usage(table)))]));
    await until(() => cells().length === 5,"the usage table did not show");
    await picture("ai-usage","#ai-history-usage");
    check(byID("ai-history-usage-summary").textContent.startsWith("46 sessions ended since ") && used.querySelector("caption").textContent === "Usage for each feature and harness"
      && JSON.stringify([...used.querySelectorAll("thead th")].map(cell => cell.textContent)) === JSON.stringify(["Feature","Harness","Sessions","Did not end well","Time","Cost, as reported"])
      && JSON.stringify(cells()[0]) === JSON.stringify(["Session","Claude Agent claude-acp","12","2","2 h 05 min","4.20 USD from 9 of 12 sessions0.0042 EUR from 1 of 12 sessions"])
      && JSON.stringify(cells()[1]) === JSON.stringify(["Commit message draft","Claude Agent claude-acp","30","0","3 min 12 s","0.80 USD from 30 of 30 sessions"])
      && cells()[2][0] === "CI triage draft" && cells()[2][1].startsWith("<img src=x") && cells()[2][4] === "under 1 s" && cells()[2][5] === "None reported" && cells()[3][0] === "new_one" && used.querySelector("tbody tr:last-child th code").textContent === "new_one" && cells()[3][4] === "0 s"
      && JSON.stringify(cells()[4]) === JSON.stringify(["All rows","46","5","2 h 08 min","5.00 USD from 39 of 46 sessions0.0042 EUR from 1 of 46 sessions"]),"the usage table is wrong: " + JSON.stringify(cells()));
    const notes = byID("ai-history-usage-notes").textContent;
    check(visible(byID("ai-history-usage-notes")) && notes.includes("ended with any code other than end_turn (the harness finished its turn) or cancelled. The answer is not judged: a draft that was not usable and ended with end_turn is not counted.") && notes.includes("as reported, may count resumed sessions twice") && notes.includes("not tokens spent") && notes.includes("never stops a session over cost") && used.querySelector("tbody th").scope === "row"
      && byID("ai-history-usage-body").tabIndex === 0 && byID("ai-history-usage-body").getAttribute("aria-label") === "Usage table" && !used.querySelector("button:not(.ai-delegate-jump-link), input, select, form"),"the usage labels are missing");
    // One row has no line of totals.
    await post("emit",delta(8,"ai.session.ended",[entry(state(mixed(),usage([table[0]],{sessions:0})))]));
    await until(() => cells().length === 1,"the single row did not show");
    check(!used.querySelector("tfoot") && byID("ai-history-usage-summary").textContent.startsWith("12 sessions ended since "),"a single row has totals");

    // The timeline says what the session an operation started used, in the harness's own figures.
    const op = extra => ({id:"op-run",operation:"ai.run",action:"ai_run",class:"local",client:"cli",worktree:"first",subject:"ai run",state:"applied",started:at(-600000),updated:at(-599000),steps:[],...extra});
    await post("emit",delta(9,"ai.session.ended",[entry({operations:[
      op({usage:{session:ais(1),harness:"claude-acp",code:"end_turn",duration_ms:192000,context_used:41200,context_size:200000,cost_reported:true,cost_amount:0.42,cost_currency:"USD"}}),
      op({id:"op-two",usage:{session:ais(2),harness:"codex\u202e-acp",code:"exited",duration_ms:0,context_used:0,context_size:0,cost_reported:true,cost_amount:1e300,cost_currency:"USD"}}),
      op({id:"op-three"})]},"timeline")]));
    document.querySelector('#rail button[data-view="overview"]').click();
    await until(() => byID("v-overview").classList.contains("on") && byID("timeline-list").children.length === 3,"the timeline did not show");
    const lines = [...byID("timeline-list").children].map(item => item.querySelector(".timeline-usage"));
    await picture("overview-timeline-usage","#timeline-list");
    check(visible(lines[0]) && lines[0].textContent === "AI session " + ais(1) + " on harness claude-acp ran for 3 min 12 s (end code end_turn). Context use: 41,200 of 200,000 (21%), as the harness last reported it, not tokens spent. Cost: 0.42 USD, as the harness reported it."
      && lines[1].textContent === "AI session " + ais(2) + " ended (end code exited). Cost: none reported." && !visible(lines[2]) && !byID("timeline-list").querySelector(".timeline-usage a"),"the timeline's usage is wrong: " + lines[0].textContent + " | " + lines[1].textContent);

    // The original calls its reader with damaged usage. The React build has no such global: the
    // same input goes through the stream and is read from the page.
    const cases = [
      [{session:ais(1),harness:"Claude\u200b"},"AI session " + ais(1) + ". Cost: none reported."],
      [{session:ais(1),harness:"claude-acp",duration_ms:9e15},"AI session " + ais(1) + " on harness claude-acp ran for 100000 h 00 min. Cost: none reported."],
      [{session:ais(1),cost_reported:true,cost_amount:2e9,cost_currency:"USD"},"AI session " + ais(1) + ". Cost: none reported."],
      [undefined,""],
      [{session:"ais_x"},""],
      [{session:ais(1),harness:7,code:"<b>",duration_ms:-1,context_used:"x",cost_reported:true,cost_amount:1,cost_currency:"usd"},"AI session " + ais(1) + ". Cost: none reported."],
      [{session:ais(1),cost_reported:false,cost_amount:1,cost_currency:"USD"},"AI session " + ais(1) + ". Cost: none reported."],
      [{session:ais(1),cost_reported:true,cost_amount:1,cost_currency:"USD"},"AI session " + ais(1) + ". Cost: 1.00 USD, as the harness reported it."],
    ];
    await post("emit",delta(10,"ai.session.ended",[entry({operations:cases.map(([usage], index) => op({id:"op-case-" + index,usage}))},"timeline")]));
    const usageOf = index => { const line = [...byID("timeline-list").children].find(item => item.dataset.key === "op-case-" + index)?.querySelector(".timeline-usage"); return visible(line) ? line.textContent : ""; };
    await until(() => byID("timeline-list").children.length === cases.length && usageOf(7) !== "","the damaged usage did not arrive");
    cases.forEach(([, text], index) => check(usageOf(index) === text,"a timeline usage is not read safely (case " + index + "): " + usageOf(index)));
    check(!byID("timeline-list").querySelector("img, script, iframe, b"),"a timeline usage became markup");

    // The views sent nothing, and nothing made untrusted text an element.
    check((await sent()).length === 0 && requests() === opened,"a view sent a request: " + started().slice(opened).map(item => item.name));
    check(inert(),"untrusted text became part of the page");
    check(!byID("page-ai").querySelector("img, script, iframe, a[href^=\"javascript:\"]"), "untrusted AI text became markup");
    check(refused.length === 0, "the console policy refused: " + refused.join("; "));
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
