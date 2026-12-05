"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!(await fn())) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const picture = (name, clip) => fetch('/fixture/shot?' + new URLSearchParams({name,width:'1440',scheme:'dark',clip}),{method:'POST'});
  const send = body => fetch('/fixture/stream/emit', {method:'POST', body});
  const count = async () => (await (await fetch('/fixture/state-count')).json()).count;
  const repo = '3f2a9c1b7d4e5f60', cursor = n => 'v1:' + repo + '=' + n;
  const snapshot = 'event: snapshot\nid: ' + cursor(1) + '\ndata: ' + JSON.stringify({cursor:cursor(1), states:[]}) + '\n\n';
  const delta = n => 'event: delta\nid: ' + cursor(n) + '\ndata: ' + JSON.stringify({event:{id:'e'+n, type:'config.layer.changed', repo, worktree:'first', seq:n}, states:[]}) + '\n\n';
  let result = 'passed';
  try {
    await until(() => id('connection-options'), 'no connection screen');
    const ticket = await (await fetch('/fixture/ticket', {method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'overview'}).toString();
    await until(() => !id('connection') && id('repo-metadata'), 'checkout did not load');
    document.querySelector('#rail button[data-view="files"]').click();
    await until(() => document.querySelector('#v-files input[aria-label="name"]'), 'field missing');
    await send(snapshot);
    const original = await count(), input = document.querySelector('#v-files input[aria-label="name"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'two'); input.dispatchEvent(new Event('input',{bubbles:true}));
    await until(() => id('undo') && !id('undo').disabled, 'draft did not stage');
    await send(delta(2));
    await until(() => id('v-files').textContent.includes('changed on disk'), 'pending edit warning missing');
    await picture('files-changed-on-disk','#v-files');
    check(await count() === original, 'configuration reloaded over a pending edit');
    id('undo').click();
    await until(() => id('undo').disabled, 'draft undo did not finish');
    await send(delta(3));
    await until(async () => await count() > original, 'checkout did not reload after edits were cleared');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
