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
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result',{method:'POST',body:String(result).slice(0,4000)});
})();
