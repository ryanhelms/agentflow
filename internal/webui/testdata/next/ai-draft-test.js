"use strict";
// Draft feature and report rendering from the same repository projection.
(async () => {
  const byID = id => document.getElementById(id);
  const check = (value, message) => { if (!value) throw new Error(message); };
  const until = async (test, message) => { const end = Date.now() + 8000; while (!test()) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const repo = '3f2a9c1b7d4e5f60';
  let result = 'passed';
  try {
    await until(() => byID('connection-options'), 'connection did not open');
    const ticket = await (await fetch('/fixture/ticket',{method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'ai'}).toString();
    await until(() => byID('page-ai') && !byID('connection'), 'AI page did not open');
    const state = {sessions:[],running:0,max_running:2,features:[{id:'commit',label:'Commit message',available:true,harness:'example'},{id:'ticket',label:'Ticket',available:false,code:'feature_off',fix:'Choose a harness'}],drafts:[]};
    const data = {cursor:`v1:${repo}=1`,states:[{projection:'ai',repo,state}]};
    await fetch('/fixture/stream/emit',{method:'POST',body:`event: snapshot\nid: v1:${repo}=1\ndata: ${JSON.stringify(data)}\n\n`});
    await until(() => byID('ai-draft-features').children.length === 2, 'draft features did not arrive');
    check(!byID('ai-draft-empty').hidden && !byID('ai-report').hidden, 'draft or report empty state missing');
    const card = byID('ai-draft-features').querySelector('[data-feature="commit"]');
    card.querySelector('.ai-draft-open').click();
    check(!byID('ai-draft-compose').hidden && byID('ai-draft-confirm').hidden, 'compose opened at the wrong step');
    byID('ai-draft-close').click();
    check(byID('ai-draft-compose').hidden, 'compose did not close');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
