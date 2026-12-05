"use strict";
// A navigation sent to this tab asks the configuration editor first: a staged edit that the
// browser could not store would be lost with the page, so the tab stays and says why.
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!(await fn())) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const calls = async () => (await fetch('/fixture/tabs')).json();
  const send = body => fetch('/fixture/stream/emit', {method:'POST', body});
  const repo = '3f2a9c1b7d4e5f60', cursor = n => 'v1:' + repo + '=' + n;
  const tabs = (tab, navigation) => ({projection:'tabs', repo, worktree:'first', state:{tabs:[{tab}], navigation:{tab, ...navigation}}});
  const delta = (n, state) => 'event: delta\nid: ' + cursor(n) + '\ndata: ' + JSON.stringify({event:{id:'e' + n, type:'ui.tabs.changed', repo, worktree:'first', seq:n}, states:[state]}) + '\n\n';
  const ack = async name => (await calls()).find(call => call.path === 'ack' && call.body.id === name);
  let result = 'passed';
  try {
    await until(() => id('connection-options'), 'no connection screen');
    const ticket = await (await fetch('/fixture/ticket', {method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'overview'}).toString();
    await until(() => !id('connection') && id('repo-metadata'), 'checkout did not load');
    await until(async () => (await calls()).some(call => call.path === 'attach'), 'the tab did not attach');
    const tab = (await calls()).find(call => call.path === 'attach').body.tab;
    document.querySelector('#rail button[data-view="files"]').click();
    await until(() => document.querySelector('#v-files input[aria-label="name"]'), 'field missing');
    await send('event: snapshot\nid: ' + cursor(1) + '\ndata: ' + JSON.stringify({cursor:cursor(1), states:[]}) + '\n\n');

    // The browser refuses to store the staged edit.
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) { if (String(key).startsWith('agentflow.drafts:')) throw new Error('full'); return set.call(this, key, value); };
    const input = document.querySelector('#v-files input[aria-label="name"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'two'); input.dispatchEvent(new Event('input',{bubbles:true}));
    await until(() => id('undo') && !id('undo').disabled && id('v-files').textContent.includes('Could not save your draft in this browser'), 'the edit was not staged, or the storage failure is not shown');

    // Another worktree: the tab stays, reports the reason and says it.
    const here = location.href;
    await send(delta(2, tabs(tab, {id:'nav-away', screen:'overview', target:location.origin + '/w/second/'})));
    await until(() => ack('nav-away'), 'the navigation was not acknowledged');
    check((await ack('nav-away')).body.handled === false && (await ack('nav-away')).body.blocked === 'storage' && location.href === here, 'the tab left with an edit the browser could not store: ' + JSON.stringify((await ack('nav-away')).body) + ' ' + location.href);
    await until(() => id('live-announcer').textContent.includes('edits the browser could not store'), 'the block was not announced');
    // The reason also stays on the page, in a line that is not read out a second time.
    const line = id('navigation-note');
    check(line && line.querySelector('p').textContent.includes('edits the browser could not store') && !line.closest('[aria-live]') && line.getBoundingClientRect().height > 0, 'the reason is not shown on the page');

    // A page of this worktree keeps the edit in memory, so that navigation happens.
    await send(delta(3, tabs(tab, {id:'nav-here', screen:'plugins'})));
    await until(() => ack('nav-here'), 'the second navigation was not acknowledged');
    check((await ack('nav-here')).body.handled === true, 'a navigation inside the worktree was blocked');
    await until(() => location.hash === '#plugins', 'the navigation inside the worktree was not followed');
    check(!id('navigation-note'), 'the reason stayed after a navigation was followed');
    Storage.prototype.setItem = set;
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
