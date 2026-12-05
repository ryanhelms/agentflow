"use strict";
(async () => {
  const id = name => document.getElementById(name);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (fn, message) => { const end = Date.now() + 8000; while (!fn()) { check(Date.now() < end, message); await new Promise(r => setTimeout(r, 20)); } };
  const page = () => id('v-files');
  let result = 'passed';
  try {
    await until(() => id('connection-options'), 'no connection screen');
    const ticket = await (await fetch('/fixture/ticket', {method:'POST'})).text();
    location.hash = new URLSearchParams({launch:ticket,screen:'overview'}).toString();
    await until(() => !id('connection') && id('repo-metadata'), 'checkout did not load');
    document.querySelector('#rail button[data-view="files"]').click();
    await until(() => page()?.textContent.includes('No configuration files are available'), 'empty state missing');
    await fetch('/fixture/config?mode=error', {method:'POST'}); id('refresh').click();
    await until(() => page()?.textContent.includes('did not provide its configuration files'), 'error state missing');
    await until(() => !id('refresh').disabled, 'resync did not finish');
    await fetch('/fixture/config?mode=loaded', {method:'POST'}); id('refresh').click();
    await until(() => page()?.querySelector('.fyaml pre')?.textContent === 'defaults: {}\n', 'loaded state missing');
    check(page().textContent.includes('read-only'), 'read-only state missing');
  } catch (error) { result = error.stack || error.message; }
  await fetch('/result', {method:'POST',body:String(result).slice(0,4000)});
})();
