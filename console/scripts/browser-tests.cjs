// Browser tests for the console on example data: run in Chromium with real clicks. Each test acts
// on the page and reads the result back from the page and the SDK.
//
//   npm test
//   npm run build:demo && node scripts/browser-tests.cjs [dist] [shots-folder]
//
// The demo build is served from a local address, as the daemon serves the embedded build.
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');

const DIR = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist'));
const SHOTS = process.argv[3] || null;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
// the same policy the daemon sends, so a build that needs more than it allows fails here
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html');
    const file = path.join(DIR, rel);
    // a browser asks for this on its own; the daemon has none either, and it is not the console's request
    if (rel === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (!file.startsWith(DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// read state from the SDK inside the page
const S = (p, fn) => p.evaluate(fn);
const cfgVal = (p, k) => p.evaluate((k) => window.__sdk.use('config').model().get(k), k);
const changes = (p) => p.evaluate(() => window.__sdk.use('config').model().changes().length);
const bad = (p) => p.evaluate(() => window.__sdk.use('config').diags().filter((d) => d.lvl === 'bad').length);
const con = (p) => p.evaluate(() => { const s = window.__sdk.use('console').store.get(); return { view: s.view, sel: s.sel, ro: s.ro, focus: s.focus, right: s.right, bottom: s.bottom, mode: s.mode, dialog: s.dialog && s.dialog.id }; });
const fits = (p) => p.evaluate(() => { const d = document.documentElement; return d.scrollWidth <= innerWidth && d.scrollHeight <= innerHeight; });
const vis = (p, sel) => p.locator(sel).filter({ visible: true });
// the assistant chat: open its panel, start a new chat, send a message and wait for the end of the turn
const openChat = async (p) => { await p.locator('body').click({ position: { x: 5, y: 300 }, timeout: 2000 }).catch(() => {}); await p.keyboard.press('Escape'); await p.keyboard.press('a'); await p.locator('#chatin').waitFor({ timeout: 5000 }); await wait(400); };
const newChat = async (p) => { const b = p.locator('#chat button[aria-label="New chat"]'); if (await b.isEnabled()) { await b.click(); await wait(300); } };
const ask = async (p, text) => {
  await p.fill('#chatin', text); await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.getElementById('chatin').disabled, null, { timeout: 3000 }).catch(() => {});
  // the turn ended and everything that arrived is shown
  await p.waitForFunction(() => !document.getElementById('chatin').disabled && !document.querySelector('#chat .as-caret') && !!document.querySelector('#chat .as-msg-acts'), null, { timeout: 15000 });
};

const T = {
  load: ['Page loads: 8 steps, 8 providers, nothing scrolls', async () => {}, async (p) => {
    const n = await vis(p, '.node').count(), s = await vis(p, '.sock').count();
    return (n === 8 && s === 8 && await fits(p)) || `steps ${n}, providers ${s}, fits ${await fits(p)}`;
  }],
  select: ['Select the Commit step: the inspector shows its settings', async (p) => { await p.click('.node[data-id="commit"]'); await wait(600); }, async (p) => {
    const t = await p.textContent('#rbody .ih h2'), f = await p.locator('#rbody .af-field').count();
    const box = await p.locator('.node[data-id="commit"]').boundingBox();
    const ff = await p.evaluate(() => getComputedStyle(document.querySelector('.node[data-id="commit"] .ti')).fontFamily);
    return (t === 'Commit' && f > 2 && /DM Sans/.test(ff)) || `inspector "${t}", fields ${f}, node ${box && Math.round(box.width)}x${box && Math.round(box.height)}, font ${ff}`;
  }],
  edit: ['Raise the subject length: node, change list and Save count follow', async (p) => { await p.click('#rbody button[aria-label="Increase Subject length"]'); await wait(600); }, async (p) => {
    const v = await cfgVal(p, 'commit/subject_max'), sb = await p.textContent('.node[data-id="commit"] .sb'), n = await changes(p), sc = (await p.textContent('#save')).replace(/\D/g, '');
    return (v === 73 && sb.includes('73') && n === 1 && sc === '1') || `value ${v}, node "${sb}", changes ${n}, save count ${sc}`;
  }],
  undo: ['Undo puts the saved value back', async (p) => { await p.click('#undo'); await wait(600); }, async (p) => {
    const v = await cfgVal(p, 'commit/subject_max'), n = await changes(p);
    return (v === 72 && n === 0) || `value ${v}, changes ${n}`;
  }],
  trunk: ['Switch the strategy to trunk: the lanes redraw', async (p) => {
    await p.click('.pane, .react-flow__pane', { position: { x: 30, y: 30 } }).catch(() => {});
    // nothing selected: the inspector shows the flow
    await S(p, () => { const c = window.__sdk.use('console'); c.select({}); c.openDock({ side: 'right', tab: 'inspector' }); });
    await wait(400);
    await p.selectOption('#rbody select[aria-label="Branching strategy"]', 'trunk'); await wait(1400);
  }, async (p) => {
    const l = await p.$$eval('.lanelab b', (x) => x.map((e) => e.textContent));
    return ((await cfgVal(p, '@releases/strategy')) === 'trunk' && l.includes('main') && !l.includes('develop')) || 'lanes: ' + l.join(', ');
  }],
  gitflow: ['Undo brings GitFlow back with its lanes', async (p) => { await p.click('#undo'); await wait(1400); }, async (p) => {
    const l = await p.$$eval('.lanelab b', (x) => x.map((e) => e.textContent));
    return ((await cfgVal(p, '@releases/strategy')) === 'gitflow' && l.includes('develop') && l.includes('release/*')) || 'lanes: ' + l.join(', ');
  }],
  drag: ['Drag Merge onto main: work now merges into main', async (p) => {
    await wait(900);
    const m = await p.locator('.node[data-id="merge"]').boundingBox();
    const lab = await p.locator('.lanelab', { has: p.locator('b', { hasText: /^main$/ }) }).first().boundingBox();
    const sx = m.x + m.width / 2, sy = m.y + m.height / 2, ty = lab.y + lab.height / 2 + 8;
    await p.mouse.move(sx, sy); await p.mouse.down();
    for (let i = 1; i <= 24; i++) { await p.mouse.move(sx, sy + (ty - sy) * i / 24); await wait(16); }
    await wait(250); await p.mouse.up(); await wait(1300);
  }, async (p) => {
    const r = await S(p, () => { const m = window.__sdk.use('config').model(); return [m.baseBranch().name, m.defaultBranch().name]; });
    return r[0] === r[1] || `work still merges into ${r[0]}`;
  }, async (p) => { await p.click('#undo'); await wait(1200); }],
  jira: ['Switch Tasks to Jira: a missing required field blocks the save', async (p) => {
    await p.click('.sock[data-id="task_management"]'); await wait(600);
    await p.click('#rbody .radio button:has-text("Jira")'); await wait(900);
  }, async (p) => {
    const pv = await S(p, () => window.__sdk.use('config').model().prov('task_management')), b = await bad(p), st = await p.textContent('#stchk');
    return (pv === 'jira' && b === 1 && /blocking/.test(st)) || `provider ${pv}, blocking ${b}, status "${st}"`;
  }],
  site: ['Fill in the Jira site: the blocking check clears', async (p) => {
    const f = p.locator('#rbody input[aria-label="Site"]'); await f.click(); await f.pressSequentially('https://acme.atlassian.net', { delay: 10 }); await wait(500);
  }, async (p) => { const b = await bad(p); return b === 0 || `blocking ${b}`; }],
  dry: ['Walk one task through the draft settings', async (p) => { await p.click('.hud.tl .walkbtn'); await wait(5200); }, async (p) => {
    const n = await p.locator('.simcard li').count(), w = await S(p, () => !!window.__sdk.use('console').store.get().walk);
    return (w && n > 0) || `walking ${w}, facts ${n}`;
  }, async (p) => { await p.keyboard.press('Escape'); await wait(500); }],
  search: ['Search finds a provider by name: "slack"', async (p) => {
    await p.click('#find'); await wait(300); await p.keyboard.type('slack', { delay: 30 }); await wait(300); await p.keyboard.press('Enter'); await wait(800);
  }, async (p) => { const c = await con(p); return (c.sel && c.sel.kind === 'role' && c.sel.id === 'notifications') || 'selection ' + JSON.stringify(c.sel); }],
  save: ['Review and save: grouped by file, then a draft pull request', async (p) => {
    await p.click('#save'); await wait(900);
    const cb = p.locator('.modal input[type=checkbox]'); if (await cb.count() && !(await cb.isChecked())) await cb.click();
    await p.locator('.modal .modal-foot .btn-primary').click();
    await p.locator('.modal .modal-foot .btn-primary:has-text("Done")').waitFor({ timeout: 9000 }); await wait(500);
  }, async (p) => {
    const t = await p.textContent('.modal'), n = await changes(p);
    return (/Draft pull request #\d+ is open/.test(t) && n === 0) || `changes left ${n}`;
  }, async (p) => { await p.click('.modal .modal-foot .btn-primary:has-text("Done")'); await wait(500); }],
  history: ['History lists the new version', async (p) => { await p.click('#btabs .tab[data-id="history"]'); await wait(600); }, async (p) => {
    return /Just now, you/.test(await p.textContent('#bbody')) || 'no new history row';
  }],
  cidry: ['Pipeline: a static CI dry run checks every job', async (p) => {
    await p.click('#rail button[data-view="pipeline"]'); await wait(700);
    await p.click('#v-pipeline .ph .btn:has-text("Dry run")');
    await wait(4200);
  }, async (p) => { const d = await p.$$eval('#v-pipeline .job .du', (x) => x.map((e) => e.textContent)); return d.filter((x) => x === 'valid').length >= 4 || 'job results: ' + d.join(' | '); }],
  job: ['Select a pipeline job: the card keeps its shape', async (p) => { await p.click('#v-pipeline .job[data-name="build"]'); await wait(800); }, async (p) => {
    const c = await con(p), r = await p.locator('#v-pipeline .job[data-name="build"]').boundingBox();
    const inside = await p.$eval('#v-pipeline .job[data-name="build"]', (e) => { const R = e.getBoundingClientRect(); return [...e.children].every((k) => { const q = k.getBoundingClientRect(); return q.bottom <= R.bottom + 1 && q.right <= R.right + 1; }); });
    const sel = await p.$eval('#v-pipeline .job[data-name="build"]', (e) => e.classList.contains('sel'));
    return (c.sel && c.sel.kind === 'job' && sel && r.width < 200 && r.height > 70 && inside) || `card ${Math.round(r.width)}x${Math.round(r.height)}, inside ${inside}, sel ${sel}`;
  }],
  conflicts: ['Resolve two CI conflicts in the modal', async (p) => {
    await p.click('#v-pipeline .ph .chip'); await wait(1200);
    await p.locator('.cf3 button:has-text("GitHub")').nth(1).click(); await wait(900);
    await p.locator('.cf3 button:has-text("Merged")').nth(1).click(); await wait(600);
    await p.locator('.modal .modal-foot .btn-primary').click(); await wait(800);
  }, async (p) => {
    const n = await S(p, () => window.__sdk.use('config').store.get().conflicts.length), t = await p.textContent('#v-pipeline .ph');
    return (n === 0 && /Save writes ci\.yml/.test(t)) || `conflicts left ${n}, header "${t}"`;
  }],
  files: ['Files: releases.yml has the same form and a live YAML view', async (p) => {
    await p.click('#rail button[data-view="files"]'); await wait(700);
    await p.click('.flist button:has-text("releases.yml")'); await wait(800);
  }, async (p) => {
    const f = await p.locator('#v-files .fform .af-field').count(), y = await p.textContent('#v-files .fyaml pre');
    return (f > 3 && /strategy/.test(y)) || `fields ${f}, YAML ${y.length} characters`;
  }],
  plugin: ['Plugins: turning on ci-cost asks first, then adds a Cost lens', async (p) => {
    await p.click('#rail button[data-view="plugins"]'); await wait(700);
    await p.click('button[role="switch"][aria-label="Turn ci-cost on or off"]'); await wait(700);
    if (await p.locator('.modal .modal-foot .btn-primary').count()) await p.locator('.modal .modal-foot .btn-primary').click();
    await wait(700);
    await p.click('#rail button[data-view="flow"]'); await wait(800);
    await p.click('.hud.tl .segc button:has-text("Cost")'); await wait(800);
  }, async (p) => {
    const on = await S(p, () => window.__sdk.has('plugin:ci-cost')), s = await p.$$eval('.node .sb', (x) => x.map((e) => e.textContent));
    return (on && s.some((x) => /CI min/.test(x))) || `on ${on}, node lines: ${s.join(' | ')}`;
  }],
  install: ['Marketplace: install checks hash and attestation, plugin starts off', async (p) => {
    await p.click('#rail button[data-view="plugins"]'); await wait(600);
    await p.click('#v-plugins .segc button:has-text("Marketplace")'); await wait(500);
    await p.locator('#v-plugins tbody tr button:has-text("Install")').first().click(); await wait(600);
    await p.locator('.modal .modal-foot .btn-primary').click(); await wait(2600);
  }, async (p) => {
    const r = await S(p, () => { const l = window.__sdk.use('plugins').installedList(); const x = l[l.length - 1]; return [l.length, x.id, x.on, window.__sdk.has('plugin:' + x.id)]; });
    return (r[0] === 4 && !r[2] && !r[3]) || `installed ${r[0]}, last ${r[1]} on ${r[2]} running ${r[3]}`;
  }],
  focus: ['Focus mode gives the whole screen to the editor', async (p) => {
    await p.click('#rail button[data-view="flow"]'); await wait(600);
    await p.click('.hud.tl .segc button:has-text("Rules")'); await wait(300);
    await p.click('#status button[aria-label="Focus mode"]'); await wait(1200);
  }, async (p) => {
    const c = await p.locator('#v-flow').boundingBox(), vp = p.viewportSize(), f = (await con(p)).focus;
    return (f && c.width >= vp.width - 2 && c.height >= vp.height - 2) || `canvas ${Math.round(c.width)}x${Math.round(c.height)} of ${vp.width}x${vp.height}`;
  }, async (p) => { await p.keyboard.press('Escape'); await wait(900); }],
  theme: ['Switch the theme: same layout, nothing scrolls', async (p) => {
    p._bg = await p.evaluate(() => getComputedStyle(document.querySelector('.af-app')).backgroundColor);
    await p.click('#rail button[aria-label="Switch light and dark"]'); await wait(1000);
  }, async (p) => {
    const bg = await p.evaluate(() => getComputedStyle(document.querySelector('.af-app')).backgroundColor);
    return (bg !== p._bg && await fits(p)) || `background ${p._bg} then ${bg}`;
  }, async (p) => { await p.click('#rail button[aria-label="Switch light and dark"]'); await wait(500); }],
  sdkParts: ['SDK: turn the gateway part off and on; the SDK stops and starts it', async (p) => {
    await p.click('#rail button[data-view="sdk"]'); await wait(600);
    await p.click('button[role="switch"][aria-label="Turn gateway on or off"]'); await wait(600);
    p._off = await S(p, () => window.__sdk.has('gateway'));
    await p.click('button[role="switch"][aria-label="Turn gateway on or off"]'); await wait(600);
  }, async (p) => {
    const back = await S(p, () => window.__sdk.has('gateway'));
    return (p._off === false && back === true) || `gateway running while off ${p._off}, after on ${back}`;
  }],
  creator: ['Plugin creator: try a plugin live, its panel and its event work', async (p) => {
    await p.click('#v-sdk .ph .segc button:has-text("Plugin creator")'); await wait(500);
    await p.click('#v-sdk .cout .btn:has-text("Try it here")'); await wait(800);
    await p.click('#v-sdk .trybox .btn:has-text("Send")'); await wait(500);
  }, async (p) => {
    const r = await S(p, () => { const s = window.__sdk; const run = s.has('plugin:deploy-notes'); const tabs = [...document.querySelectorAll('#btabs .tab')].map((t) => t.dataset.id); const seen = s.catalog.lastSeen('plugin.deploy-notes.note.written'); return [run, tabs.includes('deploy-notes'), seen ? seen.count : 0]; });
    return (r[0] && r[1] && r[2] >= 1) || `running ${r[0]}, panel ${r[1]}, events seen ${r[2]}`;
  }],
  reach: ['SDK connections: network access asks first, then a network token can be made', async (p) => {
    await p.click('#rail button[data-view="sdk"]').catch(() => {}); await S(p, () => window.__sdk.use('console').go({ view: 'sdk' })); await wait(400);
    await p.click('#v-sdk .ph button:has-text("Connections")'); await wait(400);
    await p.click('#v-sdk button[aria-label="Turn network access on or off"]'); await wait(300);
    const asked = await p.locator('#v-sdk [aria-label="Confirm network access"]').count();
    await p.click('#v-sdk button:has-text("Turn on network access")'); await wait(400);
    await p.fill('#v-sdk input[aria-label="App name"]', 'Grafana');
    await p.click('#v-sdk .newtok button:has-text("Network")');
    await p.click('#v-sdk .newtok button:has-text("Create token")'); await wait(400);
    await p.evaluate((n) => { window.__asked = n; }, asked);
  }, async (p) => {
    const g = await S(p, () => window.__sdk.use('gateway').store.get()), asked = await S(p, () => window.__asked);
    const tok = g.tokens.find((k) => k.name === 'Grafana'), dash = g.clients.find((c) => c.id === 'dash');
    return (asked === 1 && g.network.on && tok && tok.where === 'network' && dash.connected && await fits(p)) || `asked ${asked}, network ${g.network.on}, token ${tok && tok.where}, dashboard ${dash.connected}`;
  }],
  screen: ['Screen events: a public one leaves only when subscribed; a private one never', async (p) => {
    await p.click('#v-sdk .ph button:has-text("Screen events")'); await wait(400);
    await p.click('#v-sdk tr[data-event="diagram.pane.clicked"] button:has-text("Subscribe ci-cost")'); await wait(300);
  }, async (p) => {
    const pane = await p.textContent('#v-sdk tr[data-event="diagram.pane.clicked"] td:nth-child(3)');
    const theme = await p.textContent('#v-sdk tr[data-event="ui.theme.changed"] td:nth-child(3)');
    const btn = await p.locator('#v-sdk tr[data-event="ui.theme.changed"] button').count();
    return (/^yes/.test(pane) && /^no/.test(theme) && btn === 0) || `pane "${pane}", theme "${theme}", theme buttons ${btn}`;
  }],
  packages: ['Packages: npm, Go module and release files, one version', async (p) => {
    await p.click('#v-sdk .ph button:has-text("Packages")'); await wait(300);
  }, async (p) => {
    const ids = await p.$$eval('#v-sdk .pkg', (x) => x.map((e) => e.dataset.pkg));
    return (ids.join(',') === 'npm,go,release' && await fits(p)) || 'packages ' + ids.join(',');
  }],
  components: ['Components page lists all five levels', async (p) => { await p.click('#rail button[data-view="components"]'); await wait(600); }, async (p) => {
    const t = await p.textContent('#v-components .ph');
    return ['Atoms', 'Molecules', 'Organisms', 'Templates', 'Pages'].every((x) => t.includes(x)) || `header "${t}"`;
  }],
  draft: ['Draft with AI: read what would be sent, send, the example draft is ready', async (p) => {
    await p.click('#rail button[data-view="ai"]'); await wait(600);
    await p.click('.ai-draft-open[data-feature="commit"]');
    await p.fill('#ai-draft-hint', 'keep it short');
    await p.click('#ai-draft-prepare');
    // Send answers only after it has stood still: bring it into view first, and let the page see where it is now
    await p.locator('#ai-draft-send').scrollIntoViewIfNeeded(); await wait(1300);
    await p.waitForFunction(() => { const send = document.getElementById('ai-draft-send'); return send && !send.hidden && !send.hasAttribute('aria-disabled'); }, null, { timeout: 5000 });
    await p.click('#ai-draft-send');
    await p.waitForFunction(() => document.querySelector('#ai-draft-item-body .ai-draft-own') && document.querySelector('#ai-draft-item-body .ai-draft-candidate'), null, { timeout: 6000 });
  }, async (p) => {
    const r = await p.evaluate(() => ({ rows: document.querySelectorAll('#ai-draft-list .ai-row').length, own: document.querySelector('#ai-draft-item-body .ai-draft-own')?.textContent, closed: document.getElementById('ai-draft-confirm').hidden,
      current: document.querySelector('#ai-draft-list .ai-row')?.getAttribute('aria-current'), focus: document.activeElement?.id }));
    return (r.rows === 3 && r.own === 'keep it short' && r.closed && r.current === 'true') || JSON.stringify(r);
  }],
  // The assistant runs on the demo daemon's scripted AG-UI stream (src/console/live/assistant.ts).
  chatOpen: ['Assistant: A opens the chat; it starts empty; its log is a live region', async (p) => {
    // Best effort, as before; a short wait because the swallowed default timeout was 30 s of every CI run.
    await p.locator('body').click({ position: { x: 5, y: 300 }, timeout: 2000 }).catch(() => {});
    await p.keyboard.press('Escape'); await p.keyboard.press('a'); await wait(600);
  }, async (p) => {
    const r = await p.evaluate(() => ({
      tab: document.querySelector('#rtabs .tab[data-id="assistant"]')?.getAttribute('aria-selected'),
      rail: document.getElementById('railchat')?.getAttribute('aria-pressed'),
      empty: !!document.querySelector('#chat .as-empty'),
      live: [...document.querySelectorAll('#chat [role="log"], #chat [role="status"]')].map((e) => e.getAttribute('aria-live')),
      focus: document.activeElement?.id,
      ctx: document.getElementById('chatctx')?.textContent,
    }));
    return (r.tab === 'true' && r.rail === 'true' && r.empty && r.live.length >= 2 && r.live.every((x) => x === 'polite') && r.focus === 'chatin'
      && r.ctx === 'Claude Agent in your main checkout, branch develop. It asks before changing files or running commands.') || JSON.stringify(r);
  }],
  // A restored (pinned) panel mounts without the person opening it: it must not take focus, or the single keys type into it.
  chatRestore: ['Assistant: a panel that mounts on its own leaves focus alone; key b still toggles the bottom dock', async (p) => {
    await S(p, () => { const c = window.__sdk.use('console'); if (!c.store.get().right.pin) c.pin({ side: 'right' }); c.openDock({ side: 'right', tab: 'assistant' }); });
    await wait(400);
    await p.reload(); await wait(1600);
    p._before = await S(p, () => { const s = window.__sdk.use('console').store.get(); return { focus: document.activeElement?.id, tab: s.right.tab, open: s.right.open, pin: s.right.pin, bottom: s.bottom.open }; });
    await p.keyboard.press('b'); await wait(300);
  }, async (p) => {
    const after = await S(p, () => ({ draft: document.getElementById('chatin')?.value, bottom: window.__sdk.use('console').store.get().bottom.open }));
    return (p._before.tab === 'assistant' && p._before.pin && p._before.focus !== 'chatin' && after.draft === '' && after.bottom !== p._before.bottom) || JSON.stringify({ before: p._before, after });
  }, async (p) => { await S(p, () => { const c = window.__sdk.use('console'); if (c.store.get().bottom.open) c.toggleDock({ side: 'bottom' }); }); }],
  chatSend: ['Assistant: the first message starts the session with no card; the answer streams in as text', async (p) => {
    await p.fill('#chatin', 'What does this repository do?\n<b>never markup</b>');
    await p.keyboard.press('Enter');
    // the plan is a checklist while the turn runs, then folds to its count
    await p.locator('#chat .as-plan li').first().waitFor({ timeout: 5000 });
    p._plan = await p.locator('#chat .as-plan li').count();
    p._asked = await p.evaluate(() => {
      const c = window.__sdk.use('daemon').assistantCalls().filter((x) => x.mode === 'run').at(-1), st = window.__sdk.use('assistant').store.get();
      return { url: c.url, auth: c.headers.authorization, marker: c.headers['x-agentflow-request'], same: c.threadId === st.thread, prompt: c.prompt,
        cards: document.querySelectorAll('#chat .as-card').length, bold: document.querySelectorAll('#chat b').length };
    });
    await p.waitForFunction(() => /delivery loop/.test(document.querySelector('#chat .as-agent')?.textContent || '') && !document.getElementById('chatin').disabled, null, { timeout: 8000 });
  }, async (p) => {
    const a = p._asked;
    const r = await p.evaluate(() => ({
      text: [...document.querySelectorAll('#chat .as-agent')].map((e) => e.innerText).join('|'),
      think: document.querySelector('#chat details.as-think')?.open, plan: document.querySelector('#chat .as-plan.folded')?.textContent,
      confirms: window.__sdk.use('daemon').assistantPosts().filter((x) => /confirm/.test(x.path)).length, cards: document.querySelectorAll('#chat .as-card').length,
      ctx: document.getElementById('chatctx')?.textContent,
    }));
    const asked = /\/api\/assistant\/run$/.test(a.url) && a.auth === 'Bearer example-session' && a.marker === 'console' && a.same && /<b>never markup<\/b>$/.test(a.prompt) && a.cards === 0 && a.bold === 0;
    const ok = asked && /loop for a repository\.\nIt checks/.test(r.text) && r.think === false && p._plan === 2 && /2 of 2 done/.test(r.plan) && r.confirms === 0 && r.cards === 0 && /branch develop/.test(r.ctx);
    return ok || JSON.stringify({ a, r, plan: p._plan });
  }],
  chatTool: ['Assistant: a tool call row opens to its input and result', async (p) => { await p.click('#chat .as-tool-hd'); await wait(300); }, async (p) => {
    const r = await p.evaluate(() => ({ exp: document.querySelector('#chat .as-tool-hd').getAttribute('aria-expanded'), name: document.querySelector('#chat .as-tool-name').textContent,
      st: document.querySelector('#chat .as-tool-st').textContent, body: document.querySelector('#chat .as-tool-body')?.innerText || '' }));
    return (r.exp === 'true' && r.name === 'Read' && r.st === 'Done' && /"path": "README.md"/.test(r.body) && /# agentflow/.test(r.body)) || JSON.stringify(r);
  }],
  chatAsk: ['Assistant: a permission card offers the agent\'s options; the answer goes back', async (p) => {
    await p.fill('#chatin', 'Please write a note'); await p.keyboard.press('Enter');
    await p.locator('#chat .as-ask button').first().waitFor({ timeout: 5000 });
    p._opts = await p.$$eval('#chat .as-ask button', (b) => b.map((x) => x.textContent));
    await p.click('#chat .as-ask button:has-text("Allow once")');
    await p.waitForFunction(() => /NOTES\.md has the new line/.test(document.querySelector('#chat .as-log').textContent) && !document.getElementById('chatin').disabled, null, { timeout: 6000 });
  }, async (p) => {
    const r = await p.evaluate(() => ({ ans: window.__sdk.use('daemon').assistantPosts().find((x) => x.path === 'api/assistant/answer'), chose: document.querySelector('#chat .as-ask .as-done')?.textContent }));
    return (p._opts.join(',') === 'Allow once,Reject' && r.ans && r.ans.body.askId === 'ask_2' && r.ans.body.option === 'allow_once' && /Allow once/.test(r.chose)) || JSON.stringify({ opts: p._opts, ...r });
  }],
  chatStop: ['Assistant: Stop cancels the turn and gives the field back', async (p) => {
    await p.fill('#chatin', 'Tell me something slow'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => document.querySelectorAll('#chat .as-agent.caret').length === 1 && document.querySelector('#chat .as-agent.caret').textContent.length > 40, null, { timeout: 6000 });
    await p.click('#chat .as-stop');
    await p.waitForFunction(() => !document.getElementById('chatin').disabled, null, { timeout: 5000 });
  }, async (p) => {
    const r = await p.evaluate(() => ({ cancel: window.__sdk.use('daemon').assistantPosts().filter((x) => x.path === 'api/assistant/cancel').length, note: document.querySelector('#chat .as-problem')?.textContent,
      quiet: document.querySelector('#chat .as-problem')?.classList.contains('quiet'), caret: document.querySelectorAll('#chat .caret').length, focus: document.activeElement?.id }));
    return (r.cancel === 1 && /Stopped/.test(r.note) && r.quiet && r.caret === 0 && r.focus === 'chatin') || JSON.stringify(r);
  }],
  chatError: ['Assistant: a run error shows its message and the fix', async (p) => {
    await p.click('#chat button[aria-label="New chat"]'); await wait(300);
    await p.fill('#chatin', 'Is the harness not ready?'); await p.keyboard.press('Enter');
    await p.locator('#chat .as-problem.bad').waitFor({ timeout: 5000 });
  }, async (p) => {
    const r = await p.evaluate(() => ({ role: document.querySelector('#chat .as-problem').getAttribute('role'), text: document.querySelector('#chat .as-problem').textContent,
      fix: document.querySelector('#chat .as-fix')?.textContent, state: document.querySelector('#chat .as-state').textContent, rows: document.querySelectorAll('#chat .as-msg').length }));
    return (r.role === 'alert' && /not installed/.test(r.text) && r.fix === 'agentflow harness install claude-acp' && /error/.test(r.state) && r.rows === 1) || JSON.stringify(r);
  }],
  // A stream that is lost goes back to the last cursor and attaches again: the text is neither cut nor repeated.
  chatReattach: ['Assistant: a lost stream attaches again with its cursor; the text is whole, once', async (p) => {
    await p.click('#chat button[aria-label="New chat"]'); await wait(300);
    await p.fill('#chatin', 'What does this repository do?'); await p.keyboard.press('Enter');
    await p.locator('#chat .as-plan li').first().waitFor({ timeout: 5000 });
    await S(p, () => window.__sdk.use('daemon').assistantDrop());
    await p.waitForFunction(() => /Ask me about any part of it/.test(document.querySelector('#chat .as-log').textContent) && !document.getElementById('chatin').disabled, null, { timeout: 10000 });
  }, async (p) => {
    const r = await p.evaluate(() => ({
      agent: [...document.querySelectorAll('#chat .as-agent')].map((e) => e.innerText),
      users: [...document.querySelectorAll('#chat .as-user')].map((e) => e.innerText),
      attach: window.__sdk.use('daemon').assistantCalls().filter((x) => x.mode === 'attach').map((x) => x.since),
      problem: !!document.querySelector('#chat .as-problem'),
    }));
    const once = r.agent.length === 1 && (r.agent[0].match(/delivery loop/g) || []).length === 1 && (r.agent[0].match(/Ask me about any part/g) || []).length === 1;
    return (once && r.users.length === 1 && r.attach.length >= 1 && r.attach.at(-1) > 0 && !r.problem) || JSON.stringify(r);
  }],
  chatTheme: ['Assistant: light and dark both fit the panel', async (p) => {
    await p.click('#rail button[aria-label="Switch light and dark"]'); await wait(600);
  }, async (p) => {
    const r = await p.evaluate(() => { const c = document.getElementById('chat'), d = document.getElementById('dockr'); const R = c.getBoundingClientRect(), D = d.getBoundingClientRect();
      return { theme: document.querySelector('.af-app').dataset.theme, inside: R.right <= D.right + 1 && R.bottom <= D.bottom + 1, wide: c.scrollWidth <= c.clientWidth }; });
    return (r.theme === 'light' && r.inside && r.wide && await fits(p)) || JSON.stringify(r);
  }, async (p) => { await p.click('#rail button[aria-label="Switch light and dark"]'); await wait(400); }],
  chatPolicy: ['Assistant: a whole chat stays inside the daemon\'s Content-Security-Policy', async () => {}, async (p) => {
    const v = await S(p, () => window.__violations || []);
    return v.length === 0 || 'violations: ' + v.join(' | ');
  }],
  // The chat view (docs/design/ui/assistant.md, "The chat view"): pace, markdown, following the stream. The pure
  // logic (the parser and the pacer) is offered by the demo build as window.__chatText.
  chatParser: ['Chat: the markdown parser returns text and safe links only, and never fails', async () => {}, async (p) => {
    const r = await p.evaluate(() => {
      const { parseMarkdown: md, safeHref, plainText } = window.__chatText;
      const bad = [];
      const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(name + ': ' + JSON.stringify(got)); };
      const kinds = (text, o) => md(text, o).map((b) => b.t).join(',');
      const inl = (text, o) => { const b = md(text, o)[0]; return b && b.c ? b.c.map((n) => n.t + (n.v !== undefined ? ':' + n.v : n.href ? ':' + n.href : '')).join('|') : ''; };
      const links = (nodes, out = []) => { for (const n of nodes || []) { if (n.t === 'link') out.push(n.href); links(n.c, out); links(n.items && n.items.flatMap((i) => i.c), out); } return out; };
      eq('blocks', kinds('# T\n\ntext\n\n- a\n- b\n\n1. c\n\n> q\n\n```js\nx\n```\n\n---\n\n| a | b |\n|---|---|\n| 1 | 2 |'), 'h,p,list,list,quote,code,hr,table');
      eq('inline', inl('a **b** *c* _d_ ~~e~~ `f`'), 'text:a |strong|text: |em|text: |em|text: |del|text: |code:f');
      eq('literal marks', inl('2 * 3 * 4 and snake_case_name and a ** b'), 'text:2 * 3 * 4 and snake_case_name and a ** b');
      eq('escape', inl('\\*not em\\*'), 'text:*not em*');
      eq('html is text', md('<script>alert(1)</script>'), [{ t: 'p', c: [{ t: 'text', v: '<script>alert(1)</script>' }] }]);
      eq('html block is text', kinds('<div onclick="x()">\n<img src=x onerror=alert(1)>\n</div>'), 'p');
      eq('script link', links(md('[x](javascript:alert(1)) [y](data:text/html,x) [z](/rel) ![i](javascript:x) <javascript:alert(1)>')), []);
      eq('script link text', plainText(md('[x](javascript:alert(1))')), '[x](javascript:alert(1))');
      eq('links', links(md('[a](https://a.example/x_(y)) <https://b.example> http://c.example/p. [m](mailto:a@b.example) (https://d.example/q)')),
        ['https://a.example/x_(y)', 'https://b.example/', 'http://c.example/p', 'mailto:a@b.example', 'https://d.example/q']);
      for (const ok of ['https://a.example/c', 'http://a.example', 'mailto:a@b.example', 'HTTPS://A.example']) if (!safeHref(ok)) bad.push('refused ' + ok);
      for (const no of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '/rel', '//evil.example', 'evil.example', 'https://a@evil.example', 'https://a:b@evil.example', 'https://exa‮mple.com', 'blob:https://a.example/1', ''])
        if (safeHref(no)) bad.push('allowed ' + JSON.stringify(no));
      eq('fence', md('```c++ title\nint a;\n  b\n```'), [{ t: 'code', lang: 'c++', v: 'int a;\n  b', open: false }]);
      eq('open fence', md('```\n<b>x</b>'), [{ t: 'code', lang: '', v: '<b>x</b>', open: true }]);
      eq('fence language', md('```<script>\nx\n```')[0].lang, '');
      const list = md('3. a\n   - b\n   - c\n4. d')[0];
      eq('ordered', [list.ordered, list.start, list.items.length, list.items[0].c.map((b) => b.t).join(), list.items[0].c[1].items.length], [true, 3, 2, 'p,list', 2]);
      eq('tasks', md('- [x] a\n- [ ] b\n- c')[0].items.map((i) => i.task), [true, false, null]);
      const table = md('| a | b | c |\n| :-- | :-: | --: |\n| 1 | `x|y` | 3 |\n| 4 |')[0];
      eq('table', [table.align, table.head.length, table.rows.length, table.rows[0][1][0], table.rows[1].length], [['left', 'center', 'right'], 3, 2, { t: 'code', v: 'x|y' }, 3]);
      eq('table after text', kinds('Here:\n| a | b |\n|---|---|\n| 1 | 2 |'), 'p,table');
      eq('line break', inl('a  \nb'), 'text:a|br|text:b');
      // while a message streams, a span that is not closed yet is drawn closed, and a marker with nothing after it is not drawn
      eq('open strong', inl('a **bo', { open: true }), 'text:a |strong');
      eq('closed strong', inl('a **bo'), 'text:a **bo');
      eq('open code', inl('a `co', { open: true }), 'text:a |code:co');
      eq('open marker', inl('a **', { open: true }), 'text:a ');
      eq('open link', inl('see [the docs](https://exa', { open: true }), 'text:see the docs');
      eq('open only at the end', inl('a **b\n\nc', { open: true }), 'text:a **b');
      eq('plain', plainText(md('# T\n\na **b** [c](https://c.example)\n\n- d\n- e')), 'T\na b c\nd\ne');
      // any text is some tree, quickly: markers that never close, deep nesting, long runs
      const hard = ['*'.repeat(20000), '['.repeat(20000), '`'.repeat(9999) + 'x', '> '.repeat(5000) + 'x', ('- '.repeat(50) + 'x\n').repeat(50), '**a '.repeat(8000), '[a]('.repeat(8000), '_a_ '.repeat(8000), ('|a'.repeat(50) + '\n').repeat(200), '\u0000\ud800<￿'];
      const t0 = performance.now();
      for (const h of hard) { try { md(h); md(h, { open: true }); } catch (e) { bad.push('threw on ' + h.slice(0, 12) + ': ' + e.message); } }
      const ms = performance.now() - t0;
      if (ms > 1500) bad.push('slow: ' + Math.round(ms) + ' ms');
      return bad;
    });
    return r.length === 0 || r.join(' ; ');
  }],
  chatPacer: ['Chat: the pacer is steady, never passes the text, and ends fast once the message ended', async () => {}, async (p) => {
    const r = await p.evaluate(() => {
      const { step, cut } = window.__chatText;
      const bad = [];
      const run = (total, done, frames, from = 0) => { let pace = { shown: from, rate: 0 }, seen = [from]; for (let i = 0; i < frames; i++) { pace = step(pace, total, 1 / 60, done); seen.push(pace.shown); } return seen; };
      // a burst of 900 characters while the message streams: it grows on every frame, by less each time, and is whole in about 2 seconds
      const burst = run(900, false, 150);
      if (!burst.every((v, i) => i === 0 || (v >= burst[i - 1] && v <= 900))) bad.push('not monotonic or past the text');
      if (!(burst[1] > 0 && burst[1] < 60)) bad.push('first frame showed ' + burst[1]);
      if (!(burst[21] > 450 && burst[21] < 900)) bad.push('after 0.35 s: ' + burst[21]);
      if (burst[150] !== 900) bad.push('not whole after 2.5 s: ' + burst[150]);
      // a few characters: the slowest pace, 40 a second
      const slow = run(12, false, 6);
      if (Math.abs(slow[6] - 4) > 0.01) bad.push('minimum pace: ' + slow[6]);
      // the message ended with 600 characters to go: whole within 150 ms (9 frames), at one rate
      const end = run(900, true, 10, 300);
      if (end[9] !== 900 || end[5] >= 900) bad.push('end: ' + end[5] + ' ' + end[9]);
      const steps = end.slice(1, 8).map((v, i) => Math.round(v - end[i]));
      if (new Set(steps).size !== 1) bad.push('end rate changes: ' + steps.join());
      // a long gap between frames (a hidden tab) shows everything; no time shows nothing more
      if (step({ shown: 10, rate: 0 }, 5000, 30, false).shown !== 5000) bad.push('long gap');
      if (step({ shown: 10, rate: 0 }, 50, 0, false).shown !== 10 || step({ shown: 10, rate: 0 }, 50, -1, false).shown !== 10) bad.push('no time');
      // a text that became shorter is followed at once
      if (step({ shown: 80, rate: 0 }, 50, 0.016, false).shown !== 50) bad.push('shorter text');
      // a cut never splits a surrogate pair
      const s = 'ab😀cd';
      if ([cut(s, 2.9), cut(s, 3), cut(s, 4), cut(s, 99), cut(s, -1)].join() !== '2,2,4,6,0') bad.push('cut: ' + [cut(s, 2.9), cut(s, 3), cut(s, 4), cut(s, 99), cut(s, -1)].join());
      return bad;
    });
    return r.length === 0 || r.join(' ; ');
  }],
  chatMarkdown: ['Chat: the answer is drawn as markdown: headings, emphasis, lists, a quote, code, a table, links', async (p) => {
    await openChat(p);
    await ask(p, 'Show me markdown');
  }, async (p) => {
    const r = await p.evaluate(() => {
      const a = document.querySelector('#chat .as-agent'), q = (s) => [...a.querySelectorAll(s)];
      const t = (s) => q(s).map((e) => e.textContent);
      return {
        h: t('h4.md-h2'), strong: t('strong'), em: t('em'), del: t('del'), ic: t('code.md-ic').slice(0, 2), ol: q('.md > ol > li').length, start: q('.md > ol')[0]?.start, nested: q('.md > ol > li > ul > li').length,
        tasks: q('li.md-task').map((e) => e.classList.contains('done') + ':' + e.querySelector('.sr-only').textContent), boxes: q('input').length, quote: t('blockquote'),
        lang: t('.md-code .md-lang'), code: t('.md-code pre code'), th: t('th'), right: q('td.md-al-right').length, center: q('td.md-al-center').length, hr: q('hr').length,
        links: q('a').map((e) => [e.textContent, e.getAttribute('href'), e.target, e.rel].join(' ')), marks: /\*\*|##|```|\| :-|~~/.test(a.innerText),
        live: a.getAttribute('aria-live'), wide: a.scrollWidth <= a.clientWidth, caret: document.querySelectorAll('#chat .as-caret').length,
      };
    });
    const ok = r.h.join() === 'Release flow' && r.strong.join() === 'one branch' && r.em.join() === 'may' && r.del.join() === 'nothing' && r.ic.join() === 'main,feat' && r.ol === 3 && r.start === 1 && r.nested === 2
      && r.tasks.join() === 'true:Done: ,false:To do: ' && r.boxes === 0 && /pull request title/.test(r.quote.join()) && r.lang.join() === 'bash' && r.code.join() === 'make check\nagentflow release version --unit cli'
      && r.th.join() === 'Type,Bump,Released' && r.right === 2 && r.center === 2 && r.hr === 1
      && r.links.join('|') === 'the contributing guide https://example.com/contributing _blank noopener noreferrer|https://example.com/releases https://example.com/releases _blank noopener noreferrer'
      && !r.marks && r.live === 'off' && r.wide && r.caret === 0 && await fits(p);
    return ok || JSON.stringify(r);
  }],
  chatCopy: ['Chat: Copy on a code block copies the code; Copy under the answer copies its markdown', async (p) => {
    await S(p, () => { window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } }); });
    await p.click('#chat .md-code .md-copy'); await wait(300);
    p._code = await S(p, () => ({ label: document.querySelector('#chat .md-copy').textContent, name: document.querySelector('#chat .md-copy').getAttribute('aria-label'), said: document.getElementById('live-announcer').textContent }));
    await p.focus('#chat .as-act'); await p.keyboard.press('Enter'); await wait(300);
  }, async (p) => {
    const r = await S(p, () => ({ copied: window.__copied, source: window.__sdk.use('assistant').agent.messages.at(-1).content, name: document.querySelector('#chat .as-act').getAttribute('aria-label'),
      said: document.getElementById('live-announcer').textContent, latest: document.querySelector('#chat .as-msg-acts').classList.contains('latest') }));
    const ok = r.copied.length === 2 && r.copied[0] === 'make check\nagentflow release version --unit cli' && r.copied[1] === r.source && /^## Release flow/.test(r.source)
      && p._code.label === 'Copied' && p._code.name === 'Copied' && /Code copied\./.test(p._code.said) && r.name === 'Copied' && /Answer copied\./.test(r.said) && r.latest;
    return ok || JSON.stringify({ code: p._code, ...r, copied: r.copied.map((c) => c.slice(0, 40)), source: r.source.slice(0, 40) });
  }],
  chatUnsafe: ['Chat: markup, a script and script links from the agent stay text; only an https link is a link', async (p) => {
    await newChat(p);
    await ask(p, 'Show unsafe text');
  }, async (p) => {
    const r = await p.evaluate(() => {
      const a = document.querySelector('#chat .as-agent');
      return { pwned: window.__pwned, raw: a.querySelectorAll('script, img, b, iframe, object, embed, style, link, form, [onerror], [onclick]').length,
        links: [...a.querySelectorAll('a')].map((e) => e.getAttribute('href') + ' ' + e.textContent + ' ' + e.target + ' ' + e.rel), text: a.innerText, violations: (window.__violations || []).length };
    });
    const shown = ['<script>window.__pwned = 1</script>', '<img src=x onerror="window.__pwned = 1">', '<b>bold</b>', '[a script link](javascript:window.__pwned=1)', '[a data link](data:text/html,<script>window.__pwned=1</script>)',
      '[a relative one](/api/assistant/reset)', '<a href="javascript:window.__pwned=1">an anchor</a>', '[disguised](JaVaScRiPt:window.__pwned=1)', '[credentials](https://example.com@evil.example/)', '![a picture](javascript:window.__pwned=1)'];
    const missing = shown.filter((s) => !r.text.includes(s));
    const ok = r.pwned === undefined && r.raw === 0 && r.links.join('|') === 'https://example.com/docs the docs _blank noopener noreferrer' && missing.length === 0 && r.violations === 0;
    return ok || JSON.stringify({ ...r, missing });
  }],
  // The first burst is 900 characters at once; the second, 621 more, arrives with the end of the turn.
  chatPace: ['Chat: a burst is revealed steadily; the end of the turn is not delayed and the rest follows at once', async (p) => {
    await newChat(p);
    await p.fill('#chatin', 'Send a burst'); await p.keyboard.press('Enter');
    const read = () => { const got = (window.__sdk.use('assistant').agent.messages.findLast((m) => m.role === 'assistant')?.content || '').length;
      return { got, shown: (document.querySelector('#chat .as-agent .md')?.textContent || '').length, top: document.querySelector('#chat .as-user').offsetTop, caret: document.querySelectorAll('#chat .as-caret').length, off: document.getElementById('chatin').disabled, at: performance.now() }; };
    p._read = read;
    await p.waitForFunction(() => (window.__sdk.use('assistant').agent.messages.findLast((m) => m.role === 'assistant')?.content || '').length >= 900, null, { timeout: 5000, polling: 'raf' });
    p._a = await p.evaluate(read); await wait(250);
    p._b = await p.evaluate(read); await wait(900);
    p._c = await p.evaluate(read);
    // the turn ends: the field is back at that moment, whatever the buffer still holds
    p._d = await (await p.waitForFunction(() => { const i = document.getElementById('chatin'); if (i.disabled) return false;
      return { shown: (document.querySelector('#chat .as-agent .md')?.textContent || '').length, at: performance.now(), stop: !!document.querySelector('#chat .as-stop'), state: document.querySelector('#chat .as-state').textContent }; }, null, { timeout: 6000, polling: 'raf' })).jsonValue();
    await p.waitForFunction(() => (document.querySelector('#chat .as-agent .md')?.textContent || '').length === window.__sdk.use('assistant').agent.messages.at(-1).content.length, null, { timeout: 3000, polling: 'raf' });
    p._e = await p.evaluate(read);
  }, async (p) => {
    const { _a: a, _b: b, _c: c, _d: d, _e: e } = p;
    const full = e.got;
    const paced = a.got === 900 && a.shown < 600 && b.shown > a.shown && b.shown < 900 && c.shown > b.shown && a.caret + b.caret >= 1;
    const still = a.top === b.top && b.top === c.top && c.top === e.top;
    // with 600 characters still to show at the end, the streaming pace would need over a second
    const ended = full === 900 + 621 && d.shown < full && !d.stop && /Ready/.test(d.state) && e.at - d.at < 500 && e.shown === full && e.caret === 0 && !e.off;
    return (paced && still && ended) || JSON.stringify({ a, b, c, d, e });
  }],
  chatReduced: ['Chat: with reduced motion the text is shown as it arrives, with no pacing', async (p) => {
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await newChat(p);
    await p.fill('#chatin', 'Send a burst'); await p.keyboard.press('Enter');
    // every frame from the first words to the end of the turn: what is shown is what arrived
    p._frames = await p.evaluate(() => new Promise((resolve) => {
      const seen = [];
      const look = () => {
        const got = (window.__sdk.use('assistant').agent.messages.findLast((m) => m.role === 'assistant')?.content || '').length;
        const el = document.querySelector('#chat .as-agent .md');
        if (el) seen.push([got, el.textContent.length]);
        if (seen.length && !document.getElementById('chatin').disabled) resolve(seen); else requestAnimationFrame(look);
      };
      look();
    }));
  }, async (p) => {
    const f = p._frames;
    const r = await S(p, () => ({ blink: getComputedStyle(document.querySelector('#chat .as-dot')).animationDuration, full: document.querySelector('#chat .as-agent .md').textContent.length }));
    const behind = f.filter(([got, shown]) => shown !== got);
    return (f.length > 30 && behind.length === 0 && f[0][1] === 900 && r.full === 1521) || JSON.stringify({ frames: f.length, first: f[0], behind: behind.slice(0, 4), r });
  }, async (p) => { await p.emulateMedia({ reducedMotion: 'no-preference' }); }],
  chatScroll: ['Chat: the log follows the stream at its end; scrolling up holds it and offers Jump to latest; sending goes to the end', async (p) => {
    await newChat(p);
    await p.fill('#chatin', 'Write a tall answer'); await p.keyboard.press('Enter');
    // read after a frame is drawn: new text is followed before the frame, not when it arrives
    const read = async () => { await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); const l = document.querySelector('#chat .as-log'); return { far: Math.round(l.scrollHeight - l.scrollTop - l.clientHeight), top: Math.round(l.scrollTop), tall: l.scrollHeight, pill: !!document.getElementById('chatjump'), focus: document.activeElement?.className, running: document.getElementById('chatin').disabled }; };
    await p.waitForFunction(() => { const l = document.querySelector('#chat .as-log'); return l.scrollHeight > l.clientHeight + 300; }, null, { timeout: 8000 });
    p._follow = await p.evaluate(read);
    // the person scrolls up with the wheel: the log stays where they put it while the answer grows
    await p.hover('#chat .as-log'); await p.mouse.wheel(0, -400); await wait(400);
    p._up = await p.evaluate(read); await wait(600);
    p._held = await p.evaluate(read);
    await p.click('#chatjump'); await wait(500);
    p._back = await p.evaluate(read);
    // the turn ended and its last words are shown (a key scrolls smoothly, and text that still grows would move its target)
    await p.waitForFunction(() => !document.getElementById('chatin').disabled && !document.querySelector('#chat .as-caret'), null, { timeout: 9000 });
    p._end = await p.evaluate(read);
    // away from the end again, with the keyboard this time; then a message the person sends goes to the end
    await p.focus('#chat .as-log'); await p.keyboard.press('Home'); await wait(400);
    p._home = await p.evaluate(read);
    await p.fill('#chatin', 'What does this repository do?'); await p.keyboard.press('Enter'); await wait(250);
    p._sent = await p.evaluate(read);
    await p.waitForFunction(() => /Ask me about any part of it/.test(document.querySelector('#chat .as-log').textContent) && !document.getElementById('chatin').disabled, null, { timeout: 8000 });
    p._done = await p.evaluate(read);
  }, async (p) => {
    const { _follow: f, _up: u, _held: h, _back: b, _end: e, _home: o, _sent: s, _done: d } = p;
    const ok = f.running && f.far < 24 && !f.pill && u.pill && u.far > 300 && h.running && h.top === u.top && h.tall > u.tall && h.pill
      && b.far < 24 && !b.pill && /as-log/.test(b.focus) && e.far < 24 && !e.pill && o.top === 0 && o.pill && s.far < 24 && !s.pill && d.far < 24 && !d.pill;
    return ok || JSON.stringify({ f, u, h, b, e, o, s, d });
  }],
  chatKeys: ['Chat: Shift+Enter starts a new line, the field grows to six lines, Enter sends; dots wait for the first words; Stop cancels', async (p) => {
    await newChat(p);
    const runs = () => window.__sdk.use('daemon').assistantCalls().filter((x) => x.mode === 'run').length;
    p._runs = await p.evaluate(runs);
    await p.focus('#chatin');
    p._h1 = await S(p, () => document.getElementById('chatin').offsetHeight);
    await p.keyboard.type('Tell me something slow'); await p.keyboard.press('Shift+Enter'); await p.keyboard.type('on two lines');
    p._two = await S(p, () => ({ value: document.getElementById('chatin').value, h: document.getElementById('chatin').offsetHeight }));
    for (let i = 0; i < 9; i++) await p.keyboard.press('Shift+Enter');
    p._many = await S(p, () => { const t = document.getElementById('chatin'); return { h: t.offsetHeight, scrolls: t.scrollHeight > t.clientHeight, lines: t.value.split('\n').length }; });
    for (let i = 0; i < 9; i++) await p.keyboard.press('Backspace');
    p._unsent = await p.evaluate(runs);
    await p.keyboard.press('Enter');
    p._sent = await p.evaluate(() => ({ runs: window.__sdk.use('daemon').assistantCalls().filter((x) => x.mode === 'run'), value: document.getElementById('chatin').value, h: document.getElementById('chatin').offsetHeight,
      dots: document.querySelectorAll('#chat .as-wait').length, hidden: document.querySelector('#chat .as-wait')?.getAttribute('aria-hidden'), stop: !!document.querySelector('#chat .as-stop'), send: !!document.querySelector('#chat button[aria-label="Send"]') }));
    await p.waitForFunction(() => (document.querySelector('#chat .as-agent .md')?.textContent || '').length > 60, null, { timeout: 6000 });
    p._mid = await S(p, () => ({ dots: document.querySelectorAll('#chat .as-wait').length, caret: document.querySelectorAll('#chat .as-agent .md .as-caret').length, acts: document.querySelectorAll('#chat .as-msg-acts').length }));
    await p.focus('#chat .as-stop'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => !document.getElementById('chatin').disabled, null, { timeout: 5000 });
  }, async (p) => {
    const r = await p.evaluate(() => ({ cancels: window.__sdk.use('daemon').assistantPosts().filter((x) => x.path === 'api/assistant/cancel').length, note: document.querySelector('#chat .as-problem.quiet')?.textContent || '',
      got: window.__sdk.use('assistant').agent.messages.findLast((m) => m.role === 'assistant').content.length, shown: document.querySelector('#chat .as-agent .md').textContent.length,
      caret: document.querySelectorAll('#chat .as-caret').length, send: !!document.querySelector('#chat button[aria-label="Send"]'), focus: document.activeElement?.id }));
    const { _two: two, _many: many, _sent: sent, _mid: mid } = p;
    const typed = two.value === 'Tell me something slow\non two lines' && two.h > p._h1 && many.lines === 11 && many.h <= 132 && many.h > two.h && many.scrolls && p._unsent === p._runs;
    const went = sent.runs.length === p._runs + 1 && sent.runs.at(-1).prompt === 'Tell me something slow\non two lines' && sent.value === '' && sent.h === p._h1 && sent.dots === 1 && sent.hidden === 'true' && sent.stop && !sent.send;
    const stopped = mid.dots === 0 && mid.caret === 1 && mid.acts === 0 && r.cancels >= 1 && /Stopped/.test(r.note) && r.shown === r.got && r.caret === 0 && r.send && r.focus === 'chatin';
    return (typed && went && stopped) || JSON.stringify({ h1: p._h1, two, many, sent: { ...sent, runs: sent.runs.length }, mid, r, runs: p._runs, unsent: p._unsent });
  }],
  chatRows: ['Chat: thinking and tool calls are quiet folded rows; the answer is announced once, when the turn ends', async (p) => {
    await newChat(p);
    await S(p, () => { document.getElementById('live-announcer').textContent = ''; window.__said = []; new MutationObserver(() => { const t = document.getElementById('live-announcer').textContent; if (t) window.__said.push(t); }).observe(document.getElementById('live-announcer'), { childList: true, characterData: true, subtree: true }); });
    await ask(p, 'What does this repository do?');
    await wait(400);
    p._rows = await p.evaluate(() => { const t = document.querySelector('#chat .as-tool'), k = document.querySelector('#chat details.as-think');
      return { exp: t.querySelector('.as-tool-hd').getAttribute('aria-expanded'), body: !!t.querySelector('.as-tool-body'), name: t.querySelector('.as-tool-name').textContent, about: t.querySelector('.as-tool-sum')?.textContent, st: t.querySelector('.as-tool-st').textContent,
        boxed: getComputedStyle(t).borderTopColor, think: k.open, thought: k.querySelector('summary').textContent, said: window.__said,
        live: [document.querySelector('#chat .as-log').getAttribute('role'), document.querySelector('#chat .as-log').getAttribute('aria-live'), document.querySelector('#chat .as-agent').getAttribute('aria-live')].join() }; });
    // by keyboard: the row opens and closes; thinking opens
    await p.focus('#chat .as-tool-hd'); await p.keyboard.press('Enter'); await wait(200);
    p._open = await S(p, () => ({ exp: document.querySelector('#chat .as-tool-hd').getAttribute('aria-expanded'), body: document.querySelector('#chat .as-tool-body')?.innerText || '' }));
    await p.keyboard.press('Enter'); await wait(200);
    p._shut = await S(p, () => !!document.querySelector('#chat .as-tool-body'));
    await p.focus('#chat .as-think summary'); await p.keyboard.press('Enter'); await wait(200);
  }, async (p) => {
    const r = p._rows, think = await S(p, () => ({ open: document.querySelector('#chat details.as-think').open, text: document.querySelector('#chat .as-think-body').textContent }));
    const ok = r.exp === 'false' && !r.body && r.name === 'Read' && r.about === 'README.md' && r.st === 'Done' && /rgba\(0, 0, 0, 0\)/.test(r.boxed) && r.think === false && r.thought === 'Thought'
      && r.said.length === 1 && r.said[0] === 'Assistant: agentflow runs the delivery loop for a repository. It checks commits, opens pull requests and releases versions. Ask me about any part of it.'
      && r.live === 'log,polite,off' && p._open.exp === 'true' && /README\.md/.test(p._open.body) && /# agentflow/.test(p._open.body) && p._shut === false && think.open && /README\.md is the place to start/.test(think.text);
    return ok || JSON.stringify({ r, open: p._open, shut: p._shut, think });
  }],
  chatLook: ['Chat: a whole conversation fits the panel in light and dark, with a visible focus ring', async (p) => {
    await p.keyboard.press('Tab');
    p._ring = await S(p, () => { const e = document.activeElement, c = getComputedStyle(e); return { in: !!e.closest('#chat'), outline: c.outlineStyle + ' ' + c.outlineWidth }; });
    await p.click('#rail button[aria-label="Switch light and dark"]'); await wait(500);
  }, async (p) => {
    const r = await p.evaluate(() => { const c = document.getElementById('chat'), d = document.getElementById('dockr'); const R = c.getBoundingClientRect(), D = d.getBoundingClientRect();
      return { theme: document.querySelector('.af-app').dataset.theme, inside: R.right <= D.right + 1 && R.bottom <= D.bottom + 1, wide: c.scrollWidth <= c.clientWidth, violations: (window.__violations || []).length }; });
    return (r.theme === 'light' && r.inside && r.wide && r.violations === 0 && p._ring.in && /solid/.test(p._ring.outline) && !/ 0px/.test(p._ring.outline) && await fits(p)) || JSON.stringify({ r, ring: p._ring });
  }, async (p) => { await p.click('#rail button[aria-label="Switch light and dark"]'); await wait(400); }],
  // The docks (docs/design/ui/docks.md): strips of tabs on their edges, pinned beside the page or open over it.
  dockStrips: ['Docks: each edge has a strip of tabs; pinned docks take space; the tabs are one tab stop', async (p) => {
    await p.click('#rail button[data-view="flow"]'); await wait(500);
  }, async (p) => {
    const r = await p.evaluate(() => {
      const box = (id) => document.getElementById(id).getBoundingClientRect();
      // the strips hold the tab lists
      const strip = (id) => document.getElementById(id).parentElement.getBoundingClientRect();
      const c = box('center'), dr = box('dockr'), rt = strip('rtabs'), db = box('dockb'), bt = strip('btabs');
      const tab = (id) => document.getElementById(id);
      return {
        edges: Math.round(rt.right) === innerWidth && rt.width <= 30 && Math.round(dr.right) === Math.round(rt.left) && Math.round(db.bottom) === Math.round(bt.top) && Math.round(c.right) === Math.round(dr.left) && Math.round(db.right) <= Math.round(dr.left),
        orient: [document.getElementById('rtabs').getAttribute('aria-orientation'), document.getElementById('btabs').getAttribute('aria-orientation')],
        sel: [...document.querySelectorAll('#rtabs [aria-selected="true"], #btabs [aria-selected="true"]')].map((t) => t.dataset.id),
        controls: [tab('rtab-inspector').getAttribute('aria-controls'), tab('btab-changes').getAttribute('aria-controls')],
        panel: [document.getElementById('rbody').getAttribute('role'), document.getElementById('rbody').getAttribute('aria-labelledby')],
        stops: [...document.querySelectorAll('#rtabs [role="tab"], #btabs [role="tab"]')].filter((t) => t.tabIndex === 0).length,
        title: document.querySelector('#dockb .dh .dt').textContent,
      };
    });
    const ok = r.edges && r.orient.join() === 'vertical,horizontal' && r.sel.sort().join() === 'changes,inspector' && r.controls.join() === 'rbody,bbody' && r.panel.join() === 'tabpanel,rtab-inspector' && r.stops === 2 && r.title === 'Changes';
    return (ok && await fits(p)) || JSON.stringify(r);
  }],
  dockUnpin: ['Docks: unpinning collapses the side panel to its strip; the page takes the space; the focus goes to its tab', async (p) => {
    p._w = (await p.locator('#center').boundingBox()).width;
    await p.click('#dockr .acts button[aria-label="Pin"]'); await wait(500);
  }, async (p) => {
    const c = await con(p), w = (await p.locator('#center').boundingBox()).width;
    const r = await p.evaluate(() => ({ focus: document.activeElement?.id, hidden: document.getElementById('dockr').getAttribute('aria-hidden'), strip: !!document.getElementById('rtabs').offsetWidth,
      sel: document.querySelectorAll('#rtabs [aria-selected="true"]').length, said: document.getElementById('live-announcer')?.textContent }));
    return (!c.right.open && !c.right.pin && Math.round(w - p._w) === c.right.size && r.focus === 'rtab-inspector' && r.hidden === 'true' && r.strip && r.sel === 0 && /unpinned/.test(r.said)) || JSON.stringify({ right: c.right, grew: w - p._w, ...r });
  }],
  dockFlyout: ['Docks: a strip tab opens the unpinned panel over the page without moving it; a click outside closes it', async (p) => {
    p._box = await p.locator('#center').boundingBox();
    await p.click('#rtabs .tab[data-id="inspector"]'); await wait(400);
    p._open = await p.evaluate(() => ({ open: window.__sdk.use('console').store.get().right.open, focus: document.activeElement?.id, over: document.getElementById('dockr').getBoundingClientRect().left < document.getElementById('center').getBoundingClientRect().right }));
    p._after = await p.locator('#center').boundingBox();
    await p.click('#ticker', { position: { x: 5, y: 5 } }).catch(() => {}); await wait(400);
  }, async (p) => {
    const c = await con(p), o = p._open;
    const still = p._box.width === p._after.width && p._box.height === p._after.height;
    return (o.open && o.focus === 'rbody' && o.over && still && !c.right.open && c.bottom.tab === 'events') || JSON.stringify({ o, still, right: c.right });
  }],
  dockEsc: ['Docks: I opens the flyout with the focus in it; Esc closes it and gives the focus back to its tab', async (p) => {
    await S(p, () => document.activeElement?.blur());
    await p.keyboard.press('i'); await wait(400);
    p._in = await p.evaluate(() => document.activeElement?.id);
    await p.keyboard.press('Escape'); await wait(400);
  }, async (p) => {
    const c = await con(p), f = await p.evaluate(() => document.activeElement?.id);
    return (p._in === 'rbody' && !c.right.open && f === 'rtab-inspector') || JSON.stringify({ in: p._in, right: c.right, focus: f });
  }],
  dockTrigger: ['Docks: a flyout opened from the status bar takes the focus, so Tab moves through it', async (p) => {
    await p.focus('#str'); await p.keyboard.press('Enter'); await wait(400);
    await p.keyboard.press('Tab'); await wait(200);
  }, async (p) => {
    const c = await con(p), inside = await p.evaluate(() => !!document.activeElement?.closest('#dockr'));
    return (c.right.open && !c.right.pin && inside) || JSON.stringify({ right: c.right, inside });
  }, async (p) => { await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await wait(300); }],
  dockNode: ['Docks: selecting a step while the flyout is open shows it there without closing it', async (p) => {
    await p.click('#rtabs .tab[data-id="inspector"]'); await wait(400);
    await p.click('.node[data-id="commit"]'); await wait(500);
  }, async (p) => {
    const c = await con(p), t = await p.textContent('#rbody .ih h2').catch(() => '');
    return (c.right.open && !c.right.pin && c.sel && c.sel.id === 'commit' && /Commit/.test(t)) || JSON.stringify({ right: c.right, sel: c.sel, t });
  }],
  dockPin: ['Docks: Pin on the flyout pins it beside the page; the page gives the space back', async (p) => {
    p._w = (await p.locator('#center').boundingBox()).width;
    await p.click('#dockr .acts button[aria-label="Pin"]'); await wait(500);
  }, async (p) => {
    const c = await con(p), w = (await p.locator('#center').boundingBox()).width;
    const pressed = await p.getAttribute('#dockr .acts button[aria-label="Pin"]', 'aria-pressed');
    return (c.right.open && c.right.pin && Math.round(p._w - w) === c.right.size && pressed === 'true') || JSON.stringify({ right: c.right, shrank: p._w - w, pressed });
  }],
  dockKeys: ['Docks: arrow keys move along a strip; Enter shows that panel; the selected tab closes it', async (p) => {
    await p.focus('#btab-events'); await p.keyboard.press('ArrowRight'); await wait(100);
    p._moved = await p.evaluate(() => document.activeElement?.id);
    await p.keyboard.press('End'); await p.keyboard.press('Home'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Enter'); await wait(400);
    p._shown = (await con(p)).bottom;
    await p.keyboard.press('Enter'); await wait(400);
  }, async (p) => {
    const c = await con(p), f = await p.evaluate(() => document.activeElement?.id);
    return (p._moved === 'btab-history' && p._shown.open && p._shown.tab === 'yaml' && !c.bottom.open && f === 'btab-yaml') || JSON.stringify({ moved: p._moved, shown: p._shown, bottom: c.bottom, f });
  }],
  dockOverlap: ['Docks: an unpinned bottom panel opens over the page and stops at the pinned side panel', async (p) => {
    await p.click('#btabs .tab[data-id="checks"]'); await wait(300);
    await p.click('#dockb .acts button[aria-label="Pin"]'); await wait(400);
    await p.click('#btabs .tab[data-id="checks"]'); await wait(400);
  }, async (p) => {
    const c = await con(p);
    const r = await p.evaluate(() => { const b = document.getElementById('dockb').getBoundingClientRect(), d = document.getElementById('dockr').getBoundingClientRect(), s = document.getElementById('btabs').parentElement.getBoundingClientRect();
      return { right: Math.round(b.right), side: Math.round(d.left), bottom: Math.round(b.bottom), strip: Math.round(s.top), float: document.getElementById('dockb').classList.contains('float') }; });
    return (c.bottom.open && !c.bottom.pin && r.float && r.right <= r.side && r.bottom === r.strip) || JSON.stringify({ bottom: c.bottom, ...r });
  }, async (p) => { await p.keyboard.press('Escape'); await wait(300); }],
  dockResize: ['Docks: the header grip is a separator: arrow keys resize, End is the largest; a double-click on the edge gives the default', async (p) => {
    await p.focus('#dockr .grip'); await p.keyboard.press('ArrowLeft'); await wait(100);
    p._step = (await con(p)).right.size;
    await p.keyboard.press('End'); await wait(200);
    p._max = await p.evaluate(() => { const r = document.querySelector('#dockr .grip'); return [window.__sdk.use('console').store.get().right.size, +r.getAttribute('aria-valuemax'), +r.getAttribute('aria-valuenow'), Math.round(document.getElementById('center').getBoundingClientRect().width)]; });
    await p.dblclick('#dockr .rz'); await wait(300);
  }, async (p) => {
    const c = await con(p), m = p._max;
    return (p._step === 344 && m[0] === m[1] && m[2] === m[1] && m[3] >= 200 && c.right.size === 328 && await fits(p)) || JSON.stringify({ step: p._step, max: m, size: c.right.size });
  }],
  dockFocusMode: ['Docks: focus mode hides the docks and their strips', async (p) => { await p.keyboard.press('.'); await wait(900); }, async (p) => {
    const c = await p.locator('#center').boundingBox(), vp = p.viewportSize();
    const s = await p.evaluate(() => [document.getElementById('rtabs').offsetWidth, document.getElementById('btabs').offsetWidth]);
    return (c.width >= vp.width - 2 && c.height >= vp.height - 2 && s[0] === 0 && s[1] === 0) || JSON.stringify({ c, s });
  }, async (p) => { await p.keyboard.press('Escape'); await wait(600); }],
  dockAiPage: ['Docks: the AI sessions page has none; its keys do nothing and the panel buttons are off', async (p) => {
    await p.click('#rail button[data-view="ai"]'); await wait(500);
    p._before = await con(p);
    await p.keyboard.press('b'); await p.keyboard.press('i'); await wait(200);
  }, async (p) => {
    const c = await con(p);
    const r = await p.evaluate(() => ({ strips: !!document.getElementById('rtabs') || !!document.getElementById('btabs'), off: ['stb', 'str', 'railchat'].map((id) => document.getElementById(id)?.disabled) }));
    return (!r.strips && r.off.every(Boolean) && JSON.stringify([c.right, c.bottom]) === JSON.stringify([p._before.right, p._before.bottom])) || JSON.stringify({ ...r, before: [p._before.right, p._before.bottom], after: [c.right, c.bottom] });
  }, async (p) => { await p.click('#rail button[data-view="flow"]'); await wait(500); }],
  // last in its suite: a reload starts the demo again
  dockReload: ['Docks: a reload keeps pin, tab and size; an open flyout comes back collapsed', async (p) => {
    await S(p, () => { const c = window.__sdk.use('console'); c.applyLayout({ name: 'Edit' }); c.resize({ side: 'bottom', size: 300 }); c.openDock({ side: 'bottom', tab: 'history' }); c.pin({ side: 'right' }); c.openDock({ side: 'right', tab: 'inspector' }); });
    await wait(300);
    await p.reload(); await wait(1600);
  }, async (p) => {
    const c = await con(p);
    const sel = await p.evaluate(() => [...document.querySelectorAll('#rtabs [aria-selected="true"], #btabs [aria-selected="true"]')].map((t) => t.dataset.id));
    return (c.bottom.open && c.bottom.pin && c.bottom.tab === 'history' && c.bottom.size === 300 && !c.right.open && !c.right.pin && sel.join() === 'history') || JSON.stringify({ right: c.right, bottom: c.bottom, sel });
  }],
};

