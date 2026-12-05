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
  const refuse = (route, code) => fetch("/fixture/ai/status?route=" + route + "&code=" + code,{method:"POST"});
  const repo = "3f2a9c1b7d4e5f60";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const frame = (event, seq, data) => "event: " + event + "\n" + (seq ? "id: v1:" + repo + "=" + seq + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  const entry = state => ({projection:"ai",repo,state});
  const overview = {projection:"overview",repo,worktree:"first",state:{branch:"main",head:"1111111",oid:"1111111aaaaaaa1111111aaaaaaa1111111aaaa",detached:false,changed:0,staged:0,unstaged:0,untracked:0,operation:"",config:{valid:true,problems:[]}}};
  const snapshot = (seq, states) => frame("snapshot",seq,{cursor:"v1:" + repo + "=" + seq,states:[overview,...states]});
  const delta = (seq, type, states) => frame("delta",seq,{event:{id:"e" + seq,type,repo,seq},states});

  // AIState.Compares from the ADR ("Phase 9 AI projection and console
  // routes"), as lane 9.1's projection sends them.
  const hex = (n, length) => String(n).repeat(length).slice(0,length);
  const aic = n => "aic_" + hex(n,16), ais = n => "ais_" + hex(n,32);
  const hostile = "<img src=x onerror=\"document.title='owned'\"><script>document.title='owned'</script> [click](javascript:alert(1)) https://evil.example/x";
  const diff = "diff --git a/a.go b/a.go\nindex 1..2 100644\n--- a/a.go\n+++ b/a.go\n@@ -1,4 +1,4 @@\n package a\n-old\n--- not a header\n+new " + hostile + "\n+++ not a header\n\\ No newline at end of file\ndiff --git a/b<U+202E>.go b/b<U+202E>.go\nnew file mode 100644\n--- /dev/null\n+++ b/b.go\n@@ -0,0 +1 @@\n+hidden ‮ text\n";
  const run = (harness, n, extra = {}) => ({harness,harness_name:{one:"Claude Agent",two:"Codex CLI"}[harness] || harness,session:ais(n),worktree:"~/wt/compare/x/" + harness,branch:"compare/x/" + harness,state:"ended",code:"end_turn",files:[],diffstat:"",diff:"",cut:false,...extra});
  const record = (n, state, runs, extra = {}) => ({id:aic(n),base:"1ddddfe",branch:"issue-1",state,started_by:"person",created_at:at(-60000 * n),tests:"not_run: needs_person",runs,...extra});
  const state = (compares, extra = {}) => ({sessions:[],running:0,max_running:2,drafts:[],features:[],delegations:[],compares,...extra});
  const finished = () => [run("one",1,{files:["a.go","b<U+202E>.go",hostile],diffstat:" a.go | 4 ++--\n 2 files changed",diff}),run("two",2,{harness_name:hostile,files:["a.go"],diffstat:" a.go | 2 +-",diff:"diff --git a/a.go b/a.go\n--- a/a.go\n+++ b/a.go\n@@ -1 +1 @@\n-old\n+other\n"})];

  // A picture for the checklist, taken only when AGENTFLOW_TEST_SCREENSHOTS names a folder: dark, 1440 wide, one region.
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name,width:"1440",scheme:"dark",clip}),{method:"POST"});
  const page = byID("page-ai"), box = byID("ai-compare"), body = byID("ai-compare-item-body");
  const rows = () => [...byID("ai-compare-list").querySelectorAll(".ai-row")];
  const row = n => byID("ai-compare-list").querySelector('.ai-row[data-compare="' + aic(n) + '"]');
  const said = () => byID("live-announcer").textContent;
  const label = () => byID("stream-label").textContent;
  const tag = () => byID("ai-compare-item-state").textContent;
  const detail = () => byID("ai-compare-item-detail").textContent;
  const visible = node => node.closest("[hidden]") === null;
  const commands = within => [...(within || box).querySelectorAll(".ai-command code")].filter(visible).map(node => node.textContent);
  const button = name => [...body.querySelectorAll("button")].find(node => node.textContent === name && visible(node));
  const cards = () => [...body.querySelectorAll(".ai-compare-run")];
  const tests = () => body.querySelector(".ai-compare-tests").textContent;
  const cells = () => [...body.querySelectorAll(".ai-compare-table tbody tr")].map(line => [...line.children].map(cell => cell.textContent));
  // Untrusted text may never become an element of the page.
  const inert = () => document.title !== "owned" && !box.querySelector("img, script, iframe, a[href^='javascript'], a[href^='http']");

  let result = "passed";
  try {
    // A unified diff is read line by line: a line of a change that looks like a header stays a change.
    const C = AgentflowAICompare;
    const read = C.diffRows(diff).map(line => line.op).join(" ");
    check(read === "meta meta meta meta hunk same remove remove add add meta meta meta meta meta hunk add" && C.diffRows("").length === 0 && C.diffRows("").left === 0 && C.diffRows("+a\n-b\n").map(line => line.op).join(" ") === "meta meta"
      && C.diffRows("@@ x\n" + "+a\n".repeat(10),4).length === 4 && C.diffRows("@@ x\n" + "+a\n".repeat(10),4).left === 7 && C.diffRows(diff)[7].text === "--- not a header","a diff is not read line by line: " + read);

    // The React session and AI page were opened above.

    check(box.hidden && byID("ai-compare-jump").hidden,"the view shows before the first state");

    // The reader is defensive: a missing or damaged value never throws.
    const R = aiPage.compares.read;
    // The run fields of lane 9.1: asks counts the waiting requests, diff_code carries git's refusal beside the session's
    // own end code, and files_listed says whether an empty list means no change. A daemon without them is read as before.
    const bare = extra => R.run({harness:"one",state:"ended",code:"end_turn",files:[],...extra});
    check(bare({diff_code:"git_include",files_listed:false}).view.label === "No diff kept" && bare({diff_code:"git_include",files_listed:false}).unlisted === "git" && bare({diff_code:"git_include",files_listed:false}).view.detail.includes("includes another file")
      && bare({code:"auth_required",files_listed:false}).unlisted === "unread" && bare({files_listed:true}).unlisted === "" && bare({}).unlisted === "" && bare({code:"git_include"}).unlisted === "git" && bare({state:"failed",code:"not_ready",files_listed:false}).unlisted === "start"
      && bare({files:["a"],files_listed:false}).unlisted === "" && bare({diff_code:"<b>"}).diffCode === "" && bare({branch:"compare/x/one"}).branch === "compare/x/one","files_listed or diff_code is not read: " + JSON.stringify(bare({code:"auth_required",files_listed:false}).unlisted));
    check(bare({state:"running",code:"",asks:2}).view.label === "Waiting for you" && bare({state:"running",code:"",asks:2}).waits === 2 && bare({state:"waiting",code:""}).waits === 1 && bare({state:"running",code:"",asks:-1}).waits === 0 && bare({asks:3}).waits === 0
      && R.compare({id:aic(1),state:"running",runs:[{harness:"one",state:"running",asks:2},{harness:"two",state:"running"}]}).waiting === 1,"asks is not read as the run's waiting requests");
    const raw = extra => ({harness:"one",state:"ended",code:"end_turn",files:[],...extra});
    const tone = (state, runs) => R.compare({id:aic(1),state,runs}).view;
    check(tone("ended",[raw({})]).tone === "ok" && tone("ended",[raw({diff_code:"git_include"})]).tone === "warn" && tone("ended",[raw({code:"auth_required"})]).tone === "warn" && tone("done",[raw({test_code:"passed"})]).tone === "ok"
      && tone("done",[raw({test_code:"passed"}),raw({harness:"two",test_code:"timeout"})]).label === "Tests failed" && tone("done",[raw({test_code:"passed"}),raw({harness:"two"})]).tone === "warn"
      && tone("done",[raw({test_code:"passed",diff_code:"git_include"})]).tone === "warn","a compare with a failed test or a run without a diff reads as a success");
    // A harness's name cannot carry an emoji that could pass for a mark of the console beside a result.
    check(R.run({harness:"one",harness_name:"Claude \u2705 Passed"}).name === "Claude Passed","a harness's name keeps an emoji: " + R.run({harness:"one",harness_name:"Claude \u2705 Passed"}).name);
    check(R.state(null) === null && R.state("x") === null && R.state({}).items.length === 0 && R.state({}).offers === false && R.state({compares:[]}).offers === true,"an empty state is not read safely");
    const odd = R.state({compares:[{id:aic(1),base:7,state:"future",code:"<b>",started_by:"root",created_at:"never",tests:"maybe",runs:[{harness:"one",state:"odd",code:"<b>",session:"ais_1; rm",files:"x",diff:7,diffstat:null,cut:"yes",test_code:"new",test_output:9},{harness:"one"},{harness:""},null,7]},{id:aic(1)},{id:"aic_../x"},null]});
    const first = odd.items[0];
    check(odd.items.length === 1 && first.state === "unknown" && first.code === "" && first.startedBy === "" && first.created === 0 && first.tests === "" && first.runs.length === 1 && first.runs[0].state === "unknown" && first.runs[0].session === ""
      && first.runs[0].files.length === 0 && first.runs[0].rows.length === 0 && first.runs[0].cut === false && first.runs[0].test === "unknown" && first.runs[0].output === "" && first.view.label === "Unknown state","a damaged state is not read safely: " + JSON.stringify(odd).slice(0,500));
    const view = (name, extra) => R.compare(record(1,name,[],extra)).view;
    check(view("creating").live && view("running").label === "Running" && view("ended").label === "Runs ended" && !view("ended").live && view("testing").label === "Testing" && view("testing").live && view("done").label === "Done"
      && view("failed",{code:"git_partial_clone"}).detail.includes("partial clone") && view("failed",{code:"limit_running"}).detail.includes("Reason code limit_running.") && view("cancelled").tone === "neutral","the compare states are not told apart");
    const one = extra => R.run(run("one",1,extra)).view;
    check(one({}).label === "Finished" && one({state:"running",code:""}).live && one({state:"waiting",code:""}).label === "Waiting for you" && one({code:"git_include"}).label === "No diff kept" && one({code:"git_include"}).detail.includes("includes another file")
      && one({code:"new_code"}).label === "Ended" && one({code:"auth_required"}).label === "Failed" && one({state:"failed",code:"worktree_exists"}).detail.includes("already exists") && one({state:"cancelled"}).label === "Cancelled" && one({code:"cancelled"}).label === "Cancelled","the run states are not told apart");
    // What the page leaves out of a long diff is counted, and a long test output keeps its end.
    const big = R.run(run("one",1,{diff:"@@ x\n" + "+0123456789\n".repeat(7000),test_output:"start" + "x".repeat(80000) + "end"}));
    check(big.clipped && big.rows.length < 7000 && !big.cut && big.outputClipped && big.output.endsWith("end") && !big.output.startsWith("start") && R.run(run("one",1,{files:Array(250).fill("f")})).moreFiles === 50,"a long diff or output is cut without a count");

    // A daemon that sends no compares says so; the view never guesses.
    await post("emit",snapshot(1,[entry({sessions:[],running:0,max_running:2})]));
    await until(() => !box.hidden,"the view did not show with the first state");
    check(!byID("ai-compare-none").hidden && byID("ai-compare-none").textContent.includes("does not show compares") && byID("ai-compare-results").hidden && byID("ai-compare-empty").hidden,"a state without compares is not explained");

    // Empty: the command to copy, and nothing that starts a compare.
    await post("emit",snapshot(2,[entry(state([]))]));
    await until(() => !byID("ai-compare-empty").hidden,"the empty view did not show");
    check(byID("ai-compare-none").hidden && byID("ai-compare-results").hidden && byID("ai-compare-empty").textContent === "No compare has run in this repository yet."
      && JSON.stringify(commands()) === JSON.stringify(['agentflow ai compare --harness HARNESS --harness HARNESS "PROMPT"']) && box.querySelector(".ai-compare-start").textContent.includes("asks you before it does")
      && box.querySelector(".ai-compare-start").textContent.includes("changes you have not committed are not carried over") && box.querySelector(".ai-compare-start").textContent.includes("This page starts no compare."),"the empty view is wrong: " + JSON.stringify(commands()));
    check(!box.querySelector("form, input, textarea, select") && !said(),"the view has a form, or announces before anything happened");
    byID("ai-compare-jump").click();
    check(document.activeElement === byID("ai-compare-title") && byID("ai-compare-jump").textContent === "Compares","the jump did not move focus to the view");

    // Creating, then running: each run shows as it goes, and tests are not offered yet.
    await post("emit",snapshot(3,[entry(state([record(1,"creating",[run("one",1,{state:"starting",code:""}),run("two",2,{state:"starting",code:""})])]))]));
    await until(() => rows().length === 1 && cards().length === 2,"the compare did not show");
    check(tag() === "Creating" && byID("ai-compare-item-name").textContent === "Compare of 2 harnesses" && button("Cancel compare") && tests().includes("Tests run only after every run has ended, and only when you start them in a terminal.")
      && byID("ai-compare-summary").textContent === "1 compare · 1 running." && cards()[0].textContent.includes("Listed when the run ends.") && cards()[0].textContent.includes("Read when the run ends."),"the creating state is wrong: " + tag() + " | " + tests());
    await post("emit",delta(4,"ai.compare.changed",[entry(state([record(1,"running",[run("one",1,{state:"waiting",code:""}),run("two",2,{state:"running",code:""})])]))]));
    await until(() => tag() === "Running","the running state did not show");
    await until(() => said().includes("A compare run waits for your answer. Answer it in a terminal.") && said().includes("Compare of 2 harnesses: running."),"a waiting run was not announced: " + said());
    check(cards()[0].querySelector(".ai-state").textContent === "Waiting for you" && cards()[0].textContent.includes("This page cannot show or answer this run's request.") && JSON.stringify(commands(cards()[0])) === JSON.stringify(["agentflow ai status"])
      && cards()[1].querySelector(".ai-state").textContent === "Running" && JSON.stringify(commands(cards()[1])) === JSON.stringify(["agentflow ai status " + ais(2) + " --follow"]) && row(1).textContent.includes("1 run waits for your answer")
      && JSON.stringify(cells()) === JSON.stringify([["Claude Agent","Waiting for you","Yes, so far","Not yet","Not yet","Not run"],["Codex CLI","Running","Yes, so far","Not yet","Not yet","Not run"]]) && !body.querySelector("[data-decision]"),"the running compare is wrong: " + JSON.stringify(cells()));
    // A run that waits is said at the top of the compare, in the summary and on the way down, not only on its card.
    const waits = body.querySelector(".ai-compare-waits");
    check(visible(waits) && waits.textContent === "1 run waits for your answer. Its card below has the command that lists the request." && byID("ai-compare-summary").textContent === "1 compare · 1 running · 1 run waits for your answer."
      && byID("ai-compare-jump").textContent === "Compares (1, 1 run waits)" && body.querySelector(".ai-compare-glance").tabIndex === 0,"a run that waits is not said at the top: " + byID("ai-compare-summary").textContent + " | " + byID("ai-compare-jump").textContent);
    check((await sent()).length === 0,"the view sent a request by itself");

    // Cancel asks once more, and names the compare.
    button("Cancel compare").click();
    check(document.activeElement.textContent === "Keep it running" && body.querySelector(".ai-cancel-confirm").textContent.includes("so do the worktrees and their branches"),"Cancel did not ask once more");
    button("Keep it running").click();
    check(document.activeElement === button("Cancel compare") && (await sent()).length === 0,"Keep it running did not return to Cancel");
    await refuse("cancel",503);
    button("Cancel compare").click();
    button("Cancel the compare").click();
    await until(() => body.querySelector(".ai-cancel-status").textContent.startsWith("The cancel was not sent."),"a refused cancel is not explained");
    await refuse("cancel",0);
    button("Cancel compare").click();
    button("Cancel the compare").click();
    await until(() => body.querySelector(".ai-cancel-status").textContent === "Cancel sent. The runs stop within a few seconds.","the cancel was not sent");
    const cancels = await sent();
    check(cancels.length === 2 && cancels.every(item => item.route === "cancel" && item.body === JSON.stringify({session:aic(1)})) && !button("Cancel compare") && document.activeElement === byID("ai-compare-item-title"),"the cancel request is wrong: " + JSON.stringify(cancels));

    // Ended: the diffs side by side, as text; tests have not run, and the command that runs them says what it does.
    await post("emit",delta(5,"ai.compare.changed",[entry(state([record(1,"ended",finished(),{ended_at:at(0)})]))]));
    await until(() => tag() === "Runs ended","the ended state did not show");
    const [left, right] = cards();
    // Two compares of the same harnesses are told apart by their IDs, in the row and beside the title; a run shows its branch.
    check(byID("ai-compare-item-state").dataset.tone === "ok" && byID("ai-compare-item-title").textContent === "Compare of 2 harnesses " + aic(1) && row(1).querySelector(".ai-compare-row-id").textContent === aic(1)
      && left.querySelector(".ai-compare-run-facts").textContent.includes("compare/x/one"),"the compare's ID or a run's branch is not shown: " + byID("ai-compare-item-title").textContent);
    check(detail().includes("Nothing was merged, and tests have not run.") && !button("Cancel compare") && tests().includes("Tests have not run. Only you can run them, in a terminal in this repository:") && tests().includes("asks y/N")
      && tests().includes("runs code a model wrote, with your rights and without a sandbox. This page runs nothing.") && JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai compare test " + aic(1),"agentflow ai discard " + aic(1)]),"the ended compare is wrong: " + JSON.stringify(commands(body)) + " | " + tests());
    check(JSON.stringify(cells()) === JSON.stringify([["Claude Agent","Finished","Yes","3","+3 −2","Not run"],[hostile.slice(0,63) + "…","Finished","Yes","1","+1 −1","Not run"]]),"the runs at a glance are wrong: " + JSON.stringify(cells()));
    const lines = [...left.querySelectorAll(".ai-compare-diff .ai-diff-row")];
    check(lines.length === 17 && lines.map(line => line.dataset.op).join(" ") === read && lines[6].textContent === "-old" && lines[8].textContent.startsWith("+new <img src=x") && lines[11].querySelector(".ai-mark").textContent === "<U+202E>"
      && lines[16].textContent === "+hidden � text" && left.querySelector(".ai-compare-diff").tabIndex === 0 && left.querySelector(".ai-compare-diff").getAttribute("aria-label") === "Diff of Claude Agent"
      && left.querySelector(".ai-compare-files").children.length === 3 && left.querySelector(".ai-compare-files .ai-mark") && left.querySelector(".ai-compare-stat").textContent.includes("2 files changed") && right.querySelector(".ai-compare-run-name").textContent.startsWith("<img src=x")
      && left.textContent.includes("Not run.") && !left.querySelector(".ai-compare-cut") && inert(),"the diffs are wrong: " + lines.map(line => line.dataset.op).join(" "));
    // The two runs sit side by side at this width, each part at the same height.
    const top = node => Math.round(node.getBoundingClientRect().top);
    check(innerWidth < 1100 || (top(left) === top(right) && left.getBoundingClientRect().left < right.getBoundingClientRect().left && top(left.querySelector(".ai-compare-run-test")) === top(right.querySelector(".ai-compare-run-test"))),"the runs are not side by side");
    await picture("ai-compare","#ai-compare-item");
    check(body.textContent.includes("Agentflow removes nothing by itself and merges nothing.") && body.textContent.includes("then asks y/N. When it cannot read a worktree safely, it removes nothing and says what to do by hand. Only you can run it. This page removes nothing.")
      && body.querySelector("#ai-compare-keep-title").textContent === "The worktrees are kept" && !visible(body.querySelector(".ai-compare-waits")),"the discard command does not say what it does");

    // What is cut is said: by Agentflow, and by this page. A run without a diff says why.
    const kept = left.querySelector(".ai-compare-diff");
    kept.scrollTop = 5;
    await post("emit",delta(6,"ai.compare.changed",[entry(state([record(1,"ended",[finished()[0],run("two",2,{code:"git_include"}),run("three",3,{diff:"@@ x\n" + "+a\n".repeat(7000),cut:true,files:Array(250).fill("f")}),run("four",4,{files:[]})],{ended_at:at(0),tests:"not_run: no_test_command"})]))]));
    await until(() => cards().length === 4,"the four runs did not show");
    check(left.querySelector(".ai-compare-diff") === kept && byID("ai-compare-item-name").textContent === "Compare of 4 harnesses","an update rebuilt a diff that did not change");
    const [, second, third, fourth] = cards();
    // P9.5: at 1440 pixels four runs stand in one row; at 768 they wrap, and nothing makes the page scroll sideways.
    const tops = () => new Set(cards().map(card => Math.round(card.getBoundingClientRect().top))).size;
    await fetch("/fixture/emulate?width=1440&scheme=light&forced=0",{method:"POST"});
    await until(() => innerWidth === 1440,"the window is not 1440 pixels wide");
    check(tops() === 1 && byID("ai-compare").querySelector(".ai-compare-runs").dataset.count === "4" && document.documentElement.scrollWidth <= 1440,"four runs wrap at 1440 pixels: " + tops() + " rows");
    await fetch("/fixture/emulate?width=768&scheme=light&forced=0",{method:"POST"});
    await until(() => innerWidth === 768,"the window is not 768 pixels wide");
    check(tops() > 1 && document.documentElement.scrollWidth <= 768,"four runs do not wrap at 768 pixels");
    await fetch("/fixture/emulate?width=0&scheme=light&forced=0",{method:"POST"});
    // A compare with a run that kept no diff does not read as a green success.
    check(byID("ai-compare-item-state").dataset.tone === "warn" && detail().includes("1 run kept no diff or did not end well: its card says why."),"a compare with a run that kept no diff reads as a success: " + detail());
    check(second.querySelector(".ai-state").textContent === "No diff kept" && second.textContent.includes("The git configuration of this repository includes another file") && second.textContent.includes("Agentflow kept no diff for this run.")
      && third.querySelectorAll(".ai-compare-cut").length === 2 && third.textContent.includes("This diff is cut to fit: it is longer than Agentflow shows.") && third.textContent.includes("This page shows the first 6,000 lines of what it received.")
      && third.textContent.includes("and 50 more files that this page does not list.") && fourth.textContent.includes("Agentflow found no file that differs from the base commit.") && fourth.textContent.includes("Nothing to show: Agentflow found no changed file.") && second.textContent.includes("Not listed: Agentflow ran no git command") && cells()[1][3] === "Not listed"
      && cells()[2][4] === "+5,999 −0, in the part shown" && cells()[1][4] === "No diff" && /[\d.]+ KiB of [\d.]+ KiB shown/.test(third.textContent) && !/ of [\d.]+ (?:KiB|bytes) shown/.test(left.textContent),"what is cut or left out is not said: " + JSON.stringify(cells()));
    const link = body.querySelector(".ai-compare-tests a");
    check(tests().includes("no test command is set") && tests().includes("never from the repository") && tests().includes("ai.compare.test_command") && link.getAttribute("href") === "../#settings?group=ai" && commands(body.querySelector(".ai-compare-tests"))[0] === "agentflow ai compare test " + aic(1),"a missing test command is not explained: " + tests());

    // Testing, then done: each result sits beside its diff.
    await post("emit",delta(7,"ai.compare.changed",[entry(state([record(1,"testing",[{...finished()[0],test_code:"passed",test_output:"ok a\n"},finished()[1]],{ended_at:at(0),tests:"testing"})]))]));
    await until(() => tag() === "Testing" && cards().length === 2,"the testing state did not show");
    check(tests().includes("press Ctrl-C there") && !button("Cancel compare") && commands(body).length === 0 && cards()[0].querySelector(".ai-compare-test").textContent === "Passed" && cards()[1].textContent.includes("Not run yet in this worktree.")
      && JSON.stringify(cells().map(line => line[5])) === JSON.stringify(["Passed","Not yet"]),"the testing compare is wrong: " + JSON.stringify(commands(body)));
    await post("emit",delta(8,"ai.compare.changed",[entry(state([record(1,"done",[{...finished()[0],test_code:"passed",test_output:"ok a\n"},{...finished()[1],test_code:"failed",test_output:"FAIL " + hostile + "\n\u001b[31mred"}],{ended_at:at(0),tests:"done"}),
      record(2,"failed",[run("one",5,{state:"failed",code:"worktree_exists"})],{code:"worktree_exists"}),record(3,"cancelled",[run("one",6,{code:"cancelled"}),run("two",7,{test_code:"timeout"}),run("three",8,{test_code:"refused"})]),record(4,"sleeping",[],{code:"zzz"})]))]));
    // A compare whose tests failed does not read as a green success.
    await until(() => tag() === "Tests failed" && rows().length === 4,"the done state did not show");
    await until(() => said().includes("Compare of 2 harnesses: tests failed"),"the end of the tests was not announced: " + said());
    check(byID("ai-compare-item-state").dataset.tone === "bad" && detail().includes("The tests did not pass in 1 of 2 runs.") && row(1).querySelector(".ai-state").dataset.tone === "bad","failed tests read as a success: " + detail());
    check(tests().includes("The tests ran: 1 passed, 1 did not.") && cards()[1].querySelector(".ai-compare-test").textContent === "Failed" && cards()[1].querySelector(".ai-compare-output").textContent === "FAIL " + hostile + "\n�[31mred"
      && cards()[1].textContent.includes("Agentflow keeps only the end of a long output.") && cards()[1].querySelector(".ai-compare-output").tabIndex === 0 && JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai discard " + aic(1)]) && inert(),"the done compare is wrong: " + cards()[1].querySelector(".ai-compare-output").textContent);

    // Failed, cancelled and a state this console does not know; the reader's compare stays selected.
    row(2).click();
    check(document.activeElement === byID("ai-compare-item-title") && tag() === "Failed" && detail().includes("started nothing more") && detail().includes("already exists") && detail().includes("what was created is kept")
      && cards()[0].textContent.includes("This run did not start.") && tests().includes("Tests have not run.") && JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai discard " + aic(2)]),"the failed compare is wrong: " + detail());
    // A run that did not start, and a compare that failed: the page does not say that Agentflow looked for changes, or that every worktree exists.
    // A run that never started asked nothing: the glance table says so instead of "Yes".
    check(cells()[0][2] === "Did not start","a run that did not start reads as having asked first: " + JSON.stringify(cells()));
    check(cards()[0].textContent.includes("Not listed: this run did not start.") && cards()[0].textContent.includes("Nothing to show: this run did not start.") && !cards()[0].textContent.includes("found no") && cells()[0][3] === "Not listed"
      && body.querySelector("#ai-compare-keep-title").textContent === "What was created is kept" && body.textContent.includes("Each worktree and branch that was created before the failure stays"),"a run that did not start is said to have changed nothing: " + cards()[0].textContent);
    await post("emit",delta(9,"ai.compare.changed",[entry(state([record(5,"running",[run("one",9,{state:"running",code:""})]),record(1,"done",finished()),record(2,"failed",[run("one",5,{state:"failed",code:"worktree_exists"})],{code:"worktree_exists"}),record(3,"cancelled",[run("one",6,{code:"cancelled"}),run("two",7,{test_code:"timeout"}),run("three",8,{test_code:"refused"})]),record(4,"sleeping",[],{code:"zzz"})]))]));
    await until(() => rows().length === 5,"the new compare did not show");
    check(aiPage.compares.selected === aic(2) && tag() === "Failed","a live update changed the compare the reader chose");
    row(3).click();
    check(tag() === "Cancelled" && detail().includes("Its worktrees and branches are kept.") && cards()[1].textContent.includes("ran longer than your time limit") && cards()[2].textContent.includes("Agentflow refused to run the test command")
      && JSON.stringify(commands(body)) === JSON.stringify(["agentflow ai discard " + aic(3)]),"the cancelled compare is wrong");
    row(4).click();
    check(tag() === "Unknown state" && detail().includes("Reason code zzz.") && commands(body).length === 0 && !button("Cancel compare") && body.querySelector(".ai-compare-side").hidden,"an unknown state is not explained");

    // Offline: the last values stay, and a compare that still runs says the page may be behind.
    row(5).click();
    await post("status?code=503");
    await post("drop");
    await until(() => label() === "Offline" && visible(body.querySelector(".ai-ask-offline")),"a running compare does not say that live updates are offline");
    check(rows().length === 5 && body.querySelector(".ai-ask-offline").textContent.includes("may have moved on"),"the offline view dropped its values");
    row(1).click();
    check(body.querySelector(".ai-ask-offline").hidden,"a finished compare says that it may have moved on");
    await post("status?code=0");
    await post("emit",snapshot(20,[entry(state([record(1,"done",finished()),record(2,"cancelled",[])]))]));
    await until(() => label() === "Live" && rows().length === 2,"the stream did not come back");

    // A compare that is no longer kept: the view moves on, and focus stays in the view.
    row(2).click();
    await post("emit",delta(21,"ai.compare.changed",[entry(state([record(1,"done",finished())]))]));
    await until(() => rows().length === 1,"the dropped compare stayed");
    check(aiPage.compares.selected === aic(1) && document.activeElement === byID("ai-compare-title"),"a compare that went away took focus with it");

    // A harness that acted without asking Agentflow first: the run says so before its diff, with the command that
    // shows the session, at the top of the compare too, while it runs and after it ended. An odd count is no warning.
    check(bare({unasked:2}).unasked === 2 && bare({}).unasked === 0 && [0,-1,1.5,"2",true,null,NaN,Infinity,{},[3]].every(value => bare({unasked:value}).unasked === 0),"unasked is not read as a count");
    // A compare with such a run never reads green, in its tag or in the list; an odd count changes nothing.
    const actedView = tone("ended",[raw({unasked:1})]), doneView = tone("done",[raw({test_code:"passed",unasked:2}),raw({harness:"two",test_code:"passed",unasked:1})]);
    check(actedView.tone === "warn" && actedView.label === "Runs ended" && actedView.detail.endsWith(" one acted without asking Agentflow first.") && doneView.tone === "warn" && doneView.label === "Done" && doneView.detail.endsWith(" The harnesses of 2 runs acted without asking Agentflow first.")
      && tone("done",[raw({test_code:"failed",unasked:1})]).tone === "bad" && tone("done",[raw({test_code:"failed",unasked:1})]).detail.endsWith(" one acted without asking Agentflow first.")
      && tone("ended",[raw({unasked:"2"})]).tone === "ok" && tone("done",[raw({test_code:"passed",unasked:-1})]).tone === "ok" && !tone("running",[raw({state:"running",code:"",unasked:1})]).detail.includes("without asking")
      && R.compare({id:aic(1),state:"done",runs:[raw({unasked:1}),raw({harness:"two"})]}).acted === 1,"a compare with a run that acted without asking reads as a success: " + JSON.stringify([actedView,doneView]));
    const note = () => body.querySelector(".ai-compare-unasked");
    check(!visible(note()) && !body.querySelector(".ai-unasked, .ai-warn, .ai-row-unasked"),"a run that asked first carries the warning");
    await post("emit",delta(22,"ai.compare.changed",[entry(state([record(1,"done",[run("one",1,{unasked:2,test_code:"passed"}),run("two",2,{harness_name:hostile,unasked:"7"}),run("three",3,{unasked:1,session:"ais_1; rm"})]),
      record(6,"running",[run("one",4,{state:"running",code:"",unasked:1}),run("two",5,{state:"running",code:""})])]))]));
    await until(() => rows().length === 2 && cards().length === 3,"the runs that acted without asking did not show");
    const [acted, asked, unnamed] = cards();
    // P9.6: the glance table says which run acted without asking, the console says it once, and a run's two tags stay together.
    check(cells()[0][2] === "No: 2 tool calls without asking" && cells()[1][2] === "Yes" && cells()[2][2] === "No: 1 tool call without asking"
      && [...body.querySelectorAll(".ai-compare-table thead th")].map(cell => cell.textContent)[2] === "Asked first","the glance table does not say which run acted without asking: " + JSON.stringify(cells()));
    await until(() => said().includes("Compare run Claude Agent acted without asking Agentflow first"),"a run that acted without asking was not announced: " + said());
    check(said().split("acted without asking Agentflow first").length === 3,"the runs that acted without asking were not announced once each: " + said());
    // P9.3: a run's name is isolated on an inline element; its heading keeps the page's direction.
    check(acted.querySelector(".ai-compare-run-name > bdi").dir === "auto" && !acted.querySelector(".ai-compare-run-name").hasAttribute("dir") && getComputedStyle(acted.querySelector(".ai-compare-run-name")).direction === "ltr","a run's name is not isolated inline");
    const pair = [...acted.querySelectorAll(".ai-compare-run-head .ai-state")];
    check(pair.length === 2 && pair[0].parentNode === pair[1].parentNode && pair[0].parentNode.classList.contains("ai-compare-run-tags")
      && pair[1].getBoundingClientRect().left - pair[0].getBoundingClientRect().right < 24,"a run's two tags sit apart");
    const warned = "The harness made 2 tool calls with its own tools, and Agentflow's checks would not have allowed them without asking. Agentflow could not stop the actions themselves. This run's diff shows only files in this worktree; what the harness did may be elsewhere. See what it did with the command below before you rely on this run or run its tests.";
    check(acted.querySelector(".ai-unasked").textContent === "Ran without asking" && acted.dataset.tone === "warn" && acted.querySelector(".ai-compare-run-head .ai-warn").textContent === warned
      && JSON.stringify(commands(acted)) === JSON.stringify(["agentflow ai status " + ais(1)]) && acted.textContent.includes("To see what it did, in a terminal in this repository:")
      && acted.querySelector(".ai-warn").compareDocumentPosition(acted.querySelector(".ai-compare-run-diff")) & Node.DOCUMENT_POSITION_FOLLOWING,"a run that acted without asking is not marked: " + acted.textContent.slice(0,600));
    check(!asked.querySelector(".ai-unasked, .ai-warn") && asked.dataset.tone !== "warn" && commands(asked).length === 0,"an odd count shows a warning");
    check(unnamed.querySelector(".ai-warn").textContent.startsWith("The harness made 1 tool call with its own tools, and Agentflow's checks would not have allowed it without asking. Agentflow could not stop the action itself. ")
      && unnamed.querySelector(".ai-warn").textContent.endsWith("Find out what it did before you rely on this run or run its tests.") && commands(unnamed).length === 0,"a run without a session ID offers a command: " + unnamed.querySelector(".ai-warn").textContent);
    // The tests of a done compare have run: the line at the top does not say "before you run tests".
    check(visible(note()) && note().textContent === "The harnesses of 2 runs acted without asking Agentflow first. Each one's card below says more. See what they did before you rely on the diffs or the test results."
      && note().compareDocumentPosition(body.querySelector(".ai-compare-tests")) & Node.DOCUMENT_POSITION_FOLLOWING,"the compare does not say at its top that a harness acted without asking: " + note().textContent);
    check(tag() === "Done" && detail().endsWith(" The harnesses of 2 runs acted without asking Agentflow first.") && row(1).querySelector(".ai-row-unasked").textContent === "2 runs acted without asking"
      && row(6).querySelector(".ai-row-unasked").textContent === "1 run acted without asking","the compare or its row does not say that a run acted without asking: " + detail() + " | " + row(1).textContent);
    row(6).click();
    check(cards()[0].querySelector(".ai-unasked") && cards()[0].querySelector(".ai-warn").textContent.startsWith("The harness has made 1 tool call with its own tools") && cards()[0].dataset.tone === "warn" && cards()[0].querySelector(".ai-state").textContent === "Running"
      && JSON.stringify(commands(cards()[0])) === JSON.stringify(["agentflow ai status " + ais(4),"agentflow ai status " + ais(4) + " --follow"]) && !cards()[1].querySelector(".ai-unasked, .ai-warn")
      && note().textContent === "Claude Agent acted without asking Agentflow first. Its card below says more. See what it did before you rely on these runs.","a live run that acted without asking is not marked: " + note().textContent + " | " + cards()[0].textContent.slice(0,400));
    // The count grows while the run goes on, and the warning and the row follow it. A run Agentflow stopped for it says so,
    // and never that Agentflow could not stop it. The line at the top fits the state: tests not run, or running.
    await post("emit",delta(23,"ai.compare.changed",[entry(state([record(1,"done",finished()),record(6,"running",[run("one",4,{state:"running",code:"",unasked:3}),run("two",5,{state:"running",code:"",unasked:1})]),
      record(7,"ended",[run("one",6,{code:"unasked",unasked:1}),run("two",7)]),record(8,"testing",[run("one",8,{unasked:1,test_code:"passed"}),run("two",9)],{tests:"testing"})]))]));
    await until(() => rows().length === 4 && cards()[0].querySelector(".ai-warn")?.textContent.startsWith("The harness has made 3 tool calls"),"the warning did not follow the count");
    check(row(6).querySelector(".ai-row-unasked").textContent === "2 runs acted without asking" && !row(1).querySelector(".ai-row-unasked"),"the row did not follow the count: " + row(6).textContent);
    row(7).click();
    const stopped = cards()[0].querySelector(".ai-warn").textContent;
    check(cards()[0].querySelector(".ai-state").textContent === "Stopped" && cards()[0].dataset.tone === "bad" && stopped.includes("Agentflow could not stop the action itself, and stopped the session afterwards. This run's diff shows only files in this worktree; what the harness did may be elsewhere.")
      && !stopped.includes("could not stop it") && !cards()[0].textContent.includes("Review the changes in the worktree") && tag() === "Runs ended"
      && note().textContent === "Claude Agent acted without asking Agentflow first. Its card below says more. See what it did before you rely on the diffs or run tests.","a run Agentflow stopped contradicts itself: " + stopped + " | " + note().textContent);
    row(8).click();
    check(tag() === "Testing" && note().textContent === "Claude Agent acted without asking Agentflow first. Its card below says more. See what it did before you rely on the diffs or the test results.","the line at the top does not fit a compare whose tests run: " + note().textContent);
    row(1).click();
    check(!visible(note()) && !body.querySelector(".ai-unasked, .ai-warn") && cards()[0].dataset.tone !== "warn" && !detail().includes("without asking"),"the warning stayed after the count went away");
    await post("emit",delta(24,"ai.compare.changed",[entry(state([record(1,"done",finished())]))]));
    await until(() => rows().length === 1,"the compares did not go away");

    // An invalid record (#298): the ID and the code only. The page names the code, says that nothing acts on the
    // compare, and offers no cancel, no test command and no discard command for it.
    const before = commands().length;
    await post("emit",delta(25,"ai.compare.changed",[entry(state([record(1,"done",finished()),{id:aic(7),state:"invalid",code:"record_changed",runs:[]},{id:aic(8),state:"invalid",code:"outside_worktree_root",runs:[]},{id:aic(9),state:"invalid",code:"<b>new",runs:[]}]))]));
    await until(() => rows().length === 4,"the invalid compares are not listed");
    check(row(7).querySelector(".ai-row-name").textContent === "Compare with an invalid record" && row(7).querySelector(".ai-state").textContent === "Invalid record" && row(7).querySelector(".ai-state").dataset.tone === "bad"
      && !row(7).querySelector(".ai-row-start") && row(7).querySelector(".ai-compare-row-id").textContent === aic(7),"an invalid compare's row is wrong: " + row(7).textContent);
    row(7).click();
    await until(() => tag() === "Invalid record","the invalid compare did not open");
    check(detail().startsWith("Agentflow refused this compare's record, so it shows no runs and will not cancel, test or discard it.") && detail().includes("is not this compare's own") && detail().endsWith("Reason code record_changed.")
      && byID("ai-compare-item-title").textContent === "Compare with an invalid record " + aic(7),"the invalid compare does not say its code or that nothing acts on it: " + detail());
    check(!cards().length && !button("Cancel compare") && !visible(body.querySelector(".ai-compare-tests")) && !visible(body.querySelector(".ai-compare-glance"))
      && !commands(byID("ai-compare-item")).length && !body.textContent.includes("Started by"),"an invalid compare shows runs, tests, a cancel or a command: " + body.textContent);
    row(8).click();
    await until(() => detail().endsWith("Reason code outside_worktree_root."),"the second invalid code has no text");
    check(detail().includes("outside the folder") && detail().includes("Set worktree.root back") && detail().includes("with git") && detail().includes("keeps them"),"outside_worktree_root does not say what to do: " + detail());
    row(9).click();
    await until(() => detail().endsWith("The reason code cannot be shown."),"a malformed code was shown as given: " + detail());
    check(commands().length <= before,"an invalid compare added a command");
    // As the console sends it (#298): twenty valid compares, then the invalid record with empty fields and a zero time. It is still listed.
    const sentInvalid = {id:aic(7),base:"",branch:"",state:"invalid",code:"record_changed",started_by:"",created_at:"0001-01-01T00:00:00Z",tests:"",runs:[]};
    const fullList = R.state({compares:[...Array.from({length:20},(_, n) => ({id:"aic_" + String(n).padStart(16,"0"),state:"done",runs:[]})),sentInvalid]});
    check(fullList.items.length === 21 && fullList.items[20].state === "invalid" && fullList.items[20].view.label === "Invalid record" && fullList.full === true,"a full list of compares hides an invalid record: " + fullList.items.length);
    await post("emit",delta(26,"ai.compare.changed",[entry(state([record(1,"done",finished())]))]));
    await until(() => rows().length === 1,"the invalid compares did not go away");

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
