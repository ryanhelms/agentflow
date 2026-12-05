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
  const entry = state => ({projection:"ai",repo,state});
  const overview = {projection:"overview",repo,worktree:"first",state:{branch:"main",head:"1111111",oid:"1111111aaaaaaa1111111aaaaaaa1111111aaaa",detached:false,changed:0,staged:0,unstaged:0,untracked:0,operation:"",config:{valid:true,problems:[]}}};
  const snapshot = (seq, states) => frame("snapshot",seq,{cursor:"v1:" + repo + "=" + seq,states:[overview,...states]});
  const delta = (seq, type, states) => frame("delta",seq,{event:{id:"e" + seq,type,repo,seq},states});

  // AISession.turns and .queued, the state idle, AIDraft.turn and .route
  // (projection_ai_state.go, ADR "Phase 10A AI projection additions").
  const ais = n => "ais_" + String(n).repeat(32);
  const hostile = "<img src=x onerror=\"document.title='owned'\"><script>document.title='owned'</script> [click](javascript:alert(1)) https://evil.example/x";
  const raised = n => "Turn " + n + " came from someone other than the person or agent who started the session: from this turn on, every write and command asks.";
  const item = (seq, kind, textValue) => ({seq,time:at(-60000 + seq * 1000),kind,text:textValue});
  const session = (n, state, extra = {}) => ({id:ais(n),harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/one",worktree_id:"first",branch:"issue-1",state,started_by:"person",client:"cli",home:"real",created_at:at(-60000),
    prompt:"Fix the failing test",items:[item(1,"prompt","Fix the failing test"),item(2,"message","Looking at it.")],truncated:false,tool_calls:[],counters:{},turns:1,queued:0,...extra});
  const routeSession = (n, extra = {}) => ({target:"session",session:ais(n),harness:"claude-acp",ceiling:"",reason:"A follow-up turn on the session already running in this worktree.",...extra});
  const routeDraft = {target:"draft",harness:"claude-acp",reason:"A fresh draft session in an empty folder: it cannot change files."};
  const message = "fix: keep the cache warm";
  const candidate = {operation:"commit.prepare",tool:"agentflow_commit_prepare",input:{message},cli:["agentflow","commit","--prepare","-m",message],fields:[{name:"message",label:"Message",value:message}]};
  const draft = (n, turn, extra = {}) => ({session:ais(n),feature:"commit",harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/one",worktree_id:"first",branch:"issue-1",state:"ready",started_by:"person",created_at:at(-60000),
    manifest:null,denied:0,turn,route:turn ? routeSession(n) : routeDraft,draft:{session:ais(n),feature:"commit",state:"ready",finished:at(0),note:"x",candidates:[candidate]},...extra});
  const state = (sessions, drafts = [], extra = {}) => ({sessions,running:sessions.filter(s => s.state !== "ended").length,max_running:2,drafts,features:[],delegations:[],compares:[],...extra});

  const page = byID("page-ai");
  const said = () => byID("live-announcer").textContent;
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name,width:"1440",scheme:"dark",clip}),{method:"POST"});
  const tag = () => byID("ai-session-state").textContent;
  const detail = () => byID("ai-session-detail").textContent;
  const facts = () => byID("ai-session-facts").textContent;
  const turnBlocks = () => [...byID("ai-items").querySelectorAll('.ai-item[data-kind="turn"]')];
  const titles = () => turnBlocks().map(node => node.querySelector("h4").textContent);
  const row = n => byID("ai-session-list").querySelector('.ai-row[data-session="' + ais(n) + '"]');
  const draftRows = () => [...byID("ai-draft-list").querySelectorAll(".ai-row")];
  const draftBody = () => byID("ai-draft-item-body");
  const inert = () => document.title !== "owned" && !page.querySelector("img, script, iframe, a[href^='javascript'], a[href^='http']");
  // Waits for the announcer to say text, then clears it so the next check reads only what comes after.
  async function heard(textValue, message) {
    await until(() => said().includes(textValue),message + ": " + said());
    const all = said();
    byID("live-announcer").textContent = "";
    return all;
  }

  let result = "passed";
  try {
    // The reader: idle is a state, turns and queued are counts, damaged values read as none.
    const A = AgentflowAI;
    const read = A.aiState({sessions:[session(1,"idle",{turns:3,queued:2}),session(2,"running",{turns:-1,queued:"x"})]});
    check(read.sessions[0].state === "idle" && read.sessions[0].turns === 3 && read.sessions[0].queued === 2 && read.sessions[1].turns === 0 && read.sessions[1].queued === 0,"turns and queued are not read safely: " + JSON.stringify(read.sessions.map(s => [s.state,s.turns,s.queued])));
    const idle = A.stateView(read.sessions[0]);
    check(idle.label === "Between turns" && idle.tone === "idle" && idle.live && idle.detail.includes("2 queued turns start next"),"the idle state is wrong: " + JSON.stringify(idle));
    check(A.stateView({...read.sessions[0],queued:0}).detail === "The last turn ended. The harness stays open for another turn, then the session ends.","an idle session with nothing queued is wrong");
    check(A.stateView({state:"running",turns:4}).detail === "The agent is working on turn 4." && A.stateView({state:"running",turns:1}).detail === "The agent is working.","a running turn is not named");
    // A routed draft marks its session's turn; a draft of another session or route does not.
    const marked = A.aiState({sessions:[session(1,"running",{turns:3})],drafts:[draft(1,3),draft(1,0),{...draft(9,2)},{...draft(1,2),route:{target:"draft"}}]});
    check(marked.sessions[0].routed.has(3) && marked.sessions[0].routed.size === 1,"routed turns are not read from the drafts: " + [...marked.sessions[0].routed.keys()]);
    // A session Agentflow started for a draft: its first prompt is the draft's request.
    const started = A.aiState({sessions:[session(1,"running")],drafts:[{...draft(1,0),route:{target:"new",harness:"claude-acp"}}]});
    check(started.sessions[0].routed.has(1) && started.sessions[0].routed.size === 1,"a session started for a draft is not read from the drafts");

    // The React session and AI page were opened above.


    // Turn 1 runs: no turn heading, and the allow rules are said for a session a person started.
    await post("emit",snapshot(1,[entry(state([session(1,"running")]))]));
    await until(() => tag() === "Running","the running session did not show");
    check(turnBlocks().length === 0 && detail() === "The agent is working." && !facts().includes("Turns"),"a first turn shows turn parts: " + facts());
    check(facts().includes("Your allow rules apply to every turn of this session.") && facts().includes("can make it write without asking"),"a person's session does not say its allow rules apply: " + facts());
    check(!byID("ai-body").querySelector("input, textarea, select") && byID("ai-session").querySelector("form") === null,"the session has a box to type a prompt in");
    byID("live-announcer").textContent = "";

    // Between turns: its own tag and mark, Cancel still offered, said once.
    await post("emit",delta(2,"ai.session.changed",[entry(state([session(1,"idle")]))]));
    await until(() => tag() === "Between turns","the idle state did not show: " + tag());
    check(byID("ai-session-state").dataset.tone === "idle" && getComputedStyle(byID("ai-session-state").querySelector(".state-mark")).borderStyle === "dashed" && !byID("ai-cancel-open").hidden,"between turns has no mark of its own, or Cancel is gone");
    check(byID("ai-summary").textContent.startsWith("1 session · 1 between turns."),"the summary does not count a session between turns: " + byID("ai-summary").textContent);
    await heard("Session Claude Agent: between turns","going idle was not announced");

    // A turn is queued: the count in the facts and the row, said once, and the cancel question names it.
    await post("emit",delta(3,"ai.session.turn",[entry(state([session(1,"idle",{queued:1})]))]));
    await until(() => facts().includes("Turns1 turn so far · 1 queued"),"the queue did not show: " + facts());
    check(row(1).querySelector(".ai-row-turns").textContent === "1 turn so far · 1 queued" && !row(1).querySelector(".ai-row-turns").hidden && detail() === "The last turn ended. The queued turn starts next.","the row or the detail does not show the queue");
    const queuedSaid = await heard("Session Claude Agent: 1 turn queued","the queued turn was not announced");
    check(!queuedSaid.includes("between turns"),"an unchanged state was said again: " + queuedSaid);
    byID("ai-cancel-open").click();
    check(document.activeElement === byID("ai-cancel-no") && byID("ai-cancel-queued").textContent === "The queued turn is dropped and never runs." && !byID("ai-cancel-queued").hidden
      && byID("ai-cancel-confirm").getAttribute("aria-describedby") === "ai-cancel-queued","the cancel question does not say the queued turn is dropped");
    byID("ai-cancel-no").click();
    check(byID("ai-cancel-confirm").hidden && document.activeElement === byID("ai-cancel-open"),"Keep it running did not close the question");

    // Turn 2 starts: both turns are headings in the stream; the start is said in place of "running".
    const two = session(1,"running",{turns:2,items:[item(1,"prompt","Fix the failing test"),item(2,"message","Looking at it."),item(3,"prompt","Again, and run the tests " + hostile),item(4,"message","Running them.")]});
    await post("emit",delta(4,"ai.session.turn",[entry(state([two]))]));
    await until(() => titles().length === 2,"the turns did not show in the stream: " + titles());
    check(JSON.stringify(titles()) === JSON.stringify(["Turn 1 started","Turn 2 started"]) && turnBlocks()[0].textContent.includes("Its prompt is under Prompt.") && detail() === "The agent is working on turn 2.","the turn headings are wrong: " + titles());
    const prompt2 = turnBlocks()[1].querySelector("details");
    check(prompt2 && prompt2.querySelector("summary").textContent === "What turn 2 was asked" && !prompt2.open,"turn 2's prompt is not behind a closed summary");
    prompt2.querySelector("summary").focus();
    prompt2.open = true;
    await until(() => prompt2.querySelector("pre"),"turn 2's prompt did not open");
    check(prompt2.querySelector("pre").textContent.startsWith("Again, and run the tests <img") && prompt2.querySelector("pre").getAttribute("aria-label") === "Prompt of turn 2" && inert(),"turn 2's prompt is not shown as text");
    const turnSaid = await heard("Session Claude Agent: turn 2 started","the turn's start was not announced");
    check(!turnSaid.includes("running"),"the turn's start was said twice: " + turnSaid);
    check(row(1).querySelector(".ai-row-turns").textContent === "2 turns so far" && facts().includes("Turns2 turns so far"),"the turn count is wrong after turn 2");

    // Turn 3 is routed draft work: the stream marks it, says the allow rules, and the draft shows where it ran.
    const manifestRecord = JSON.stringify({feature:"commit",parts:[{kind:"diff",label:"staged changes"}]});
    const three = session(1,"idle",{turns:3,items:[...two.items,item(5,"prompt",manifestRecord),item(6,"message","Done.")]});
    await post("emit",delta(5,"ai.draft.finished",[entry(state([three],[draft(1,3)]))]));
    await until(() => titles().length === 3 && turnBlocks()[2].dataset.tone === "warn","the routed turn is not marked");
    // The open prompt of turn 2 stayed open across the update.
    check(turnBlocks()[1].querySelector("details").open,"an open prompt closed on an update");
    check(turnBlocks()[2].textContent.includes("Agentflow routed draft work here.") && turnBlocks()[2].querySelector(".ai-warn").textContent === "This turn ran under your allow rules. Its data was written by others and could make it write without asking.","the routed turn does not say it runs under the person's allow rules: " + turnBlocks()[2].textContent);
    // Who wrote a prompt is not who asked for the turn. Turn 3 was asked from a terminal by the person, and its text
    // is the request Agentflow built: the box says so. Turn 2, a person's follow-up that is not known to be draft
    // work, does not claim that the person wrote it.
    const author = block => block.querySelector(".ai-prompt-box");
    const routedPrompt = turnBlocks()[2].querySelector("details");
    routedPrompt.querySelector("summary").click();
    await until(() => author(routedPrompt),"turn 3's prompt did not open");
    await picture("ai-turns","#ai-items");
    await picture("ai-turns-facts","#ai-session-facts");
    check(author(routedPrompt).dataset.author === "draft" && author(routedPrompt).querySelector(".ai-prompt-by").textContent.startsWith("Agentflow built this prompt for a draft.") && !author(routedPrompt).textContent.includes("You wrote"),"a routed draft's prompt reads as the person's own: " + author(routedPrompt).querySelector(".ai-prompt-by").textContent);
    check(author(turnBlocks()[1]).dataset.author !== "draft" && !author(turnBlocks()[1]).querySelector(".ai-prompt-by").textContent.includes("You wrote this prompt") && !author(turnBlocks()[1]).classList.contains("ai-agent-data"),"a follow-up turn's prompt claims an author the page does not know: " + author(turnBlocks()[1]).querySelector(".ai-prompt-by").textContent);
    check(byID("ai-prompt-body").querySelector(".ai-prompt-box").dataset.author === "person","the first prompt of a person's session is not the person's");
    const both = await heard("Commit message draft from turn 3: ready to read, 1 candidate","the turn's draft was not announced");
    check(both.includes("Session Claude Agent: turn 3 started, between turns") && !both.includes("draft started"),"the routed turn's announcements are wrong: " + both);
    check(draftRows().length === 1 && draftRows()[0].dataset.draft === ais(1) + ":3" && draftRows()[0].textContent.includes("Written by turn 3 of a session"),"the turn's draft row is wrong");
    const route = () => draftBody().querySelector(".ai-draft-route");
    check(route() && route().dataset.target === "session" && route().getAttribute("aria-label") === "Where this draft ran" && route().textContent.includes("Where it ranA turn of this worktree's session")
      && route().textContent.includes("What that meansIt ran as a follow-up turn of the agentflow session in this worktree") && !route().textContent.includes("running") && route().textContent.includes("TurnTurn 3 of the session")
      && route().textContent.includes("Data went toClaude Agent (claude-acp)") && route().textContent.includes("Asks you first nowAnything your allow rules do not allow."),"the route is wrong: " + (route() && route().textContent));
    check(route().querySelector(".ai-warn").textContent === "This session uses your allow rules. The data in this request was written by others and can make it write without asking.","the draft does not say it ran under the person's allow rules");
    check(draftBody().textContent.includes("Session started byYou") && !draftBody().textContent.includes("Requested by") && !draftBody().querySelector('[data-action="cancel"]')
      && draftBody().querySelector(".ai-draft-sent").textContent.includes("Turn 3 of the session wrote this draft."),"a turn's draft reads as a draft session: " + draftBody().textContent.slice(0,400));
    // Show the session: a button, reachable by keyboard, that moves focus to the session.
    const show = route().querySelector(".ai-draft-route-open");
    check(show && show.tagName === "BUTTON" && show.textContent === "Show the session","there is no button to show the session");
    show.focus();
    show.click();
    check(document.activeElement === byID("ai-session-title"),"Show the session did not move focus to the session");

    // Two drafts of one session's turns are two rows, and each can be read.
    await post("emit",delta(6,"ai.draft.finished",[entry(state([three],[draft(1,3),draft(1,2,{feature:"pr",draft:{session:ais(1),feature:"pr",state:"invalid",note:"x",candidates:[]},state:"invalid"})]))]));
    await until(() => draftRows().length === 2,"two turn drafts of one session collapsed into one row");
    draftRows()[1].click();
    await until(() => draftBody().textContent.includes("TurnTurn 2 of the session"),"the second turn's draft did not open");
    byID("live-announcer").textContent = "";

    // A ceiling a later turn raised: the facts name the turn, the note stands out, and the change is said.
    const up = session(1,"running",{turns:4,ceiling:"confirm",items:[...three.items,item(7,"info",raised(4)),item(8,"prompt","Queued by another person"),item(9,"message","On it.")]});
    await post("emit",delta(7,"ai.session.turn",[entry(state([up],[draft(1,3,{route:routeSession(1,{ceiling:"confirm"})})]))]));
    await until(() => facts().includes("From turn 4 on, everything except reading inside the worktree asks you first. That turn came from someone other than you."),"the raised ceiling is not named with its turn: " + facts());
    check(!facts().includes("An agent started this session") && !facts().includes("Your allow rules apply"),"a raised ceiling reads as an agent's session or keeps the allow rules: " + facts());
    const note = byID("ai-items").querySelector('.ai-item[data-kind="ceiling"]');
    check(note && note.dataset.tone === "warn" && note.textContent === "Asks you first " + raised(4) && note.nextElementSibling === turnBlocks()[3],"the ceiling note is not next to the turn that raised it");
    // Turn 3 ran before the raise, so it still says it ran under the person's rules.
    check(turnBlocks()[2].querySelector(".ai-warn") !== null,"a turn before the raise lost its allow-rules note");
    await heard("Session Claude Agent: turn 4 started, everything except reading now asks you first","the raised ceiling was not announced");
    // Turn 3 ran before the raise at turn 4, so its draft still says it ran under the person's rules.
    await until(() => route().textContent.includes("Asks you first nowEvery write and command.") && route().querySelector(".ai-warn")?.textContent.startsWith("This turn ran under your allow rules, before the session began to ask first."),"the draft of a turn before the raise lost its allow-rules note");


    // An agent's session keeps its words, and a person's ended single-turn session says nothing about routed work.
    const agent = session(2,"running",{started_by:"agent",client:"claude-code",ceiling:"confirm",created_at:at(-1000)});
    const done = session(3,"ended",{code:"end_turn",created_at:at(-90000)});
    await post("emit",delta(8,"ai.session.changed",[entry(state([agent,up,done]))]));
    await until(() => row(2) && row(3),"the other sessions did not show");
    row(2).click();
    await until(() => facts().includes("An agent started this session. Everything except reading inside the worktree asks you first."),"an agent's session lost its limits: " + facts());
    row(3).click();
    await until(() => tag() === "Finished","the ended session did not open");
    check(!facts().includes("Limits") && turnBlocks().length === 0,"an ended single-turn session shows turn parts: " + facts());

    // When older items are no longer kept, turns are not numbered: the count could be wrong.
    const cut = session(4,"running",{turns:7,truncated:true,created_at:at(0),items:[item(300,"message","…"),item(301,"prompt","Next one"),item(302,"message","Ok.")]});
    await post("emit",delta(9,"ai.session.turn",[entry(state([cut,agent,up,done]))]));
    await until(() => row(4),"the cut session did not show");
    row(4).click();
    await until(() => titles().length === 1,"a turn in a cut stream did not show");
    check(titles()[0] === "A new turn started" && turnBlocks()[0].querySelector("summary").textContent === "What this turn was asked" && facts().includes("Turns7 turns so far"),"a turn in a cut stream is numbered: " + titles());

    // A fresh draft says where it ran, and one from a daemon before phase 10A too.
    await post("emit",delta(10,"ai.draft.finished",[entry(state([cut],[draft(5,0),{...draft(6,0),route:undefined},{...draft(7,0),route:{target:"new",harness:"claude-acp",reason:""}}]))]));
    await until(() => draftRows().length === 3,"the fresh drafts did not show");
    draftRows()[0].click();
    await until(() => route() && route().dataset.target === "draft","the fresh draft's route did not show");
    check(route().textContent.includes("Where it ranA fresh draft session") && route().textContent.includes("What that meansA fresh draft session in an empty folder: it cannot change files.") && !route().textContent.includes("Data went to") && !route().querySelector(".ai-warn")
      && draftBody().textContent.includes("Requested byYou") && !route().querySelector(".ai-draft-route-open"),"the fresh draft's route is wrong: " + route().textContent);
    draftRows()[1].click();
    await until(() => route().textContent.includes("It ran in an empty folder with no tools, so it could not change files."),"a draft without a route is not read as a fresh draft");
    // A new session always asks first, even when its route carries no ceiling.
    draftRows()[2].click();
    await until(() => route().dataset.target === "new","the new-session draft did not open");
    check(route().textContent.includes("Asks you first nowEvery write and command.") && !route().querySelector(".ai-warn"),"a new session does not say it asks first: " + route().textContent);

    // The page sent only the requests the reader made: none here.
    const all = await sent();
    check(all.length === 0,"the page sent a request: " + JSON.stringify(all));
    check(inert(),"untrusted text became part of the page");
    check(!byID("page-ai").querySelector("img, script, iframe, a[href^=\"javascript:\"]"), "untrusted AI text became markup");
    check(refused.length === 0, "the console policy refused: " + refused.join("; "));
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
