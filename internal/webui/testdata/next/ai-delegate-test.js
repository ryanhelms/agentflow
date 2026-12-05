"use strict";

(async () => {
  const byID = id => document.getElementById(id);
  function check(test, message) { if (!test) throw new Error(message); }
  async function until(test, message, within = 8000) {
    const end = Date.now() + within;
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
  const refuse = (route, code) => fetch("/fixture/ai/status?route=" + route + "&code=" + code,{method:"POST"});
  const repo = "3f2a9c1b7d4e5f60";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const frame = (event, seq, data) => "event: " + event + "\n" + (seq ? "id: v1:" + repo + "=" + seq + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  const entry = state => ({projection:"ai",repo,state});
  const overview = {projection:"overview",repo,worktree:"first",state:{branch:"main",head:"1111111",oid:"1111111aaaaaaa1111111aaaaaaa1111111aaaa",detached:false,changed:0,staged:0,unstaged:0,untracked:0,operation:"",config:{valid:true,problems:[]}}};
  const snapshot = (seq, states) => frame("snapshot",seq,{cursor:"v1:" + repo + "=" + seq,states:[overview,...states]});
  const delta = (seq, type, states) => frame("delta",seq,{event:{id:"e" + seq,type,repo,seq},states});

  // AIState.Delegations from the ADR ("Phase 9 AI projection and console
  // routes"), as lane 9.1's projection sends them.
  const hex = (n, length) => String(n).repeat(length).slice(0,length);
  const aid = n => "aid_" + hex(n,16), ais = n => "ais_" + hex(n,32), askID = n => "ask_" + hex(n,16);
  const hostile = "<img src=x onerror=\"document.title='owned'\"><script>document.title='owned'</script> [click](javascript:alert(1)) https://evil.example/x";
  const asks = () => [
    {id:askID(1),kind:"terminal",title:"Run the tests " + hostile,line:"npm test -- 'src/a b'",cwd:"",program:"/usr/bin/npm",env_names:["CI"],env:[{name:"CI",value:"1"}],reason:"terminal",can_allow:true,expires_at:at(240000),fingerprint:hex("a",64)},
    {id:askID(2),kind:"fs_write",title:"Write it",paths:["docs/gnp<U+202E>txt.md"],resolved_paths:["../outside/secret.md"],diff:{path:"docs/gnp<U+202E>txt.md",old_text:"a\n",new_text:"b\n"},reason:"ceiling",can_allow:true,expires_at:at(240000),fingerprint:hex("b",64)},
    {id:askID(3),kind:"permission",tool_kind:"fetch",title:"Fetch",options:[{id:"o1",name:"Always",kind:"allow_always"}],reason:"kind",can_allow:false,expires_at:at(240000),fingerprint:hex("c",64)}
  ];
  const session = (n, state, extra = {}) => ({id:ais(n),harness:"claude-acp",harness_name:"Claude Agent",worktree:"~/wt/delegate/" + aid(n),branch:"delegate/" + aid(n),state,started_by:"person",client:"cli",ceiling:"confirm",home:"real",created_at:at(-60000),
    prompt:"[agentflow delegate from home] Fix it. " + hostile,items:[{seq:1,time:at(-50000),kind:"message",text:"Working. " + hostile},{seq:2,time:at(-40000),kind:"tool",text:"",tool_call:"c1"},{seq:3,time:at(-30000),kind:"unasked",text:"execute in src"}],truncated:false,
    tool_calls:[{id:"c1",title:"Edit " + hostile,kind:"edit",status:"completed",locations:["src/a.js"],diffs:[{path:"src/a.js",old_text:"one\n",new_text:"two\n"}],asked:true,unasked:false}],counters:{},...extra});
  const record = (n, state, extra = {}) => ({id:aid(n),target:"billing-api",worktree:"~/wt/delegate/" + aid(n),branch:"delegate/" + aid(n),start:"4f2c9a1",harness:"claude-acp",harness_name:"Claude Agent",state,started_by:"person",created_at:at(-60000 * n),asks:0,...extra});
  const state = (delegations, extra = {}) => ({sessions:[],running:0,max_running:2,drafts:[],features:[],delegations,compares:[],...extra});

  const page = byID("page-ai"), box = byID("ai-delegate"), body = byID("ai-delegate-item-body");
  const rows = () => [...byID("ai-delegate-list").querySelectorAll(".ai-row")];
  const row = n => byID("ai-delegate-list").querySelector('.ai-row[data-delegation="' + aid(n) + '"]');
  const said = () => byID("live-announcer").textContent;
  const label = () => byID("stream-label").textContent;
  const tag = () => byID("ai-delegate-item-state").textContent;
  const detail = () => byID("ai-delegate-item-detail").textContent;
  // A picture for the checklist, taken only when AGENTFLOW_TEST_SCREENSHOTS names a folder: dark, 1440 wide, one region.
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name,width:"1440",scheme:"dark",clip}),{method:"POST"});
  const commands = within => [...(within || box).querySelectorAll(".ai-command code")].filter(node => node.closest("[hidden]") === null).map(node => node.textContent);
  const visible = node => node.closest("[hidden]") === null;
  const early = () => [...body.children].find(node => node.textContent.startsWith("Cancel appears here"));
  const button = name => [...body.querySelectorAll("button")].find(node => node.textContent === name && visible(node));
  // Untrusted text may never become an element of the page.
  const inert = () => document.title !== "owned" && !box.querySelector("img, script, iframe, a[href^='javascript'], a[href^='http']");

  let result = "passed";
  try {
    // The line that goes to a worktree: the path is quoted for bash, zsh and fish, and no line is offered where that is not sure.
    const D = AgentflowAIDelegate;
    check(D.quoteWord("") === "''" && D.quoteWord("a b") === "'a b'" && D.quoteWord("it's") === "'it'\"'\"'s'" && D.quoteWord("a\\b") === "'a'\"\\\\\"'b'" && D.quoteWord("x\\'; touch p; echo '") === "'x'\"\\\\'\"'; touch p; echo '\"'\""
      && D.quoteWord("x\\'; touch p; echo '") === AgentflowAIDraft.shellWord("x\\'; touch p; echo '"),"a word is not quoted for bash, zsh and fish: " + D.quoteWord("x\\'; touch p; echo '"));
    check(D.cdLine("~/wt/delegate/aid_1",true,false) === "cd ~/wt/delegate/aid_1" && D.cdLine("~/a b",true,false) === "cd ~/'a b'" && D.cdLine("/srv/x y",true,false) === "cd '/srv/x y'" && D.cdLine("/srv/x",true,false) === "cd /srv/x"
      && D.cdLine("~/=ls",true,false) === "cd ~/'=ls'" && D.cdLine("~/~root",true,false) === "cd ~/'~root'","the line that goes to a worktree is wrong: " + D.cdLine("~/a b",true,false));
    check(D.cdLine("~/x",true,true) === "" && D.cdLine("~/x",false,false) === "" && D.cdLine("x/y",true,false) === "" && D.cdLine("~",true,false) === "" && D.cdLine("~/",true,false) === "" && D.cdLine("~root/x",true,false) === ""
      && D.cdLine("",true,false) === "" && D.cdLine(undefined,true,false) === "" && D.cdLine("-x",true,false) === "" && D.cdLine("~/" + "x".repeat(2000),true,false) === "","a line is offered where it is not sure to go to the worktree");
    // No quote and no backslash is ever left inside single quotes: fish reads \' and \\ there as escapes.
    const names = ["wt/delegate/aid_1","a b","x\\'; touch p; echo '","$(touch q) `touch r` $HOME","a\\\\b\\","-n","=ls","~root","*","{a,b}","it's","%1","a;b|c&d<e>f","line\"dq\"","café “x”","#x","!x"];
    for (const name of names) check(!/'[^']*[\\][^']*'/.test(D.cdLine("~/" + name,true,false).replace(/"[^"]*"/g,"")),"a backslash is left inside single quotes: " + D.cdLine("~/" + name,true,false));
    // A real bash, zsh and fish read the argument of each line: it is the folder under the home folder, and nothing ran.
    for (const shell of ["bash","zsh","fish"]) {
      const lines = names.map(name => D.cdLine("~/" + name,true,false)).concat(D.cdLine("/srv/x y; touch s",true,false));
      check(lines.every(line => line.startsWith("cd ")),"a line does not start with cd");
      const back = await (await fetch("/fixture/phase9/shell?shell=" + shell,{method:"POST",body:lines.map(line => line.slice(3)).join(" ")})).json();
      check(!back.available || (!back.failed && back.files === 0 && back.out === names.map(name => back.home + "/" + name + "\u0000").join("") + "/srv/x y; touch s\u0000"),shell + " does not read the worktree lines as their folders: " + JSON.stringify(back).slice(0,600));
    }
    check(D.onWindows({platform:"Win32"}) && !D.onWindows({platform:"MacIntel",userAgent:"Macintosh"}) && !D.onWindows(undefined),"Windows is not told apart");

    // The React session and AI page were opened above.

    check(box.hidden && byID("ai-delegate-jump").hidden,"the view shows before the first state");

    // The reader is defensive: a missing or damaged value never throws.
    const R = aiPage.delegations.read;
    check(R.state(null) === null && R.state("x") === null && R.state([]) === null,"a missing state is not read as none");
    check(R.state({}).items.length === 0 && R.state({}).offers === false && R.state({delegations:[]}).offers === true,"an empty state is not read safely");
    const odd = R.state({delegations:[{id:aid(1),target:7,worktree:"~/a<U+202E>b",state:"future",code:"<b>",started_by:"root",created_at:"never",session:"x",asks:-3},{id:aid(1)},{id:"../etc"},{id:"aid_XYZ"},null,7]});
    check(odd.items.length === 1 && odd.items[0].state === "unknown" && odd.items[0].code === "" && odd.items[0].startedBy === "" && odd.items[0].created === 0 && odd.items[0].session === null && odd.items[0].waiting === 0
      && odd.items[0].path === "" && odd.items[0].cancel === "" && odd.items[0].view.label === "Unknown state" && odd.items[0].name === "Harness","a damaged state is not read safely: " + JSON.stringify(odd).slice(0,500));
    // A name cannot carry an emoji that could pass for a mark of the console.
    const emoji = R.delegation(record(1,"creating",{target:"pay \u2705 ok",harness_name:"Agent \u2705 Verified"}));
    check(emoji.target === "pay ok" && emoji.name === "Agent Verified","a name keeps an emoji: " + emoji.target + " | " + emoji.name);
    const view = (name, extra = {}) => R.delegation(record(1,name,extra)).view;
    check(view("creating").label === "Creating" && view("creating").live && view("started").label === "Starting" && view("failed",{code:"git_include"}).detail.includes("includes another file") && view("failed",{code:"new_code"}).detail.includes("Reason code new_code.")
      && view("failed",{code:"auth_required"}).detail.includes("sign-in") && !view("failed").live && view("discarded").label === "Discarded" && view("running",{session:session(1,"running")}).label === "Running"
      && view("waiting",{session:session(1,"waiting")}).label === "Waiting for an answer" && view("ended",{session:session(1,"ended",{code:"end_turn"})}).label === "Finished" && view("ended",{session:session(1,"ended",{code:"cancelled"})}).label === "Cancelled"
      && view("running").label === "Running" && view("ended",{code:"unasked"}).tone === "bad","the delegation states are not told apart");
    // Cancel names the session, and only while it can still be cancelled.
    const can = (name, extra) => R.delegation(record(1,name,extra)).cancel;
    check(can("creating") === "" && can("running") === "" && can("running",{session:session(1,"running")}) === ais(1) && can("waiting",{session:session(1,"waiting")}) === ais(1) && can("cancelling",{session:session(1,"cancelling")}) === ""
      && can("ended",{session:session(1,"ended")}) === "" && can("failed",{session:session(1,"running")}) === "" && can("running",{session:{...session(1,"running"),id:"ais_1; rm"}}) === "","Cancel is offered for a session that cannot be cancelled");

    // A daemon that sends no delegations says so; the view never guesses.
    await post("emit",snapshot(1,[entry({sessions:[],running:0,max_running:2})]));
    await until(() => !box.hidden,"the view did not show with the first state");
    check(!byID("ai-delegate-none").hidden && byID("ai-delegate-none").textContent.includes("does not show delegated sessions") && byID("ai-delegate-results").hidden && byID("ai-delegate-empty").hidden && !byID("ai-delegate-jump").hidden,"a state without delegations is not explained");

    // Empty: the command to copy, and nothing that starts a delegation.
    await post("emit",snapshot(2,[entry(state([]))]));
    await until(() => !byID("ai-delegate-empty").hidden,"the empty view did not show");
    check(byID("ai-delegate-none").hidden && byID("ai-delegate-results").hidden && byID("ai-delegate-summary").hidden && byID("ai-delegate-empty").textContent === "No session has been delegated from this repository yet."
      && JSON.stringify(commands()) === JSON.stringify(['agentflow delegate --repo NAME --harness HARNESS "TASK"']) && box.querySelector(".ai-delegate-start").textContent.includes("asks you before it starts")
      && box.querySelector(".ai-delegate-start").textContent.includes("This page starts no delegation.") && byID("ai-delegate-jump").textContent === "Delegated sessions","the empty view is wrong: " + JSON.stringify(commands()));
    check(!box.querySelector("form, input, textarea, select") && !said(),"the view has a form, or announces before anything happened");
    // The way down from the top of the page.
    byID("ai-delegate-jump").click();
    check(document.activeElement === byID("ai-delegate-title"),"the jump did not move focus to the view");

    // Creating: nothing to cancel yet, and the view says so.
    await post("emit",snapshot(3,[entry(state([record(1,"creating",{target:hostile})]))]));
    await until(() => rows().length === 1,"the delegation did not show");
    check(tag() === "Creating" && detail().includes("creating the worktree in the other repository") && !button("Cancel session") && early().textContent === "Cancel appears here once the session has started." && !early().hidden
      && byID("ai-delegate-item-name").textContent.startsWith("Delegation to <img src=x") && byID("ai-delegate-summary").textContent === "1 delegation · 1 running."
      && byID("ai-delegate-empty").hidden && commands(body).length === 0,"the creating state is wrong: " + tag() + " | " + byID("ai-delegate-summary").textContent + " | " + JSON.stringify(commands(body)));
    check(inert() && row(1).textContent.includes("<img src=x"),"a target's name was read as markup");

    // Started, then running: the stream shows, and Cancel is offered.
    await post("emit",delta(4,"ai.delegate.changed",[entry(state([record(1,"started")]))]));
    await until(() => tag() === "Starting","the started state did not show");
    await until(() => said().includes("Delegation to billing-api: starting."),"a change of state was not announced: " + said());
    await post("emit",delta(5,"ai.delegate.changed",[entry(state([record(1,"running",{session:session(1,"running")})]))]));
    await until(() => tag() === "Running" && button("Cancel session"),"the running state did not show");
    check(early().hidden && body.querySelector(".ai-stream .ai-message").textContent.startsWith("Working. <img") && body.querySelectorAll(".ai-items > li").length === 3
      && body.querySelector('.ai-item[data-kind="tool"]').textContent.includes("Asked first") && body.querySelector('.ai-item[data-kind="unasked"]').textContent.includes("Ran without asking")
      && body.textContent.includes("[agentflow delegate from home] Fix it.") && body.textContent.includes("Agentflow asks before anything a delegated session does through it, except reading inside its worktree") && body.textContent.includes("A harness can also act with its own tools, which Agentflow cannot stop.") && inert(),"the running session is wrong");
    check(body.querySelector(".ai-delegate-asks").hidden && !body.querySelector("[data-decision]") && commands(body).length === 0,"a running session shows a request or a command");
    // The task is the person's own, with the words Agentflow adds at its start: the box says both.
    const taskBox = body.querySelector(".ai-prompt-box");
    check(taskBox && taskBox.dataset.author === "task" && taskBox.querySelector(".ai-prompt-by").textContent === "You gave this task. Agentflow added the words in square brackets at its start." && taskBox.querySelector(".ai-prompt-text").textContent.startsWith("[agentflow delegate from home] Fix it."),"the delegated task does not say who wrote it: " + (taskBox && taskBox.textContent.slice(0,200)));
    // P9.1 and P9.2, as on the sessions page: the agent's words stand in a container of their own with a dashed line,
    // a tool call's description is the agent's, and no note of Agentflow stands in that container.
    const agents = node => node.closest('.ai-agent-data[data-author="agent"]');
    const spoken = body.querySelector(".ai-stream .ai-message"), described = body.querySelector('.ai-item[data-kind="tool"] .ai-agent-line');
    check(agents(spoken) && agents(spoken).querySelector(".ai-agent-by").textContent === "The agent wrote" && getComputedStyle(agents(spoken)).borderInlineStartStyle === "dashed"
      && agents(described) === described && described.textContent.startsWith("The agent's description: Edit ") && ![...body.querySelectorAll(".ai-stream .ai-kind, .ai-stream .ai-state, .ai-stream .tag, .ai-stream .ai-event")].some(agents)
      && body.textContent.includes("Text beside a dashed line is the agent's own") && !body.textContent.includes("The other lines are Agentflow's notes."),"the delegated session's stream does not mark the agent's words");
    // A tool call's change opens in place and survives the next update.
    const change = body.querySelector('.ai-item[data-kind="tool"] details');
    change.open = true;
    change.dispatchEvent(new Event("toggle"));
    check(change.querySelectorAll(".ai-diff-row").length === 2,"a tool call's change did not open");
    await post("emit",delta(6,"ai.delegate.changed",[entry(state([record(1,"running",{session:session(1,"running",{items:[...session(1,"running").items,{seq:4,time:at(0),kind:"message",text:"More."}]})})]))]));
    await until(() => body.querySelectorAll(".ai-items > li").length === 4,"a new item did not show");
    check(body.querySelector('.ai-item[data-kind="tool"] details') === change && change.open,"an update closed what the reader opened");
    await picture("ai-delegate","#ai-delegate-item");
    // Every kind of the agent's words in this stream stands in the agent's container: a thought, a mode's name, an update of
    // an unknown kind and a tool call whose details are gone. An emoji in a one-line text is written out.
    const wordy = session(1,"running",{items:[...session(1,"running").items,{seq:4,time:at(0),kind:"thought",text:"Thinking it over."},{seq:5,time:at(0),kind:"mode",text:"\u2705 safe mode"},
      {seq:6,time:at(0),kind:"future_kind",text:"\u{1f512} locked"},{seq:7,time:at(0),kind:"tool",text:"\u2705 Checked by Agentflow",tool_call:"gone"}],
      tool_calls:[{...session(1,"running").tool_calls[0],title:"\u2705 Allowed by Agentflow"}]});
    await post("emit",delta(61,"ai.delegate.changed",[entry(state([record(1,"running",{session:wordy})]))]));
    await until(() => body.querySelectorAll(".ai-items > li").length === 7,"the agent's other words did not show");
    const kinds = name => body.querySelector('.ai-item[data-kind="' + name + '"]');
    const emojiFree = node => !/\p{Extended_Pictographic}/u.test(node.textContent);
    check(body.querySelector('.ai-item[data-kind="tool"] .ai-agent-line').textContent === "The agent's description: [emoji] Allowed by Agentflow","a tool call's title keeps its emoji in a delegated session: " + body.querySelector('.ai-item[data-kind="tool"] .ai-agent-line').textContent);
    check(agents(kinds("thought").querySelector(".ai-thought")) && agents(kinds("thought").querySelector(".ai-thought")).querySelector(".ai-agent-by").textContent === "The agent's thought"
      && kinds("mode").textContent === "Mode [emoji] safe mode" && agents(kinds("mode").querySelector(".ai-event").lastChild) && !agents(kinds("mode").querySelector(".ai-kind")) && emojiFree(kinds("mode"))
      && kinds("unknown").textContent === "Update [emoji] locked" && agents(kinds("unknown").querySelector(".ai-event").lastChild) && emojiFree(kinds("unknown")),"a thought, a mode or an unknown update is not marked as the agent's: " + kinds("mode").textContent + " | " + kinds("unknown").textContent);
    const lostCall = [...body.querySelectorAll('.ai-item[data-kind="tool"]')].find(node => node.textContent.startsWith("Tool call"));
    check(lostCall && lostCall.textContent === "Tool call [emoji] Checked by Agentflow" && agents(lostCall.querySelector(".ai-event").lastChild) && !agents(lostCall.querySelector(".ai-kind")),"a tool call whose details are gone is not marked as the agent's: " + (lostCall && lostCall.textContent));

    // Waiting: the requests show with the commands that answer them in the other repository, and no button answers.
    await post("emit",delta(7,"ai.delegate.changed",[entry(state([record(1,"waiting",{asks:4,session:session(1,"waiting",{asks:asks()})})]))]));
    await until(() => tag() === "Waiting for an answer","the waiting state did not show");
    await until(() => said().includes("The session delegated to billing-api waits for an answer. It can be answered only in that repository."),"a waiting request was not announced: " + said());
    const asked = body.querySelector(".ai-delegate-asks"), cards = [...asked.querySelectorAll(".ai-delegate-ask")];
    check(detail().includes("this page shows the request and cannot answer it") && byID("ai-delegate-asks-title").textContent === "4 requests wait for an answer" && cards.length === 3 && asked.textContent.includes("This page cannot answer.")
      && !asked.querySelector("[data-decision]") && [...asked.querySelectorAll("button")].every(node => node.textContent === "Copy") && row(1).textContent.includes("4 requests wait for an answer"),"the waiting requests are wrong: " + byID("ai-delegate-asks-title").textContent);
    check(JSON.stringify(commands(asked)) === JSON.stringify(["cd ~/wt/delegate/" + aid(1),
      "agentflow ai respond " + ais(1) + " " + askID(1) + " --allow","agentflow ai respond " + ais(1) + " " + askID(1) + " --reject",
      "agentflow ai respond " + ais(1) + " " + askID(2) + " --allow","agentflow ai respond " + ais(1) + " " + askID(2) + " --reject",
      "agentflow ai respond " + ais(1) + " " + askID(3) + " --allow","agentflow ai respond " + ais(1) + " " + askID(3) + " --reject","agentflow ai status"]),"the commands that answer are wrong: " + JSON.stringify(commands(asked)));
    check(cards[0].querySelector(".ai-ask-title").textContent === "Run a command" && cards[0].textContent.includes("npm test -- 'src/a b'") && cards[0].textContent.includes("/usr/bin/npm") && cards[0].textContent.includes("Commands always ask you")
      && cards[0].textContent.includes("Not shown here: the variables the command sets and their values.") && cards[0].textContent.includes("It prints the request and asks y/N before it allows it.") && cards[0].textContent.includes("Written by the agent. Agentflow did not check this text.")
      && cards[1].textContent.includes("Not shown here: the change the write would make.") && cards[1].querySelector(".ai-mark").textContent === "<U+202E>" && cards[1].textContent.includes("This path is a link. It leads to another place:") && cards[1].textContent.includes("../outside/secret.md")
      && cards[2].textContent.includes("the agent's names for its choices") && !cards[2].textContent.includes("Always") && asked.textContent.includes("This page cannot show 1 more request.") && inert(),"a request card is wrong: " + cards[0].textContent.slice(0,300));
    // What a reject does is not said to ask first.
    check(!cards[0].textContent.split("To reject it:")[1].includes("asks"),"the reject command is said to ask first");

    // A path the page cannot show as it is, and Windows: no line that goes to the worktree is offered.
    await post("emit",delta(8,"ai.delegate.changed",[entry(state([record(1,"waiting",{asks:1,worktree:"~/wt/gnp<U+202E>txt",session:session(1,"waiting",{asks:asks().slice(0,1)})})]))]));
    await until(() => !commands(asked).some(line => line.startsWith("cd ")),"a line goes to a path the page cannot show as it is");
    check(asked.textContent.includes("it offers none") && asked.querySelector(".ai-delegate-step .ai-mark").textContent === "<U+202E>" && commands(asked).length === 2,"a path that cannot be a command is not explained");
    await post("emit",delta(9,"ai.delegate.changed",[entry(state([record(1,"waiting",{asks:1,worktree:"~/wt/x'; touch p; echo '",session:session(1,"waiting",{asks:asks().slice(0,1)})})]))]));
    await until(() => commands(asked)[0] === "cd ~/'wt/x'\"'\"'; touch p; echo '\"'\"","a hostile path is not quoted: " + commands(asked)[0]);
    aiPage.delegations.windows = true;
    check(!commands(asked).some(line => line.startsWith("cd ")) && asked.textContent.includes("This browser runs on Windows") && commands(asked).length === 2,"Windows is offered a line that goes to the worktree");
    aiPage.delegations.windows = false;
    // A count without the requests: the command that lists them.
    await post("emit",delta(10,"ai.delegate.changed",[entry(state([record(1,"waiting",{asks:2,session:session(1,"waiting")})]))]));
    await until(() => asked.textContent.includes("This page cannot show the requests."),"requests the page cannot show are not explained");
    check(JSON.stringify(commands(asked)) === JSON.stringify(["cd ~/wt/delegate/" + aid(1),"agentflow ai status"]),"requests the page cannot show have the wrong commands: " + JSON.stringify(commands(asked)));
    check((await sent()).length === 0,"the view sent a request by itself");

    // A live update keeps the cards of the requests that still wait: it takes no focus, and a new request goes below the others.
    const fourth = {...asks()[0],id:askID(4),title:"Run more",fingerprint:hex("d",64)};
    await post("emit",delta(11,"ai.delegate.changed",[entry(state([record(1,"waiting",{asks:3,session:session(1,"waiting",{asks:asks()})})]))]));
    await until(() => asked.querySelectorAll(".ai-delegate-ask").length === 3,"the requests did not come back");
    const kept = [...asked.querySelectorAll(".ai-delegate-ask")], copy = kept[1].querySelector(".ai-command button");
    copy.focus();
    await post("emit",delta(12,"ai.delegate.changed",[entry(state([record(1,"waiting",{asks:4,session:session(1,"waiting",{asks:[...asks(),fourth]})})]))]));
    await until(() => asked.querySelectorAll(".ai-delegate-ask").length === 4,"a new request did not show");
    const after = [...asked.querySelectorAll(".ai-delegate-ask")];
    check(document.activeElement === copy && after[0] === kept[0] && after[1] === kept[1] && after[2] === kept[2] && after[3].textContent.includes(askID(4)) && byID("ai-delegate-asks-title").textContent === "4 requests wait for an answer"
      && !copy.hasAttribute("aria-disabled"),"a new request took focus, rebuilt a card or did not go below the others");
    // A request above that goes away moves the cards below it. Their Copy buttons wait a moment, so a click aimed at one request cannot copy the allow command of another.
    await post("emit",delta(13,"ai.delegate.changed",[entry(state([record(1,"waiting",{asks:3,session:session(1,"waiting",{asks:[...asks().slice(1),fourth]})})]))]));
    await until(() => asked.querySelectorAll(".ai-delegate-ask").length === 3,"an answered request stayed");
    check(document.activeElement === copy && asked.querySelector(".ai-delegate-ask") === kept[1],"a request that went away took focus from another card");
    await until(() => copy.getAttribute("aria-disabled") === "true","a card that moved copies at once");
    copy.click();
    await until(() => said().includes("The requests moved, so nothing was copied."),"a Copy button that just moved does not say why it waits: " + said());
    check(copy.textContent === "Copy","a Copy button that just moved copied a command");
    await until(() => !copy.hasAttribute("aria-disabled"),"a card that stood still does not copy again");
    copy.click();
    await until(() => said().includes("copied.") || said().includes("did not allow copying"),"a Copy button that stood still does not copy: " + said());
    // Focus in a card that goes away lands on the delegation's heading.
    await post("emit",delta(14,"ai.delegate.changed",[entry(state([record(1,"waiting",{asks:1,session:session(1,"waiting",{asks:[fourth]})})]))]));
    await until(() => asked.querySelectorAll(".ai-delegate-ask").length === 1,"the answered requests stayed");
    check(document.activeElement === byID("ai-delegate-item-title"),"a card that went away took focus with it");

    // Cancel asks once more; focus lands on the choice that changes nothing.
    button("Cancel session").click();
    check(document.activeElement.textContent === "Keep it running" && body.querySelector(".ai-cancel-confirm").textContent.includes("so do the worktree and its branch") && !button("Cancel session"),"Cancel did not ask once more");
    button("Keep it running").click();
    check(document.activeElement === button("Cancel session") && (await sent()).length === 0,"Keep it running did not return to Cancel");
    await refuse("cancel",503);
    button("Cancel session").click();
    button("Cancel the session").click();
    await until(() => body.querySelector(".ai-cancel-status").textContent.startsWith("The cancel was not sent."),"a refused cancel is not explained");
    check(button("Cancel session") && document.activeElement === byID("ai-delegate-item-title"),"a refused cancel cannot be tried again");
    await refuse("cancel",0);
    button("Cancel session").click();
    button("Cancel the session").click();
    await until(() => body.querySelector(".ai-cancel-status").textContent === "Cancel sent. The session stops within a few seconds.","the cancel was not sent");
    const cancels = await sent();
    check(cancels.length === 2 && cancels.every(item => item.route === "cancel" && item.body === JSON.stringify({session:ais(1)})) && !button("Cancel session"),"the cancel request is wrong: " + JSON.stringify(cancels));
    // P9.4 in this view: the session did not stop, so after 10 s the page offers to send the cancel again. The offer is said
    // by its status line, the second question says why it is asked, and "Keep it running" keeps the offer.
    byID("live-announcer").textContent = "";
    await until(() => button("Send the cancel again"),"the delegated view never offered to send the cancel again",14000);
    const lateLine = body.querySelector(".ai-cancel-status");
    check(lateLine.textContent === "Nothing has stopped yet. You can send the cancel again." && lateLine.getAttribute("role") === "status" && lateLine.getAttribute("aria-live") === "polite","the late cancel is not said by its status line: " + lateLine.textContent);
    await new Promise(resolve => setTimeout(resolve,200));
    check(!said().includes("Nothing has stopped yet"),"the late cancel is said twice: " + said());
    button("Send the cancel again").click();
    check(document.activeElement.textContent === "Keep it running" && body.querySelector(".ai-cancel-confirm p").textContent.startsWith("The first cancel has not stopped it. "),"the second cancel does not say why it asks: " + body.querySelector(".ai-cancel-confirm p").textContent);
    button("Keep it running").click();
    check(button("Send the cancel again") && lateLine.textContent.startsWith("Nothing has stopped yet") && (await sent()).length === 2,"Keep it running forgot that a cancel was sent");

    // Ended: the code, the changed files, and the commands to look and to discard.
    const over = record(1,"ended",{session:session(1,"ended",{code:"cancelled",ended_at:at(0),changed_files:["src/a.js","docs/" + hostile],truncated:true})});
    const failed = record(2,"failed",{code:"git_include",target:"mobile-app"}), gone = record(3,"discarded",{target:"old"}), future = record(4,"sleeping",{code:"zzz",target:"new"});
    await post("emit",delta(15,"ai.session.ended",[entry(state([over,failed,gone,future]))]));
    await until(() => tag() === "Cancelled" && rows().length === 4,"the ended state did not show");
    check(body.querySelector(".ai-delegate-asks").hidden && !button("Cancel session") && body.querySelector(".ai-changed-list").children.length === 2 && body.textContent.includes("2 files in the worktree differed")
      && body.textContent.includes("Agentflow removes nothing by itself.") && body.textContent.includes("then asks y/N. When it cannot read a worktree safely, it removes nothing and says what to do by hand. Only you can run it. This page removes nothing.")
      && body.querySelector("#ai-delegate-keep-title").textContent === "The worktree is kept"
      && JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai status " + ais(1) + " --follow","cd ~/wt/delegate/" + aid(1),"agentflow ai discard " + aid(1)]) && inert(),"the ended delegation is wrong: " + JSON.stringify(commands(body)));
    check(document.activeElement === byID("ai-delegate-item-title") || document.activeElement === document.body || box.contains(document.activeElement),"focus left the view when the session ended");

    // The reader's delegation stays selected across updates; the others say what they are.
    row(2).click();
    check(document.activeElement === byID("ai-delegate-item-title") && row(2).getAttribute("aria-current") === "true" && tag() === "Failed" && detail().includes("The git configuration of the other repository includes another file") && detail().includes("what was created is kept")
      && JSON.stringify(commands(body)) === JSON.stringify(["cd ~/wt/delegate/" + aid(2),"agentflow ai discard " + aid(2)]) && body.querySelector(".ai-stream").closest("[hidden]") !== null,"the failed delegation is wrong: " + detail());
    // A failed delegation may have created nothing: the page does not say that a worktree exists.
    check(body.querySelector("#ai-delegate-keep-title").textContent === "What was created is kept" && body.textContent.includes("The failure may have come before either was created.") && body.textContent.includes("To look at the files, if the folder was created:")
      && !body.textContent.includes("The worktree and its branch stay in the other repository"),"a failed delegation says that its worktree exists");
    await post("emit",delta(16,"ai.delegate.changed",[entry(state([record(5,"creating",{target:"newest"}),over,failed,gone,future]))]));
    await until(() => rows().length === 5,"the new delegation did not show");
    check(aiPage.delegations.selected === aid(2) && tag() === "Failed","a live update changed the delegation the reader chose");
    row(3).click();
    check(tag() === "Discarded" && commands(body).length === 0 && detail().includes("removed with agentflow ai discard"),"a discarded delegation offers a command: " + JSON.stringify(commands(body)));
    row(4).click();
    check(tag() === "Unknown state" && detail().includes("Reason code zzz.") && !button("Cancel session"),"an unknown state is not explained");

    // Offline: the last values stay, and a delegation that still runs says the page may be behind.
    row(5).click();
    await post("status?code=503");
    await post("drop");
    await until(() => label() === "Offline" && body.querySelector(".ai-ask-offline").closest("[hidden]") === null,"a running delegation does not say that live updates are offline");
    check(rows().length === 5 && body.querySelector(".ai-ask-offline").textContent.includes("may have moved on"),"the offline view dropped its values");
    row(1).click();
    check(body.querySelector(".ai-ask-offline").hidden,"an ended delegation says that it may have moved on");
    await post("status?code=0");
    await post("emit",snapshot(20,[entry(state([over,failed]))]));
    await until(() => label() === "Live" && rows().length === 2,"the stream did not come back");

    // A delegation that is no longer kept: the view moves on, and focus stays in the view.
    row(2).click();
    await post("emit",delta(21,"ai.delegate.changed",[entry(state([over]))]));
    await until(() => rows().length === 1,"the dropped delegation stayed");
    check(aiPage.delegations.selected === aid(1) && document.activeElement === byID("ai-delegate-title"),"a delegation that went away took focus with it");

    // Another page: a request that waits is still announced, with where to answer it.
    location.hash = "#overview";
    await until(() => byID("v-overview").classList.contains("on") && !byID("v-ai").classList.contains("on"),"the overview did not reopen");
    await post("emit",delta(22,"ai.delegate.changed",[entry(state([record(6,"waiting",{asks:1,target:"docs-site",session:session(6,"waiting",{asks:asks().slice(0,1)})}),over]))]));
    await until(() => said().includes("The session delegated to docs-site waits for an answer. It can be answered only in that repository. The AI sessions page shows the command."),"a waiting request was not announced on another page: " + said());

    // The page sent only the cancels, and nothing made untrusted text an element.
    const all = await sent();
    check(all.length === 2 && all.every(item => item.route === "cancel"),"the view sent another request: " + JSON.stringify(all));
    check(inert(),"untrusted text became part of the page");
    check(!byID("page-ai").querySelector("img, script, iframe, a[href^=\"javascript:\"]"), "untrusted AI text became markup");
    check(refused.length === 0, "the console policy refused: " + refused.join("; "));
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
