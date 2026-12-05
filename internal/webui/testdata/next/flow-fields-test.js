"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!fn()) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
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
    } else if (phase === 'recover') {
      await until(() => source().includes('added'), 'staged draft did not survive reload');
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
      await new Promise(r => setTimeout(r, 250));
      sessionStorage.setItem('flow-fields-reloading','recover'); location.reload(); return;
    }
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
