"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!fn()) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const picture = (name, clip) => fetch('/fixture/shot?' + new URLSearchParams({name,width:'1440',scheme:'dark',clip}),{method:'POST'});
  const source = () => document.querySelector('#v-files .fyaml pre')?.textContent || '';
  const nameInput = () => document.querySelector('#v-files input[aria-label="name"]');
  const enter = (input, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value); input.dispatchEvent(new Event('input',{bubbles:true})); };
  let result = 'passed';
  try {
    const phase = sessionStorage.getItem('flow-fields-reloading');
    if (!phase) {
      await until(() => id('connection-options'), 'no connection screen');
      const ticket = await (await fetch('/fixture/ticket',{method:'POST'})).text();
      location.hash = new URLSearchParams({launch:ticket,screen:'overview'}).toString();
    }
    await until(() => !id('connection') && id('repo-metadata'), 'checkout did not load');
    document.querySelector('#rail button[data-view="files"]').click();
    await until(() => id('v-files')?.classList.contains('on') && source(), 'repository file did not open');
    if (phase === 'stale') {
      await until(() => id('v-files').textContent.includes('checkout changed') && source().includes('added'), 'stale draft could not be recovered');
      sessionStorage.removeItem('flow-fields-reloading');
      // The session ends: the opening screen lists the staged edit, and a copy can be downloaded.
      await fetch('/fixture/end-session',{method:'POST'});
      id('refresh').click();
      await until(() => id('reconnect-drafts'), 'the staged edit is not listed on the opening screen');
      const copies = [...id('draft-downloads').querySelectorAll('button')];
      check(copies.length === 1 && copies[0].textContent === 'Download .agentflow/config.yml' && id('terminal-instructions').textContent === 'Run this command in the same worktree to resume its saved edits.', 'the staged edit has no download, or the command is not explained: ' + id('connection-options').textContent);
      let saved = null;
      const click = HTMLAnchorElement.prototype.click, make = URL.createObjectURL;
      HTMLAnchorElement.prototype.click = function () { saved.name = this.download; };
      URL.createObjectURL = blob => { saved = {blob}; return make.call(URL,blob); };
      try { copies[0].click(); } finally { HTMLAnchorElement.prototype.click = click; URL.createObjectURL = make; }
      check(saved && saved.name === 'config.yml' && (await saved.blob.text()).includes('added'), 'the download is not the staged text');
      check(id('connection').getBoundingClientRect().width === innerWidth && id('connection').getBoundingClientRect().height === innerHeight, 'the opening screen does not fill the window: ' + id('connection').getBoundingClientRect().width + ' by ' + id('connection').getBoundingClientRect().height);
      await fetch('/fixture/shot?' + new URLSearchParams({name:'connection-staged-edits',width:'1440',scheme:'dark',clip:'.conn-card'}),{method:'POST'});
    } else if (phase === 'recover') {
      await until(() => source().includes('added'), 'staged draft did not survive reload');
      await picture('files-staged-after-reload','#v-files');
      await fetch('/fixture/revise-file',{method:'POST'}); sessionStorage.setItem('flow-fields-reloading','stale'); location.reload(); return;
    } else {
      await until(() => nameInput() && nameInput().value === 'original', 'schema field missing');
      enter(nameInput(),'changed');
      await until(() => source().includes('changed'), 'field set did not stage');
      const field = () => document.querySelector('[data-p=".agentflow/config.yml:name"]');
      await until(() => field()?.querySelector('button[aria-label="Revert to saved"]'), 'revert control missing');
      field().querySelector('button[aria-label="Revert to saved"]').click();
      await until(() => source().includes('original'), 'reset did not restore original');
      await until(() => document.querySelector('button[aria-label="Remove name"]'), 'remove control missing');
      document.querySelector('button[aria-label="Remove name"]').click();
      await until(() => !source().includes('name'), 'field remove did not stage');
      await until(() => nameInput() && nameInput().value === '', 'removed field cannot be added');
      enter(nameInput(),'added');
      await until(() => source().includes('added'), 'field add did not stage');
      await picture('files-source-staged','#v-files');
      await new Promise(r => setTimeout(r, 250));
      sessionStorage.setItem('flow-fields-reloading','recover'); location.reload(); return;
    }
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