const SUITES = [
  { name: 'desk', w: 1440, h: 900, list: ['load', 'select', 'edit', 'undo', 'trunk', 'gitflow', 'drag', 'jira', 'site', 'dry', 'search', 'save', 'history', 'cidry', 'job', 'conflicts', 'files', 'plugin', 'install', 'focus', 'theme', 'sdkParts', 'creator', 'reach', 'screen', 'packages', 'components', 'draft'] },
  // the smallest supported window
  { name: 'assistant', w: 1280, h: 800, list: ['chatOpen', 'chatRestore', 'chatSend', 'chatTool', 'chatAsk', 'chatStop', 'chatError', 'chatReattach', 'chatTheme', 'chatPolicy'] },
  { name: 'chat', w: 1280, h: 800, list: ['chatParser', 'chatPacer', 'chatMarkdown', 'chatCopy', 'chatUnsafe', 'chatPace', 'chatReduced', 'chatScroll', 'chatKeys', 'chatRows', 'chatLook'] },
  { name: 'docks', w: 1280, h: 800, list: ['dockStrips', 'dockUnpin', 'dockFlyout', 'dockEsc', 'dockTrigger', 'dockNode', 'dockPin', 'dockKeys', 'dockOverlap', 'dockResize', 'dockFocusMode', 'dockAiPage', 'dockReload'] },
];

