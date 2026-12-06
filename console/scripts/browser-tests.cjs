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
