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
    const sent = async () => (await (await fetch('/fixture/flow-sent')).json()).requests || [];
    const type = (input, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value); input.dispatchEvent(new Event('input',{bubbles:true})); };
    const choose = (select, value) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,value); select.dispatchEvent(new Event('change',{bubbles:true})); };
    // F1: the dialog names the file with the staged edit, and no other.
    check([...id('file').options].map(option => option.value).join() === '.agentflow/config.yml', 'the dialog does not list the edited file: ' + [...id('file').options].map(option => option.value).join());
    // F5: the title has a default and a limit of 64 characters, and Preview needs a title.
    check(id('commit-title').value === 'chore: update agentflow settings' && id('commit-title').maxLength === 64 && id('task-ref').value === '' && id('delivery').value === 'apply', 'the title, task reference or delivery do not start as expected');
    type(id('commit-title'),'   ');
    await until(() => id('preview').disabled, 'Preview works without a title');
    type(id('commit-title'),'chore: update agentflow settings');
    await until(() => !id('preview').disabled, 'Preview stays off after the title came back');
    id('preview').click();
    await until(() => id('review') && !id('publish').disabled, 'review not ready');
    // F6: the review has focus on its heading, the patch, both source texts and the change in words.
    check(document.activeElement === id('review-title') && id('review-title').textContent === 'Review change', 'the review heading did not take focus');
    check(id('patch-text').textContent.includes('+subject_max: 73'), 'patch missing');
    check(id('before').textContent === 'commit:\n  subject_max: 72\n' && id('after').textContent === 'commit:\n  subject_max: 73\n', 'the source before and after are wrong: ' + id('before').textContent + ' | ' + id('after').textContent);
    check(id('review').textContent.includes('.agentflow/config.yml · chore: update agentflow settings') && id('publish').textContent === 'Confirm and apply', 'the review does not name the file and title, or the button is wrong: ' + id('publish').textContent);
    // F6: the patch can be downloaded as a file with the same text.
    let saved = null;
    const click = HTMLAnchorElement.prototype.click, make = URL.createObjectURL;
    HTMLAnchorElement.prototype.click = function () { saved.name = this.download; };
    URL.createObjectURL = blob => { saved = {blob}; return make.call(URL,blob); };
    try { id('download-patch').click(); } finally { HTMLAnchorElement.prototype.click = click; URL.createObjectURL = make; }
    check(saved && saved.name === 'agentflow-config.patch' && await saved.blob.text() === id('patch-text').textContent, 'the downloaded patch is not the patch on the page');
    // F8: the rule that applies is named, with a link to the Autonomy settings.
    check(id('review').textContent.includes('console.publish requires confirm') && id('review').querySelector('a[href="#autonomy"]'), 'autonomy rule missing');
    await picture('flow-review','[role=dialog]');
    let requests = await sent();
    check(requests.length === 1 && requests[0].route === 'preview' && requests[0].title === 'chore: update agentflow settings' && requests[0].task_ref === '' && requests[0].draft === false, 'the preview request is wrong: ' + JSON.stringify(requests));
    // F7: Back to edit drops the review and puts focus in the title; nothing was published.
    id('back-to-edit').click();
    await until(() => !id('review') && document.activeElement === id('commit-title'), 'Back to edit did not return to the title');
    check(!id('publish') && !id('published') && !id('preview').disabled, 'Back to edit left the review or its Confirm button');
    // F5: a new title, a task reference and a draft pull request go with the next preview. A change after a preview drops it.
    type(id('commit-title'),'chore: raise the subject limit');
    type(id('task-ref'),'PLAT-7');
    choose(id('delivery'),'draft');
    id('preview').click();
    await until(() => id('review') && !id('publish').disabled, 'the second review is not ready');
    check(id('publish').textContent === 'Confirm and open draft PR' && id('review').textContent.includes('.agentflow/config.yml · chore: raise the subject limit · PLAT-7'), 'the review does not show the new title, the task or the draft delivery: ' + id('publish').textContent);
    type(id('task-ref'),'PLAT-8');
    await until(() => !id('review') && !id('publish'), 'a review stayed after its task reference changed');
    id('preview').click();
    await until(() => id('review') && !id('publish').disabled, 'the third review is not ready');
    id('publish').click();
    await until(() => id('published')?.textContent.includes('Draft pull request opened'), 'publication missing');
    // F7: the receipt has focus and says what was published, on which branch, with a link that opens apart.
    const link = id('published').querySelector('a');
    check(document.activeElement === id('published') && id('published').getAttribute('role') === 'status' && id('published-what').textContent === '.agentflow/config.yml · chore: raise the subject limit · PLAT-8'
      && id('published').textContent.includes('Branch agentflow/config-7') && link.href === 'https://github.com/example/fixture/pull/7' && link.target === '_blank' && link.rel === 'noopener noreferrer' && link.textContent === 'View pull request',
      'the receipt does not say what was published: ' + id('published').textContent);
    check(!id('file') && !id('preview') && !id('publish') && !id('back-to-edit'), 'the form or its buttons stay after the publication');
    requests = await sent();
    check(requests.map(request => request.route).join() === 'preview,preview,preview,publish' && requests[1].title === 'chore: raise the subject limit' && requests[1].task_ref === 'PLAT-7' && requests[1].draft === true
      && requests[3].title === 'chore: raise the subject limit' && requests[3].task_ref === 'PLAT-8' && requests[3].draft === true && requests[3].approval === 'test-approval' && !requests[0].approval, 'the requests are wrong: ' + JSON.stringify(requests));
    await picture('flow-published','[role=dialog]');
    // The published file is the saved one now: nothing is staged, and Save is off.
    [...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent === 'Close').click();
    await until(() => !document.querySelector('[role=dialog]') && id('save').disabled, 'a draft stays after it was published');
    check(!Object.keys(window.__sdk.use('config').real().store.get().drafts).length, 'the published draft is still staged');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