(async () => {
  if (!fs.existsSync(path.join(DIR, 'index.html'))) { console.error('no build in ' + DIR + ': run npm run build:demo first'); process.exit(2); }
  const server = await serve();
  const PAGE = 'http://127.0.0.1:' + server.address().port + '/';
  // AGENTFLOW_TEST_CHROME names an installed Chrome or Chromium, as for the Go browser tests. Without it Playwright uses its own.
  const b = await chromium.launch(process.env.AGENTFLOW_TEST_CHROME ? { executablePath: process.env.AGENTFLOW_TEST_CHROME } : {});
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  let pass = 0, fail = 0;
  for (const suite of SUITES) {
    if (only && !only.includes(suite.name)) continue;
    const ctx = await b.newContext({ viewport: { width: suite.w, height: suite.h }, deviceScaleFactor: 1, colorScheme: 'dark' });
    // the AG-UI client logs the stream that chatReattach drops on purpose
    const DROPPED = /Agent execution failed: TypeError: network error/;
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !DROPPED.test(m.text())) errs.push('CONSOLE ' + m.text()); });
    p.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
    p.on('console', (m) => { if (m.type() === 'error' && !DROPPED.test(m.text()) && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text().slice(0, 300)); });
    // every violation of the daemon's policy, even one the page caught and recovered from
    await p.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => { (window.__violations = window.__violations || []).push(e.violatedDirective + ' ' + (e.blockedURI || '') + ' ' + e.sourceFile + ':' + e.lineNumber); }); });
    await p.goto(PAGE); await wait(1600);
    let n = 0;
    for (const id of suite.list) {
      const [name, run, check, after] = T[id];
      n++;
      let res;
      try { await run(p); res = await check(p); } catch (e) { res = 'error: ' + e.message.split('\n')[0]; }
      const ok = res === true;
      if (ok) pass++; else fail++;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${suite.name} ${String(n).padStart(2, '0')}  ${name}${ok ? '' : '\n        ' + res}`);
      if (SHOTS && !ok) await p.screenshot({ path: path.join(SHOTS, `fail-${suite.name}-${id}.png`) });
      if (after) { try { await after(p); } catch { /* best effort */ } }
    }
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `end-${suite.name}.png`) });
    if (errs.length) { fail++; console.log(`FAIL  ${suite.name}  page errors:\n        ` + errs.slice(0, 6).join('\n        ')); }
    await ctx.close();
  }
  await b.close();
  server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
