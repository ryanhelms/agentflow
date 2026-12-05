"use strict";

// The sessions page items of the phase 11 UI review (docs/design/ui/review-phase-11.md):
// who asked for a turn (A.1, B.12), emoji in a tool call's title (P9.2), isolated names
// (P9.3), the plan at 360 pixels (B.11) and sending a cancel again (P9.4). P9.1 is in
// ai-test.js and A.2 in ai-turns/ai-route-confirm-test.js.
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
  const repo = "3f2a9c1b7d4e5f60";
  const at = ms => new Date(Date.now() + ms).toISOString();
  const frame = (event, seq, data) => "event: " + event + "\n" + (seq ? "id: v1:" + repo + "=" + seq + "\n" : "") + "data: " + JSON.stringify(data) + "\n\n";
  const entry = state => ({projection:"ai",repo,state});
  const overview = {projection:"overview",repo,worktree:"first",state:{branch:"main",head:"1111111",oid:"1111111aaaaaaa1111111aaaaaaa1111111aaaa",detached:false,changed:0,staged:0,unstaged:0,untracked:0,operation:"",config:{valid:true,problems:[]}}};
  const snapshot = (seq, states) => frame("snapshot",seq,{cursor:"v1:" + repo + "=" + seq,states:[overview,...states]});
  const delta = (seq, type, states) => frame("delta",seq,{event:{id:"e" + seq,type,repo,seq},states});

  const ais = n => "ais_" + String(n).repeat(32);
  const hebrew = "סוכן קוד"; // a right-to-left harness name
  const item = (seq, kind, textValue, extra = {}) => ({seq,time:at(-60000 + seq * 1000),kind,text:textValue,...extra});
  const items = [
    item(1,"prompt","Fix the failing test",{turn:1,requester:"person"}),
    item(2,"message","Looking at it.",{turn:1,requester:"person"}),
    {seq:3,time:at(-50000),kind:"tool",tool_call:"call-1",turn:1,requester:"person"},
    item(4,"mode","\u{1F6E1} safe mode",{turn:1,requester:"person"}),
    item(5,"prompt","Now review it",{turn:2,requester:"agent"}),
    item(6,"message","Reviewed.",{turn:2,requester:"agent"}),
    item(7,"prompt","Draft the commit",{turn:3,requester:"console"}),
    item(8,"prompt","An older transcript's turn")
  ];
  const plan = [
    {content:"Read the failing test and the code it covers, in internal/cache and everything it imports from the store packages",priority:"high",status:"completed"},
    {content:"Change the cache",priority:"medium",status:"in_progress"},
    {content:"Run the tests",priority:"low",status:"pending"}
  ];
  const session = (extra = {}) => ({id:ais(1),harness:"claude-acp",harness_name:hebrew,worktree:"~/wt/פרויקט/one",worktree_id:"first",branch:"issue-1",state:"running",started_by:"person",client:"cli",home:"real",created_at:at(-60000),
    prompt:"Fix the failing test",items,plan,truncated:false,tool_calls:[{id:"call-1",title:"✅ Allowed by Agentflow",kind:"edit",status:"completed",locations:["internal/cache.go"]}],counters:{},turns:4,queued:0,...extra});
  const state = sessions => ({sessions,running:1,max_running:2,drafts:[],features:[],delegations:[],compares:[]});

  const said = () => byID("live-announcer").textContent;
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name,width:"1440",scheme:"dark",clip}),{method:"POST"});
  const row = () => byID("ai-session-list").querySelector('.ai-row[data-session="' + ais(1) + '"]');
  const turns = () => [...byID("ai-items").querySelectorAll('.ai-item[data-kind="turn"]')];
  const own = node => node.closest('.ai-agent-data[data-author="agent"]');
  const emulate = width => fetch("/fixture/emulate?width=" + width + "&scheme=light&forced=0",{method:"POST"});

  let result = "passed";
  try {
    // The React session and AI page were opened above.

    await post("emit",snapshot(1,[entry(state([session()]))]));
    await until(() => row(),"the session did not show");
    row().click();
    await until(() => turns().length === 4,"the turns did not show");

    // P9.3: a name is isolated with its own direction, and a path or branch is isolated.
    const name = row().querySelector(".ai-row-name"), title = byID("ai-session-name");
    check(name.textContent === hebrew && name.dir === "auto" && title.dir === "auto" && getComputedStyle(name).unicodeBidi === "isolate","the session's name is not isolated");
    // A prompt is never Agentflow's own line: it stands in a box that says who wrote it, and an agent's has the agent's dashed line.
    const firstPrompt = byID("ai-prompt-body").querySelector(".ai-prompt-box");
    check(firstPrompt.dataset.author === "person" && firstPrompt.querySelector(".ai-prompt-by").textContent === "You wrote this prompt." && !firstPrompt.classList.contains("ai-agent-data"),"the first prompt does not say who wrote it");
    const asked = turns()[1].querySelector("details");
    asked.querySelector("summary").click();
    await until(() => asked.querySelector(".ai-prompt-box"),"the prompt of turn 2 did not open");
    const agentPrompt = asked.querySelector(".ai-prompt-box");
    check(agentPrompt.dataset.author === "agent" && agentPrompt.classList.contains("ai-agent-data") && getComputedStyle(agentPrompt).borderInlineStartStyle === "dashed"
      && agentPrompt.querySelector(".ai-prompt-by").textContent.startsWith("An agent wrote this prompt.") && agentPrompt.querySelector(".ai-prompt-text").textContent === "Now review it","an agent's prompt is not marked as the agent's");
    check(byID("page-ai").querySelector("#ai-stream-title + .ai-hint").textContent.includes("A prompt stands in a box that says who wrote it."),"the hint does not cover prompts");
    // A request from the console is always draft work: Agentflow built it, and the box never calls it the person's.
    const consoleAsked = turns()[2].querySelector("details");
    consoleAsked.querySelector("summary").click();
    await until(() => consoleAsked.querySelector(".ai-prompt-box"),"the prompt of turn 3 did not open");
    check(consoleAsked.querySelector(".ai-prompt-box").dataset.author === "draft" && consoleAsked.querySelector(".ai-prompt-by").textContent.startsWith("Agentflow built this prompt for a draft.") && !consoleAsked.querySelector(".ai-prompt-box").classList.contains("ai-agent-data"),"a prompt from the console reads as someone's own: " + consoleAsked.querySelector(".ai-prompt-by").textContent);
    // A transcript that does not say who asked names no author.
    const unknownAsked = turns()[3].querySelector("details");
    unknownAsked.querySelector("summary").click();
    await until(() => unknownAsked.querySelector(".ai-prompt-box"),"the prompt of turn 4 did not open");
    check(unknownAsked.querySelector(".ai-prompt-box").dataset.author === "unknown" && unknownAsked.querySelector(".ai-prompt-by").textContent.includes("does not say who wrote it"),"a prompt without a requester names an author");
    // The first prompt's writer is the stored requester of turn 1, not who started the session: here they differ.
    // In the same state turn 2 was asked by the person. Whether it is draft work is not known while it runs, so its box
    // does not say that the person wrote the text.
    await post("emit",delta(20,"ai.session.output",[entry(state([session({items:[{...items[0],requester:"agent"},...items.slice(1,4),{...items[4],requester:"person"},...items.slice(5)]})]))]));
    await until(() => byID("ai-prompt-body").querySelector(".ai-prompt-box").dataset.author === "agent","the first prompt does not follow turn 1's requester");
    await until(() => turns()[1].querySelector(".ai-prompt-box")?.dataset.author === "asked","a person's follow-up turn does not get its own author line: " + turns()[1].textContent.slice(0,200));
    check(turns()[1].querySelector(".ai-prompt-by").textContent === "You asked for this turn. If it is draft work, Agentflow built this prompt from data that others wrote." && !turns()[1].querySelector(".ai-prompt-box").classList.contains("ai-agent-data"),"a follow-up turn's box claims that the person wrote its text: " + turns()[1].querySelector(".ai-prompt-by").textContent);
    check(byID("ai-prompt-body").querySelector(".ai-prompt-box").classList.contains("ai-agent-data") && byID("ai-prompt-body").querySelector(".ai-prompt-by").textContent.startsWith("An agent wrote this prompt."),"an agent's first prompt is not marked as the agent's");
    await post("emit",delta(21,"ai.session.output",[entry(state([session()]))]));
    await until(() => byID("ai-prompt-body").querySelector(".ai-prompt-box").dataset.author === "person","the first prompt did not go back");
    // A session started for draft work from a terminal (route "new"): the person asked, and the first prompt is Agentflow's
    // request. The session's feature says so while it runs, with no entry under drafts yet, and after it was cancelled.
    const authored = () => byID("ai-prompt-body").querySelector(".ai-prompt-box");
    await post("emit",delta(22,"ai.session.output",[entry(state([session({feature:"ci"})]))]));
    await until(() => authored().dataset.author === "draft","a running session started for a draft says the person wrote its prompt: " + authored().querySelector(".ai-prompt-by").textContent);
    check(authored().querySelector(".ai-prompt-by").textContent.startsWith("Agentflow built this prompt for a draft.") && !authored().textContent.includes("You wrote") && AgentflowAI.aiState(state([session({feature:"<b>"})])).sessions[0].feature === "","the draft session's first prompt is wrong: " + authored().querySelector(".ai-prompt-by").textContent);
    await post("emit",delta(23,"ai.session.ended",[entry(state([session({feature:"ci",state:"ended",code:"cancelled",ended_at:at(0)})]))]));
    await until(() => byID("ai-session-state").textContent === "Cancelled","the cancelled draft session did not show");
    check(authored().dataset.author === "draft" && authored().querySelector(".ai-prompt-by").textContent.startsWith("Agentflow built this prompt for a draft."),"a cancelled session started for a draft says the person wrote its prompt");
    await post("emit",delta(24,"ai.session.output",[entry(state([session()]))]));
    await until(() => authored().dataset.author === "person" && byID("ai-session-state").textContent !== "Cancelled","the session did not go back");
    byID("ai-session-more").open = true;
    const harness = [...byID("ai-session-details").querySelectorAll("dd")].find(node => node.textContent.includes("claude-acp"));
    check(harness.querySelector("bdi").textContent === hebrew && harness.textContent === hebrew + " (claude-acp)","the harness name in the details is not isolated: " + harness.textContent);
    check([...byID("ai-session-facts").querySelectorAll("code")].every(node => getComputedStyle(node).unicodeBidi === "isolate") && getComputedStyle(row().querySelector(".ai-row-path")).unicodeBidi === "isolate","a path or a branch is not isolated");

    // A.1 and B.12: each turn names who asked for it, from the stored turn data. A transcript without it says nothing.
    const heads = turns().map(node => node.querySelector("h4").textContent + " | " + (node.querySelector(".ai-turn-by")?.textContent || "-"));
    check(heads.join("; ") === "Turn 1 started | Asked by you.; Turn 2 started | Asked by an agent.; Turn 3 started | Asked from this console.; Turn 4 started | -","the turns do not name who asked: " + heads.join("; "));
    await picture("ai-whose-text","#ai-items");
    await picture("ai-prompt","#ai-prompt");
    // The stored number wins over counting, which stops when older output is cut.
    await post("emit",delta(2,"ai.session.output",[entry(state([session({truncated:true,items:items.slice(4,7)})]))]));
    await until(() => turns().length === 2,"the cut stream did not show");
    check(turns().map(node => node.querySelector("h4").textContent).join() === "Turn 2 started,Turn 3 started","a cut stream lost its turn numbers: " + turns().map(node => node.textContent).join());
    await post("emit",delta(3,"ai.session.output",[entry(state([session()]))]));
    await until(() => turns().length === 4,"the whole stream did not come back");

    // P9.2: an emoji in a tool call's title or a mode's name is written out, inside the agent's container.
    const call = byID("ai-items").querySelector('.ai-item[data-kind="tool"] .ai-agent-line');
    const mode = [...byID("ai-items").children].find(node => node.dataset.kind === "mode");
    check(call.textContent === "The agent's description: [emoji] Allowed by Agentflow" && own(call) === call && !/\p{Extended_Pictographic}/u.test(call.textContent),"a tool call's title keeps its emoji: " + call.textContent);
    check(mode.textContent === "Mode [emoji] safe mode" && own(mode.querySelector(".ai-event").lastChild) && !own(mode.querySelector(".ai-kind")),"a mode's name is not shown as the agent's: " + mode.textContent);

    // B.11: the plan at 360 pixels. Each row says its state in words, the agent's text wraps inside the page, and the list is named.
    const answer = await emulate(360);
    check(answer.ok,"the browser refused 360 pixels");
    await until(() => innerWidth === 360,"the window is not 360 pixels wide");
    const rows = [...byID("ai-plan-list").children];
    check(!byID("ai-plan").hidden && byID("ai-plan-list").localName === "ol" && byID("ai-plan-list").getAttribute("aria-labelledby") === "ai-plan-title" && byID("ai-plan-count").textContent === "1 of 3 done","the plan is not a named list with a count");
    check(rows.map(node => node.querySelector(".ai-plan-state").textContent).join() === "Done,In progress,Not started" && rows[0].querySelector(".tag").textContent === "High priority"
      && rows.every(node => own(node.querySelector(".ai-plan-text")) && node.querySelector(".state-mark").getAttribute("aria-hidden") === "true"),"a plan row does not say its state in words: " + rows.map(node => node.textContent).join(" | "));
    check(document.documentElement.scrollWidth <= 360 && rows.every(node => node.getBoundingClientRect().right <= 360 && node.scrollWidth <= node.clientWidth + 1),"the plan is wider than a 360 pixel window: " + document.documentElement.scrollWidth);
    await emulate(1440);
    await until(() => innerWidth === 1440,"the window did not go back to 1440 pixels");

    // Wave 3: a write whose change is longer than its box. Allow once waits until the reader scrolled the change to
    // its end, the line under the box counts what is still below, and nothing of the change is cut or hidden.
    const before = Array.from({length:60},(_, n) => "old line " + n).join("\n"), after = Array.from({length:60},(_, n) => n === 30 ? "a line with no space in it: " + "x".repeat(600) : "new line " + n).join("\n");
    // #257: the agent's description is over 1,000 characters, has a hidden character the host marked, and ends in a
    // distinctive tail. All of it is on the card, as it is.
    const described = "Rewrite the notes. " + "Every word of this description is the agent's own. ".repeat(24) + "A right-to-left override <U+202E> sits here. The tail is ZEBRA-7731.";
    const long = {id:"ask_" + "1".repeat(16),kind:"fs_write",title:described,paths:["notes.md"],diff:{path:"notes.md",old_text:before,new_text:after},reason:"always",can_allow:true,expires_at:at(280000),fingerprint:"a".repeat(64)};
    const short = {...long,id:"ask_" + "2".repeat(16),paths:["short.md"],diff:{path:"short.md",old_text:"a\n",new_text:"b\n"},fingerprint:"b".repeat(64)};
    await post("emit",delta(31,"ai.session.ask",[entry(state([session({state:"waiting",asks:[long,short]})]))]));
    await until(() => byID("ai-ask-list").children.length === 2,"the requests did not show");
    const [longCard, shortCard] = [...byID("ai-ask-list").children];
    const words = longCard.querySelector(".ai-said .ai-quote"), tail = document.createRange();
    tail.setStart(words.lastChild,words.lastChild.length - "ZEBRA-7731.".length);
    tail.setEnd(words.lastChild,words.lastChild.length);
    const tailBox = tail.getBoundingClientRect(), wordsBox = words.getBoundingClientRect();
    check(described.length > 1000 && words.textContent === described && words.querySelector(".ai-mark").textContent === "<U+202E>" && words.querySelector(".ai-mark").title.includes("right-to-left override"),"the agent's description is not on the card whole and as it is: " + words.textContent.length + " of " + described.length);
    check(!longCard.querySelector(".ai-quote-more") && words.scrollHeight <= words.clientHeight + 1 && getComputedStyle(words).overflow === "visible" && getComputedStyle(words).webkitLineClamp === "none"
      && tailBox.height > 0 && tailBox.bottom <= wordsBox.bottom + 1 && tailBox.right <= wordsBox.right + 1 && !words.closest("details"),"the tail of the agent's description is cut, folded or scrolled away");
    // A description with a hidden character the host did not mark cannot be shown as it is: no Allow once for it.
    const unseen = AgentflowAI.aiState(state([session({state:"waiting",asks:[{...short,title:"Looks short \u202e but is not"}]})])).sessions[0].asks[0];
    check(unseen.blocked === "values" && unseen.canAllow === false && AgentflowAI.aiState(state([session({state:"waiting",asks:[long]})])).sessions[0].asks[0].canAllow === true,"a description the page cannot show as it is can be allowed");
    const allow = card => card.querySelector('.ai-ask-actions button[data-decision="allow"]'), reject = card => card.querySelector('.ai-ask-actions button[data-decision="reject"]');
    const box = longCard.querySelector(".ai-ask-diff"), more = longCard.querySelector(".ai-ask-more");
    await until(() => !reject(longCard).hasAttribute("aria-disabled") && !allow(shortCard).hasAttribute("aria-disabled"),"the buttons never started to work");
    check(box.scrollHeight > box.clientHeight && box.querySelectorAll(".ai-diff-row").length === 120 && box.tabIndex === 0,"the long change is cut, or its box does not scroll or take focus");
    // A long line wraps: nothing of the change is off to the side, where reading down to the end would miss it.
    check(box.scrollWidth <= box.clientWidth + 1,"a long line of the change scrolls sideways: " + box.scrollWidth + " in " + box.clientWidth);
    check(allow(longCard).getAttribute("aria-disabled") === "true" && !more.hidden && /^\d+ more lines below\. Scroll the change to its end; Allow once works after that\.$/.test(more.textContent)
      && shortCard.querySelector(".ai-ask-more").hidden,"Allow once works before the change was read to its end: " + more.textContent);
    const first = Number(more.textContent.split(" ")[0]);
    // A click before that sends nothing and says why.
    allow(longCard).click();
    await until(() => said().includes("Read the change to its end first"),"an early Allow once is not explained: " + said());
    check((await sent()).filter(request => request.route === "respond").length === 0,"an early Allow once was sent");
    // Scrolling part of the way counts down; the end turns Allow once on, and it stays on when the reader scrolls back.
    box.scrollTop = Math.floor((box.scrollHeight - box.clientHeight) / 2);
    await until(() => Number(more.textContent.split(" ")[0]) < first && !more.hidden,"the count of lines below does not follow the scroll: " + more.textContent);
    check(allow(longCard).getAttribute("aria-disabled") === "true","Allow once works half way down");
    box.scrollTop = box.scrollHeight;
    await until(() => more.hidden && !allow(longCard).hasAttribute("aria-disabled"),"Allow once does not work at the end of the change");
    box.scrollTop = 0;
    await new Promise(resolve => setTimeout(resolve,100));
    check(more.hidden && !allow(longCard).hasAttribute("aria-disabled"),"scrolling back took Allow once away");
    await post("emit",delta(32,"ai.session.output",[entry(state([session()]))]));
    await until(() => byID("ai-ask-list").children.length === 0,"the requests did not go away");
    // A change that fits its box at 1440 pixels and scrolls at 360: "it fits" is not remembered. After the resize Allow
    // once waits again, until the reader scrolled to the end.
    const narrowing = {...long,id:"ask_" + "3".repeat(16),title:"Add twelve lines",diff:{path:"notes.md",old_text:"",new_text:Array.from({length:12},(_, n) => "line " + n + " " + "word ".repeat(12)).join("\n")},fingerprint:"c".repeat(64)};
    await post("emit",delta(34,"ai.session.ask",[entry(state([session({state:"waiting",asks:[narrowing]})]))]));
    await until(() => byID("ai-ask-list").children.length === 1,"the third request did not show");
    const fitCard = byID("ai-ask-list").children[0], fitBox = fitCard.querySelector(".ai-ask-diff");
    await until(() => !allow(fitCard).hasAttribute("aria-disabled"),"a change that fits does not let Allow once work");
    check(fitBox.scrollHeight <= fitBox.clientHeight + 3 && fitCard.querySelector(".ai-ask-more").hidden,"the change does not fit at 1440 pixels: " + fitBox.scrollHeight + " in " + fitBox.clientHeight);
    await emulate(360);
    await until(() => innerWidth === 360,"the window is not 360 pixels wide");
    await until(() => fitBox.scrollHeight > fitBox.clientHeight + 3,"the change does not scroll at 360 pixels");
    await until(() => allow(fitCard).getAttribute("aria-disabled") === "true" && !fitCard.querySelector(".ai-ask-more").hidden,"after the window got narrow, Allow once works with part of the change never shown");
    allow(fitCard).click();
    check((await sent()).filter(request => request.route === "respond").length === 0,"Allow once was sent with part of the change never shown");
    fitBox.scrollTop = fitBox.scrollHeight;
    await until(() => !allow(fitCard).hasAttribute("aria-disabled") && fitCard.querySelector(".ai-ask-more").hidden,"Allow once does not work after the change was scrolled to its end at 360 pixels");
    await emulate(1440);
    await until(() => innerWidth === 1440,"the window did not go back to 1440 pixels");
    await post("emit",delta(35,"ai.session.output",[entry(state([session()]))]));
    await until(() => byID("ai-ask-list").children.length === 0,"the third request did not go away");

    // P9.4: a cancel that was sent and stopped nothing can be sent again.
    const other = {...session(),id:ais(2),harness_name:"Other agent"};
    await post("emit",delta(33,"ai.session.started",[entry(state([session(),other]))]));
    const second = () => byID("ai-session-list").querySelector('.ai-row[data-session="' + ais(2) + '"]');
    await until(() => second(),"the second session did not show");
    byID("ai-cancel-open").click();
    byID("ai-cancel-yes").click();
    await until(() => byID("ai-cancel-status").textContent === "Cancel sent. The session stops within a few seconds.","the cancel was not sent");
    check(byID("ai-cancel-open").hidden,"Cancel can be sent twice at once");
    // The sent cancel belongs to its session: another session offers its own Cancel, and coming back still says "sent".
    second().click();
    check(byID("ai-session-name").textContent === "Other agent" && !byID("ai-cancel-open").hidden && byID("ai-cancel-open").textContent === "Cancel session" && byID("ai-cancel-status").hidden,"another session shows the first one's cancel");
    row().click();
    check(byID("ai-cancel-open").hidden && byID("ai-cancel-status").textContent === "Cancel sent. The session stops within a few seconds.","the page forgot a sent cancel when another session was looked at");
    byID("live-announcer").textContent = "";
    await until(() => !byID("ai-cancel-open").hidden,"the page never offered to send the cancel again",14000);
    check(byID("ai-cancel-open").textContent === "Send the cancel again" && byID("ai-cancel-status").textContent === "The session has not stopped yet. You can send the cancel again.","the second cancel is not offered in words: " + byID("ai-cancel-open").textContent + " | " + byID("ai-cancel-status").textContent);
    // The line is said by its own live region, once: it is not also sent to the announcer.
    await new Promise(resolve => setTimeout(resolve,200));
    check(byID("ai-cancel-status").getAttribute("role") === "status" && byID("ai-cancel-status").getAttribute("aria-live") === "polite" && !byID("ai-cancel-status").hidden && !said().includes("has not stopped yet"),"the offer to send the cancel again is not said once, by its status line: " + said());
    byID("ai-cancel-open").click();
    check(!byID("ai-cancel-confirm").hidden && document.activeElement === byID("ai-cancel-no") && byID("ai-cancel-question").textContent.startsWith("The first cancel has not stopped it. Cancel this session?"),"the second cancel does not ask first, or does not say why it asks: " + byID("ai-cancel-question").textContent);
    // "Keep it running" keeps the offer: the first cancel is still out.
    byID("ai-cancel-no").click();
    check(byID("ai-cancel-confirm").hidden && byID("ai-cancel-open").textContent === "Send the cancel again" && byID("ai-cancel-status").textContent.startsWith("The session has not stopped yet"),"Keep it running forgot that a cancel was sent: " + byID("ai-cancel-open").textContent);
    byID("ai-cancel-open").click();
    byID("ai-cancel-yes").click();
    await until(async () => (await sent()).filter(request => request.route === "cancel").length === 2,"the second cancel was not sent");
    // A session that ended offers nothing.
    await post("emit",delta(40,"ai.session.ended",[entry(state([session({state:"ended",code:"cancelled",ended_at:at(0)})]))]));
    await until(() => byID("ai-cancel").hidden,"an ended session still offers Cancel");
    check(!byID("page-ai").querySelector("img, script, iframe, a[href^=\"javascript:\"]"), "untrusted AI text became markup");
    check(refused.length === 0, "the console policy refused: " + refused.join("; "));
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
