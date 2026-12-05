"use strict";
// The later AI views share a repository-wide event-stream projection.
(async () => {
  const el = id => document.getElementById(id);
  const check = (v, m) => { if (!v) throw new Error(m); };
  const until = async (test, message) => { const end = Date.now() + 8000; while (!test()) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const repo = '3f2a9c1b7d4e5f60', id = 'ais_' + '1'.repeat(32), at = new Date().toISOString();
  let result = 'passed';
  try {
    await until(() => el('connection-options'), 'connection did not open');
    const ticket = await (await fetch('/fixture/ticket',{method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'ai'}).toString();
    await until(() => el('page-ai') && !el('connection'), 'AI page did not open');
    const state = {sessions:[],running:0,max_running:2,features:[],drafts:[],delegations:[],compares:[],history:[{session:id,harness:'example',harness_name:'Example agent',branch:'example',code:'end_turn',started_by:'person',created_at:at,ended_at:at,prompt:'Review <b>text</b>',transcript:true,resumable:true}],usage:{since:at,sessions:1,rows:[{feature:'run',harness:'example',harness_name:'Example agent',sessions:1,duration_ms:5000}]}};
    const data = {cursor:`v1:${repo}=1`,states:[{projection:'ai',repo,state}]};
    await fetch('/fixture/stream/emit',{method:'POST',body:`event: snapshot\nid: v1:${repo}=1\ndata: ${JSON.stringify(data)}\n\n`});
    await until(() => !el('ai-history-body').hidden && !el('ai-history-usage-body').hidden, 'history or usage did not arrive');
    check(!el('ai-delegate').hidden && !el('ai-compare').hidden, 'delegation or compare empty state missing');
    check(el('ai-history-list').textContent.includes('Example agent') && !el('ai-history').querySelector('b'), 'history text was missing or treated as markup');
    check(el('ai-history-usage-body').textContent.includes('Example agent'), 'usage table missing');
    el('ai-history-jump').click();
    check(document.activeElement === el('ai-history-title'), 'history jump did not move focus');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
