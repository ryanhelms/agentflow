"use strict";

// Checks for worker requests and the reply form of the React console's
// Overview (TestNextReplyBrowser). The fixture plays Agent Commander: the
// launch answers with a capability, api/activity lists one worker request
// and api/reply first asks for a review, then delivers.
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
  const log = async () => (await fetch("/fixture/reply/calls")).json();
  const capKey = "agentflow.commander:/w/first/";
  const form = () => document.querySelector("#attention-list .reply-form");
  const type = (node, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(node,value);
    node.dispatchEvent(new Event("input",{bubbles:true}));
  };

  // A picture for the checklist, taken only when AGENTFLOW_TEST_SCREENSHOTS names a folder: dark, 1440 wide, one region.
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name,width:"1440",scheme:"dark",clip}),{method:"POST"});
  let result = "passed";
  try {
    await until(() => byID("connection-options"),"the console did not ask for a session");
    const ticket = await (await fetch("/fixture/ticket",{method:"POST"})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:"overview"}).toString();
    await until(() => !byID("connection") && byID("attention-list"),"the overview did not open");

    // The capability is kept for this tab only, and the worker's request is listed as text.
    await until(() => form(),"the worker request is not listed");
    await picture("overview-reply","#attention-list .reply-form");
    const capability = sessionStorage.getItem(capKey);
    check(capability && !Object.values(localStorage).some(value => value.includes(capability)) && !location.href.includes(capability),"the capability is not kept for this tab only");
    const item = form().closest("li");
    check(item.querySelector("strong").textContent === "Worker asks: <b>which</b> base?" && item.querySelector(".attention-detail").textContent === "feat/482 · <i>asked</i> now" && !item.querySelector("b, i"),"the worker's text was read as markup");
    check(!item.querySelector("a"),"a link that is not http or https was kept");
    const input = form().querySelector("textarea"), send = form().querySelector("button"), status = form().querySelector("[role=status]");
    check(input.closest("label").textContent.startsWith("Reply to this worker") && input.required && send.textContent === "Review reply" && status.getAttribute("aria-live") === "polite","the reply form is not labelled");

    // The first send asks for a review and explains why; the second delivers.
    type(input,"Use develop.");
    send.click();
    await until(() => send.textContent === "Confirm send","the reply did not reach review");
    check(status.textContent.startsWith("review_reply requires confirm under .agentflow/config.yml.") && status.textContent.endsWith("Check the reply."),"the approval is not explained: " + status.textContent);
    // Editing the reply starts the review over.
    type(input,"Use develop, please.");
    check(send.textContent === "Review reply" && status.textContent === "","an edited reply kept its approval");
    send.click();
    await until(() => send.textContent === "Confirm send","the edited reply did not reach review");
    send.click();
    await until(() => !form(),"the answered request stayed in the list");
    let seen = await log();
    const replies = seen.calls.filter(call => call.path === "reply");
    check(replies.length === 3 && replies.every(call => call.commander === capability && call.marker === "console" && call.body.run_id === "run-1" && call.body.request_id === "req-1"),"a reply did not carry the capability, the console marker or the request");
    check(!replies[0].body.approval && !replies[1].body.approval && replies[1].body.answer === "Use develop, please." && replies[2].body.approval === "ap-1","the approval was not sent with the confirmed reply only");
    check(seen.calls.filter(call => call.path === "activity").length === 2 && seen.strays.length === 0,"the requests were not read again after the reply, or the capability reached another address: " + seen.strays.join());
    check(byID("activity-note").textContent === "Nothing in this checkout needs attention." || byID("attention-list").children.length > 0,"the empty attention state is not shown");

    // The Commander session ends: the request and the capability go, and the page says how to return.
    await fetch("/fixture/reply/reset?expire",{method:"POST"});
    byID("refresh").click();
    await until(() => form(),"Resync did not load the worker request again");
    type(form().querySelector("textarea"),"Still there?");
    form().querySelector("button").click();
    await until(() => !sessionStorage.getItem(capKey) && !form(),"an ended Commander session kept the worker request");
    check(byID("activity-note").textContent === "Reopen from the Commander session." && !byID("activity-note").hidden && !byID("connection"),"the ended Commander session is not explained, or it closed the console");
    // Without a capability the console does not ask for worker requests.
    const asked = (await log()).calls.length;
    byID("refresh").click();
    await until(() => !byID("refresh").disabled,"Resync did not finish");
    seen = await log();
    check(seen.calls.length === asked && seen.strays.length === 0 && !byID("attention-list").textContent.includes("Fixture pull request"),"the console asked for worker requests without a Commander session");
  } catch (error) {
    result = error.stack || error.message;
  }
  await fetch("/result",{method:"POST",body:String(result).slice(0,4000)});
})();
