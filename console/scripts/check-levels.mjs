// Checks the atomic levels and writes src/levels.gen.ts for the Components page.
//
// The level of a file comes from its folder: atoms 1, molecules 2, organisms 3, templates 4,
// pages 5. A part's own files (part.ts, index.ts and helpers beside them) count as organisms.
// Pure data and logic (sdk/config model, yaml, types, data; ui/cx, ui/overlay; the Settings
// screen's model) are level 0.
// The SDK core is infrastructure: organisms and up may use it; atoms and molecules may only
// import its types. Imports go to the same level or lower.
//
//   node scripts/check-levels.mjs
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const NAMES = ['base', 'atoms', 'molecules', 'organisms', 'templates', 'pages'];
const BASE = ['sdk/config/model.ts', 'sdk/config/yaml.ts', 'sdk/config/types.ts', 'sdk/config/data.ts', 'sdk/ui/cx.ts', 'sdk/ui/overlay.ts', 'console/screens/settings/model.ts', 'console/text/untrusted.ts', 'console/text/markdown.ts', 'console/text/pacer.ts', 'console/live/announce.ts',
  'console/screens/observed.ts', 'console/screens/ai/model.ts', 'console/screens/ai/written.ts', 'console/screens/ai/draft-model.ts', 'console/screens/ai/delegate-model.ts',
  'console/screens/ai/compare-model.ts', 'console/screens/ai/history-model.ts', 'console/screens/ai/history.ts', 'console/screens/ai/report.ts', 'console/screens/ai/cancel.ts', 'console/screens/ai/compare.ts', 'console/screens/ai/delegate.ts', 'console/screens/ai/draft.ts', 'console/screens/ai/sessions.ts', 'console/screens/ai/stream.ts', 'levels.gen.ts'];

// levels.gen.ts is output: on a clean tree the Components page imports a file this run writes last,
// so write an empty index first and let the import resolve.
if (!existsSync(join(src, 'levels.gen.ts'))) {
  writeFileSync(join(src, 'levels.gen.ts'), 'export interface LevelEntry { file: string; names: string[] }\nexport const LEVEL_INDEX: Record<1 | 2 | 3 | 4 | 5, LevelEntry[]> = { 1: [], 2: [], 3: [], 4: [], 5: [] };\n');
}

const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.tsx?$/.test(n) && !n.endsWith('.d.ts')) files.push(relative(src, p));
  }
})(src);

function levelOf(f) {
  if (BASE.includes(f)) return 0;
  if (f.startsWith('sdk/core/')) return 'core';
  if (f === 'main.tsx' || f === 'picker.tsx') return 5;
  const parts = f.split('/');
  for (let i = parts.length - 2; i >= 0; i--) {
    const k = NAMES.indexOf(parts[i]);
    if (k > 0) return k;
  }
  return 3;
}

function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null;
  // a Vite query such as `?worker&url` is not part of the file name
  const base = join(dirname(join(src, from)), spec.replace(/\?.*$/, ''));
  for (const c of [base + '.ts', base + '.tsx', join(base, 'index.ts'), join(base, 'index.tsx'), base]) {
    if (existsSync(c) && statSync(c).isFile()) return relative(src, c);
  }
  return 'missing:' + spec;
}

const problems = [];
const index = { 1: [], 2: [], 3: [], 4: [], 5: [] };
for (const f of files) {
  const text = readFileSync(join(src, f), 'utf8');
  const L = levelOf(f);
  const re = /^\s*import\s+(type\s+)?([\s\S]*?)\s+from\s+'([^']+)';/gm;
  let m;
  while ((m = re.exec(text))) {
    const typeOnly = !!m[1] || /^\{\s*(type\s+\w+\s*,?\s*)+\}$/.test(m[2].trim());
    const target = resolveImport(f, m[3]);
    if (!target) continue;
    if (target.startsWith('missing:')) { problems.push(`${f}: cannot find ${m[3]}`); continue; }
    if (typeOnly) continue;
    const T = levelOf(target);
    if (L === 'core') { if (T !== 'core' && T !== 0) problems.push(`${f}: the core imports ${target}`); continue; }
    if (T === 'core') { if (L < 3) problems.push(`${f} (${NAMES[L]}) imports the SDK core (${target}); atoms and molecules take props`); continue; }
    if (T > L) problems.push(`${f} (${NAMES[L]}) imports ${target} (${NAMES[T]}), a higher level`);
    if (L > 0 && L < 3 && /(^|\/)part\.tsx?$/.test(target)) problems.push(`${f} (${NAMES[L]}) imports a part (${target})`);
  }
  if (typeof L === 'number' && L > 0) {
    const names = [...text.matchAll(/^export\s+(?:function|const)\s+([A-Z]\w*)/gm)].map((x) => x[1]);
    if (names.length && !/(^|\/)index\.tsx?$/.test(f)) index[L].push({ file: 'src/' + f, names });
  }
}

const gen = `// Written by scripts/check-levels.mjs. Do not edit.\nexport interface LevelEntry { file: string; names: string[] }\nexport const LEVEL_INDEX: Record<1 | 2 | 3 | 4 | 5, LevelEntry[]> = ${JSON.stringify(index, null, 1)};\n`;
const out = join(src, 'levels.gen.ts');
if (!existsSync(out) || readFileSync(out, 'utf8') !== gen) writeFileSync(out, gen);

const count = Object.values(index).reduce((n, l) => n + l.reduce((k, e) => k + e.names.length, 0), 0);
if (problems.length) {
  console.error(`${problems.length} level problem${problems.length > 1 ? 's' : ''}:\n  ` + problems.join('\n  '));
  process.exit(1);
}
console.log(`levels ok: ${files.length} files, ${count} components (${[1, 2, 3, 4, 5].map((k) => `${NAMES[k]} ${index[k].reduce((n, e) => n + e.names.length, 0)}`).join(', ')})`);
