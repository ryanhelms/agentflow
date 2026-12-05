"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!await fn()) { check(Date.now() < end, message); await new Promise(resolve => setTimeout(resolve, 20)); } };
  let result = "passed";
  try {
    await until(() => id("connection-options"), "no sign-in screen");
    const ticket = await (await fetch("/fixture/ticket", {method:"POST"})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:"settings"}).toString();
    await until(() => id("v-settings")?.classList.contains("on"), "settings did not open");
    const repo = "3f2a9c1b7d4e5f60";
    const state = {revisions:{personal:"p1",repo:"r1"},catalog_revision:"sha256:fixture-1",values:[{id:"repo:commit.subject_max",layer:{set:true,json:72},effective:{set:true,json:72},source:"repo",active:true}],problems:[],branch:"main"};
    const frame = "event: snapshot\nid: v1:" + repo + "=1\ndata: " + JSON.stringify({cursor:"v1:" + repo + "=1",states:[{projection:"settings",repo,worktree:"first",state}]}) + "\n\n";
    await fetch("/fixture/stream/emit", {method:"POST",body:frame});
    await until(() => !id("settings-body").hidden && id("settings-fields").textContent.includes("Subject"), "catalog and settings did not load");
    const search = id("settings-search"); search.value = "subject"; search.dispatchEvent(new Event("input", {bubbles:true}));
    check(id("settings-fields").textContent.includes("Subject"), "search did not find the subject field");
    const input = id("settings-fields").querySelector("input[type=number]");
    check(input, "subject control missing"); input.value = "80"; input.dispatchEvent(new Event("input", {bubbles:true}));
    await until(() => !id("settings-bar").hidden && id("settings-bar-count").textContent.includes("1 unsaved"), "edit not recorded");
    await until(() => id("settings-bar-checks").textContent.includes("No problems"), "preview did not finish");
    check(id("settings-review-open").disabled === false, "review unavailable");
    id("settings-review-open").click();
    await until(() => id("settings-review").open, "review did not open");
    check(id("settings-review-changes").textContent.includes("Subject"), "review does not describe the edit");
    id("settings-review-close").click();
  } catch (error) { result = error.stack || error.message; }
  await fetch("/result", {method:"POST",body:String(result).slice(0,4000)});
})();
