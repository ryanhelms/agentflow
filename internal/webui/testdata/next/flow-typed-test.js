"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!fn()) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const source = () => document.querySelector('#v-files .fyaml pre')?.textContent || '';
  let result = 'passed';
  try {
    await until(() => id('connection-options'), 'no connection screen');
    const ticket = await (await fetch('/fixture/ticket',{method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'overview'}).toString();
    await until(() => !id('connection') && id('repo-metadata'), 'checkout did not load');
    document.querySelector('#rail button[data-view="files"]').click();
    await until(() => document.querySelector('textarea[aria-label="items"]'), 'array field missing');
    const field = () => document.querySelector('[data-p=".agentflow/config.yml:items"]');
    const enter = value => { const input = field().querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,value); input.dispatchEvent(new Event('input',{bubbles:true})); };
    const stage = () => [...field().querySelectorAll('button')].find(button => button.textContent === 'Stage value').click();
    enter('['); await new Promise(r => setTimeout(r, 0)); stage(); await until(() => field().querySelector('[role="alert"]'), 'invalid JSON was not explained');
    enter('["a","b"]'); await new Promise(r => setTimeout(r, 0)); stage();
    await until(() => source().includes('"b"') && !id('undo').disabled, 'array change did not stage');
    id('undo').click(); await until(() => !source().includes('"b"') && !id('redo').disabled, 'undo did not restore the source');
    id('redo').click(); await until(() => source().includes('"b"'), 'redo did not restore the draft');
    // The configuration policy shows on the field: a locked value cannot be edited, an allow list
    // replaces the schema's choices, and a list says what it accepts.
    const at = name => document.querySelector('[data-p=".agentflow/config.yml:' + name + '"]');
    const rule = name => document.querySelector('[data-rule="' + name + '"]')?.textContent || '';
    check(rule('tier') === 'This value is locked by its configuration policy.', 'a locked value does not say so: ' + rule('tier'));
    const locked = [...at('tier').querySelectorAll('input, textarea, select')];
    check(locked.length > 0 && locked.every(control => control.disabled), 'a locked value can be edited');
    const options = [...at('mode').querySelectorAll('select option')].map(option => option.value).filter(Boolean);
    check(options.join(',') === 'fast,safe', 'the allow list does not limit the choices: ' + options.join(','));
    check(rule('mode') === 'The value must match ^[a-z]+$', 'the pattern of a value is not shown: ' + rule('mode'));
    check(rule('keep') === 'Entries can be added to this list, not removed. Allowed values: a, b.', 'an append-only list does not say what it accepts: ' + rule('keep'));
    check(!rule('name') && !rule('items'), 'a value without a policy shows one');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
