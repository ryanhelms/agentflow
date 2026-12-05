"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!fn()) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  // A picture changes the window's width for a moment: the next step waits until the width is back and the layout has followed.
  const picture = async (name, clip) => {
    const width = innerWidth;
    await fetch('/fixture/shot?' + new URLSearchParams({name,width:'1440',scheme:'dark',clip}),{method:'POST'});
    await until(() => innerWidth === width, 'the window did not return to its width after a picture');
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  };
  let result = 'passed';
  try {
    await until(() => id('connection-options'), 'no connection screen');
    const ticket = await (await fetch('/fixture/ticket', {method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'overview'}).toString();
    await until(() => !id('connection') && id('repo-metadata'), 'checkout did not load');
    document.querySelector('#rail button[data-view="flow"]').click();
    await until(() => id('v-flow')?.classList.contains('on') && document.querySelector('.node[data-id="commit"]'), 'diagram did not open');
    await until(() => window.__sdk.use('config').real()?.store.get().status === 'ready' && window.__sdk.use('config').real().store.get().documents['.agentflow/config.yml'], 'repository model did not load');
    check(getComputedStyle(id('v-flow')).visibility === 'visible', 'diagram is not visible');
    await picture('flow-editor','#v-flow');
    document.querySelector('.node[data-id="commit"]').click();
    await until(() => document.querySelector('#rbody button[aria-label="Increase Subject length"]'), 'inspector did not open');
    document.querySelector('#rbody button[aria-label="Increase Subject length"]').click();
    await until(() => id('save') && !id('save').disabled, 'real file draft did not stage');
    await picture('flow-edit-staged','#rbody');
    id('save').click();
    await until(() => id('preview') && !id('preview').disabled, 'real save dialog did not open');
    await picture('flow-save-dialog','[role=dialog]');
    id('preview').click();
    await until(() => id('review') && !id('publish').disabled, 'review not ready');
    check(id('patch-text').textContent.includes('+subject_max: 73'), 'patch missing');
    check(id('review').textContent.includes('console.publish requires confirm') && id('review').querySelector('a[href="#autonomy"]'), 'autonomy rule missing');
    await picture('flow-review','[role=dialog]');
    id('publish').click();
    await until(() => id('published')?.textContent.includes('Published'), 'publication missing');
    await picture('flow-published','[role=dialog]');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
