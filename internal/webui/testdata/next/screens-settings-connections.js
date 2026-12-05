"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!await fn()) { check(Date.now() < end, message); await new Promise(resolve => setTimeout(resolve, 20)); } };
  // A picture for the checklist, taken only when AGENTFLOW_TEST_SCREENSHOTS names a folder: dark, 1440 wide, one region.
  const picture = (name, clip) => fetch("/fixture/shot?" + new URLSearchParams({name,width:"1440",scheme:"dark",clip}),{method:"POST"});
  let result = "passed";
  const refused = [];
  document.addEventListener("securitypolicyviolation", event => refused.push(event.violatedDirective));
  try {
    await until(() => id("connection-options"), "sign-in screen missing");
    const ticket = await (await fetch("/fixture/ticket", {method:"POST"})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:"settings"}).toString();
    await until(() => id("v-settings")?.classList.contains("on"), "Settings did not open");
    const repo = "3f2a9c1b7d4e5f60";
    const state = {revisions:{personal:"p1",repo:"r1"},catalog_revision:"sha256:fixture-1",values:[],problems:[],branch:"main"};
    const data = {cursor:"v1:" + repo + "=1",states:[{projection:"settings",repo,worktree:"first",state}]};
    await fetch("/fixture/stream/emit", {method:"POST",body:"event: snapshot\nid: v1:" + repo + "=1\ndata: " + JSON.stringify(data) + "\n\n"});
    await until(() => id("settings-error") && !id("settings-error").hidden, "catalog failure was not shown");
    check(id("settings-retry"), "catalog retry button missing");
    await picture("settings-catalog-error","#settings-error");
    id("settings-retry").click();
    await until(() => id("settings-body") && !id("settings-body").hidden, "catalog retry did not recover");
    check(id("check-connections"), "connection check button missing");
    check(!id("check-connections").disabled, "connection check button disabled");
    id("check-connections").click();
    await until(() => id("connection-list")?.textContent.includes("Fixture ready"), "connection results missing");
    check(id("connection-status").textContent.includes("1 checks ready"), "connection summary wrong");
    await picture("settings-connections",".st-connections");
    check(refused.length === 0, "content security policy refused " + refused.join(", "));
  } catch (error) { result = error.stack || error.message; }
  await fetch("/result", {method:"POST",body:String(result).slice(0,4000)});
})();
