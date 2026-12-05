"use strict";
// The classic AI fixture, driven through the React console's event stream.
(async () => {
  const byID = id => document.getElementById(id);
  const check = (value, message) => { if (!value) throw new Error(message); };
  const until = async (test, message) => { const end = Date.now() + 8000; while (!(await test())) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const post = body => fetch('/fixture/stream/emit', {method:'POST', body});
  const repo = '3f2a9c1b7d4e5f60', id = 'ais_' + '1'.repeat(32);
  const frame = (kind, seq, data) => `event: ${kind}\nid: v1:${repo}=${seq}\ndata: ${JSON.stringify(data)}\n\n`;
  const entry = state => ({projection:'ai', repo, state});
  const ask = {id:'ask_'+'1'.repeat(16), kind:'permission', tool_kind:'fetch', title:'Fetch a page', reason:'kind', can_allow:false, fingerprint:'a'.repeat(64), expires_at:new Date(Date.now()+280000).toISOString()};
  const session = {id, harness:'example', harness_name:'Agent <b>one</b>', state:'waiting', started_by:'person', client:'cli', branch:'test', prompt:'Prompt <img src=x>', items:[{seq:1,kind:'message',text:'Hello <script>bad</script>'}], plan:[{content:'Run tests',status:'in_progress'}], asks:[ask], tool_calls:[], terminals:[], counters:{}};
  let result = 'passed';
  try {
    await until(() => byID('connection-options'), 'connection did not open');
    const ticket = await (await fetch('/fixture/ticket',{method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'ai'}).toString();
    await until(() => byID('page-ai') && !byID('connection'), 'AI page did not open');
    check(!byID('ai-wait').hidden, 'loading state missing');
    await post(frame('snapshot', 1, {cursor:`v1:${repo}=1`,states:[entry({sessions:[],running:0,max_running:2})]}));
    await until(() => !byID('ai-body').hidden, 'empty state did not arrive');
    check(!byID('ai-start-lead').hidden, 'empty state missing');
    await post(frame('delta', 2, {event:{id:'e2',type:'ai.session.updated',repo,seq:2},states:[entry({sessions:[session],running:1,max_running:2})]}));
    await until(() => byID('ai-session-list').querySelector('.ai-row'), 'session did not arrive');
    check(byID('ai-prompt-body').textContent.includes('Prompt <img src=x>') && !byID('page-ai').querySelector('img, script'), 'agent text was treated as markup');
    check(byID('ai-items').textContent.includes('Hello <script>bad</script>'), 'session output missing');
    const reject = byID('ai-ask-list').querySelector('button[data-decision="reject"]');
    check(reject && !byID('ai-ask-list').querySelector('button[data-decision="allow"]'), 'unsafe permission was offered');
    await until(() => !reject.hasAttribute('aria-disabled'), 'permission never became answerable');
    reject.click();
    await until(async () => (await (await fetch('/fixture/ai/calls')).json()).length === 1, 'answer was not sent');
    const answer = (await (await fetch('/fixture/ai/calls')).json())[0];
    check(answer.path === 'respond' && answer.body.session === id && answer.body.ask === ask.id && answer.body.fingerprint === ask.fingerprint && answer.marker === 'console', 'answer request was wrong');
    byID('ai-cancel-open').click();
    check(!byID('ai-cancel-confirm').hidden && document.activeElement === byID('ai-cancel-no'), 'cancel confirmation is unsafe');
    byID('ai-cancel-no').click();
    check((await (await fetch('/fixture/ai/calls')).json()).length === 1, 'cancel sent without confirmation');
    byID('ai-cancel-open').click(); byID('ai-cancel-yes').click();
    await until(async () => (await (await fetch('/fixture/ai/calls')).json()).length === 2, 'cancel was not sent');
    const calls = await (await fetch('/fixture/ai/calls')).json();
    check(calls[1].path === 'cancel' && calls[1].body.session === id && calls[1].marker === 'console', 'cancel request was wrong');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
