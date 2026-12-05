"use strict";
(async () => {
  const check = (v, m) => { if (!v) throw new Error(m); };
  const until = async (f, m) => { const end = Date.now() + 8000; while (!(await f())) { check(Date.now() < end, m); await new Promise(r => setTimeout(r, 20)); } };
  const calls = async () => (await fetch('/fixture/tabs')).json();
  const post = (p, body) => fetch('/fixture/stream/' + p, {method:'POST', body});
  const repo = '3f2a9c1b7d4e5f60';
  let result = 'passed';
  try {
    await until(() => document.getElementById('connection-options'), 'no connection screen');
    const ticket = await (await fetch('/fixture/ticket', {method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'overview'}).toString();
    await until(async () => (await calls()).some(c => c.path === 'attach'), 'no attach');
    const attach = (await calls())[0], id = attach.body.tab;
    check(/^[0-9a-f]{32}$/.test(id) && Object.keys(attach.body).length === 1 && attach.authorization.startsWith('Bearer ') && attach.marker === 'console', 'bad attach');
    await until(async () => (await (await fetch('/fixture/stream/requests')).json()).some(r => new URLSearchParams(r.query).getAll('tab').includes(id)), 'stream lacks tab');
    const state = {projection:'tabs',repo,worktree:'first',state:{tabs:[{tab:id}],navigation:{id:'nav-1',tab:id,screen:'plugins'}}};
    const cursor = 'v1:' + repo + '=1';
    await post('emit', 'event: snapshot\nid: ' + cursor + '\ndata: ' + JSON.stringify({cursor,states:[state]}) + '\n\n');
    await until(async () => (await calls()).some(c => c.path === 'ack'), 'no acknowledgement');
    await until(() => location.hash === '#plugins', 'navigation not followed');
    const ack = (await calls()).find(c => c.path === 'ack');
    check(ack.body.tab === id && ack.body.id === 'nav-1' && ack.body.handled === true && !ack.commander, 'bad acknowledgement');
    const malicious = {projection:'tabs',repo,worktree:'first',state:{tabs:[{tab:id}],navigation:{id:'nav-markup',tab:id,screen:'<img src=x onerror=alert(1)>'}}};
    await post('emit', 'event: delta\nid: v1:' + repo + '=2\ndata: ' + JSON.stringify({event:{id:'e2',type:'ui.tabs.changed',repo,worktree:'first',seq:2},states:[malicious]}) + '\n\n');
    await until(async () => (await calls()).some(c => c.path === 'ack' && c.body.id === 'nav-markup'), 'markup navigation was not acknowledged');
    check(!(await calls()).find(c => c.path === 'ack' && c.body.id === 'nav-markup').body.handled && !document.querySelector('img[src="x"]'), 'markup navigation was rendered or accepted');
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    await until(async () => (await calls()).some(c => c.path === 'leave'), 'no leave');
    check((await calls()).find(c => c.path === 'leave').body.tab === id, 'bad leave');
    window.dispatchEvent(new PageTransitionEvent('pageshow'));
    await until(async () => (await calls()).filter(c => c.path === 'attach').length >= 2, 'no reattach');
  } catch (e) { result = e.stack || e.message; }
  await fetch('/result', {method:'POST', body:String(result).slice(0,4000)});
})();
