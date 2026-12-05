"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!fn()) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const set = (node, proto, value, type = 'input') => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(node, value); node.dispatchEvent(new Event(type, {bubbles:true})); };
  const source = () => document.querySelector('#v-files .fyaml pre')?.textContent || '';
  let result = 'passed';
  try {
    await until(() => id('connection-options'), 'no connection screen');
    const ticket = await (await fetch('/fixture/ticket', {method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'overview'}).toString();
    await until(() => !id('connection') && id('repo-metadata'), 'checkout did not load');
    document.querySelector('#rail button[data-view="files"]').click();
    await until(() => document.querySelector('#v-files input[aria-label="name"]'), 'real field missing');
    set(document.querySelector('#v-files input[aria-label="name"]'), HTMLInputElement.prototype, 'after');
    await until(() => source() === 'after\n' && !id('save').disabled, 'candidate not staged');
    id('save').click();
    await until(() => id('commit-title') && id('preview'), 'save dialog did not open');
    set(id('commit-title'), HTMLInputElement.prototype, 'fix: update flow');
    set(id('task-ref'), HTMLInputElement.prototype, 'TASK-12');
    set(id('delivery'), HTMLSelectElement.prototype, 'draft', 'change');
    await until(() => !id('preview').disabled, 'candidate not ready');
    id('preview').click();
    await until(() => id('edit-message').textContent.includes('fixture preview failed'), 'preview failure not shown');
    check(source() === 'after\n' && !id('review'), 'preview failure lost candidate');
    await until(() => !id('preview').disabled, 'preview did not recover'); id('preview').click();
    await until(() => id('review') && !id('publish').disabled, 'review not available');
    check(id('review').textContent.includes('TASK-12') && id('publish').textContent.includes('draft PR'), 'delivery metadata missing');
    let downloaded = '', content;
    const originalURL = URL.createObjectURL, originalClick = HTMLAnchorElement.prototype.click;
    try {
      URL.createObjectURL = blob => { content = blob; return 'blob:fixture'; };
      HTMLAnchorElement.prototype.click = function() { downloaded = this.download; };
      id('download-patch').click();
      check(downloaded === 'agentflow-config.patch' && (await content.text()).includes('+after'), 'patch download incorrect');
    } finally { URL.createObjectURL = originalURL; HTMLAnchorElement.prototype.click = originalClick; }
    id('publish').click();
    await until(() => id('edit-message').textContent.includes('fixture publication failed'), 'publication failure not shown');
    check(!id('review') && source() === 'after\n' && !id('preview').disabled, 'publication failure lost candidate or allowed stale approval');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result', {method:'POST',body:String(result).slice(0,4000)});
})();
