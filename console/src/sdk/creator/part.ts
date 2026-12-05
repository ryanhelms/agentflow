/**
 * SDK part "creator": the sdk-plugin-creator. It helps a person build a plugin: describe it in a
 * form, see the contract checked as they type, read the generated source and manifest, try the
 * plugin live in this console, and publish it to the plugin listing.
 *
 * A tried plugin is a real SDK part, held to the same catalog rules as any other: its events
 * must sit under `plugin.<id>.`, it may only listen to the patterns it announced, and it may only
 * plug into the seams it says it implements.
 *
 * GoF: Builder (draft to part), Prototype (templates). EIP: Message Translator (form to contract).
 */
import { command, createStore, definePart, event, t, validPattern, validType, type FieldSpec, type PartContext, type SdkPlugin, type Shape, type Store } from '../core';
import { makePanel } from './GeneratedPanel';

export type DraftKind = 'code' | 'declarative' | 'process';
export interface DraftEvent { name: string; fields: string }
export interface Draft {
  id: string;
  title: string;
  desc: string;
  kind: DraftKind;
  events: DraftEvent[];
  /** Patterns of other owners' events this plugin listens to. */
  listens: string[];
  /** A diagram lens with this name, or none. */
  lens: string;
  /** A bottom panel that shows what the plugin received. */
  panel: boolean;
}

export interface Problem { where: string; msg: string }
export interface Received { type: string; source: string; time: string; payload: Record<string, unknown> }
export interface PluginRuntime { received: Received[]; sent: number }

export interface CreatorState { draft: Draft; tried: string | null; published: string[] }

type Template = { id: string; name: string; desc: string; draft: Draft };
export const TEMPLATES: [Template, ...Template[]] = [
  { id: 'notifier', name: 'Notifier', desc: 'Listens to delivery events and announces its own.', draft: {
    id: 'deploy-notes', title: 'Deploy notes', desc: 'Writes a short note when a deploy finishes.', kind: 'code',
    events: [{ name: 'note.written', fields: 'env:string, text:string' }], listens: ['deploy.**'], lens: '', panel: true } },
  { id: 'lens', name: 'Lens', desc: 'Adds a line under each step of the flow.', draft: {
    id: 'step-notes', title: 'Step notes', desc: 'Shows a note under each step.', kind: 'code',
    events: [], listens: [], lens: 'Notes', panel: false } },
  { id: 'declarative', name: 'Declarative', desc: 'Events only, no code.', draft: {
    id: 'audit-tags', title: 'Audit tags', desc: 'Announces audit events that other plugins can use.', kind: 'declarative',
    events: [{ name: 'tag.added', fields: 'path:string, tag:string' }], listens: [], lens: '', panel: false } },
];

const TYPES: Record<string, FieldSpec> = { string: t.string, number: t.number, boolean: t.boolean, list: t.list(), map: t.map(), any: t.any };
const ID = /^[a-z][a-z0-9-]{1,38}$/;

/** "job:string, minutes:number?" into a field table. A trailing ? makes the field optional. */
export function parseFields(s: string): { fields: Record<string, FieldSpec>; error: string | null } {
  const fields: Record<string, FieldSpec> = {};
  for (const raw of s.split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = /^([a-z][a-z0-9_]*)\s*:\s*([a-z]+)(\?)?$/.exec(raw), name = m?.[1], type = m?.[2];
    if (!m || name === undefined || type === undefined) return { fields, error: `"${raw}" is not name:type.` };
    const base = TYPES[type];
    if (!base) return { fields, error: `${type} is not a type. Use string, number, boolean, list, map or any.` };
    if (fields[name]) return { fields, error: `${name} appears twice.` };
    fields[name] = m[3] ? { ...base, required: false } : base;
  }
  return { fields, error: null };
}

const exampleOf = (fields: Record<string, FieldSpec>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).filter(([, f]) => f.required).map(([k, f]) => [k, f.type === 'number' ? 1 : f.type === 'boolean' ? true : f.type === 'list' ? [] : f.type === 'map' ? {} : 'example']));

export const typeOf = (d: Draft, name: string) => `plugin.${d.id}.${name}`;

export function check(d: Draft, taken: (id: string) => boolean, seams: string[]): Problem[] {
  const out: Problem[] = [];
  if (!ID.test(d.id)) out.push({ where: 'id', msg: 'Use 2 to 39 lowercase letters, digits and hyphens, starting with a letter.' });
  else if (taken(d.id)) out.push({ where: 'id', msg: `${d.id} is already in the listing or running. Pick another name.` });
  if (!d.title.trim()) out.push({ where: 'title', msg: 'Give it a title.' });
  d.events.forEach((e, i) => {
    if (!validType(typeOf(d, e.name))) out.push({ where: `events.${i}`, msg: `${typeOf(d, e.name)} is not a valid event type. Use dot-separated lowercase words, such as note.written.` });
    const p = parseFields(e.fields);
    if (p.error) out.push({ where: `events.${i}`, msg: p.error });
  });
  const names = d.events.map((e) => e.name);
  if (new Set(names).size !== names.length) out.push({ where: 'events', msg: 'Two events have the same name.' });
  d.listens.forEach((p, i) => { if (!validPattern(p)) out.push({ where: `listens.${i}`, msg: `${p} is not a valid pattern. Use words, * for one segment, and ** at the end.` }); });
  if (d.kind !== 'code' && (d.lens || d.panel)) out.push({ where: 'kind', msg: 'A lens or a panel is code. Pick the code kind, or remove them.' });
  if (d.lens && !seams.includes('diagram.lens')) out.push({ where: 'lens', msg: 'No running part offers the diagram.lens seam.' });
  if (d.panel && !seams.includes('console.panel')) out.push({ where: 'panel', msg: 'No running part offers the console.panel seam.' });
  return out;
}

export function implementsOf(d: Draft): string[] {
  return [...(d.lens ? ['diagram.lens'] : []), ...(d.panel ? ['console.panel'] : [])];
}

/** The generated TypeScript source, in the same shape as the example plugins. */
export function sourceOf(d: Draft): string {
  const L: string[] = [];
  const evName = (e: DraftEvent) => e.name.split('.').map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join('').replace(/-/g, '');
  L.push(`/** Plugin ${d.id}: ${d.desc || d.title} */`);
  L.push(`import { definePart, event, t } from '@agentflow/sdk';`);
  if (d.lens) L.push(`import { lensSeam } from '@agentflow/sdk-diagram';`);
  if (d.panel) L.push(`import { panelSeam } from '@agentflow/console';`);
  L.push('');
  for (const e of d.events) {
    const p = parseFields(e.fields);
    const fs = Object.entries(p.fields).map(([k, f]) => `${k}: ${f.required ? `t.${f.type === 'list' ? 'list()' : f.type === 'map' ? 'map()' : f.type}` : `t.opt(t.${f.type === 'list' ? 'list()' : f.type === 'map' ? 'map()' : f.type})`}`).join(', ');
    L.push(`export const ${evName(e)} = event('${typeOf(d, e.name)}', { ${fs} },`);
    L.push(`  { title: '${e.name}', example: ${JSON.stringify(exampleOf(p.fields))} });`);
  }
  if (d.events.length) L.push('');
  L.push(`export const plugin = definePart({`);
  L.push(`  id: 'plugin:${d.id}', title: ${JSON.stringify(d.title)}, version: '0.1.0', kind: 'plugin', source: 'plugin:${d.id}',`);
  L.push(`  desc: ${JSON.stringify(d.desc)},`);
  if (d.events.length) L.push(`  events: [${d.events.map(evName).join(', ')}],`);
  if (d.listens.length) L.push(`  subscribes: ${JSON.stringify(d.listens)},`);
  if (implementsOf(d).length) L.push(`  implements: ${JSON.stringify(implementsOf(d))},`);
  L.push(`  setup(ctx) {`);
  for (const p of d.listens) L.push(`    ctx.port.subscribe('${p}', (e) => { /* react to e.type and e.payload */ });`);
  if (d.lens) L.push(`    ctx.port.contribute(lensSeam, '${d.id}', { id: '${d.id}', name: ${JSON.stringify(d.lens)}, line: (step) => ({ text: step }) });`);
  if (d.panel) L.push(`    ctx.port.contribute(panelSeam, '${d.id}', { id: '${d.id}', name: ${JSON.stringify(d.title)}, order: 90, Panel: MyPanel });`);
  L.push(`    return {};`);
  L.push(`  },`);
  L.push(`});`);
  return L.join('\n');
}

export function manifestOf(d: Draft) {
  return {
    id: d.id, version: '0.1.0', kind: d.kind, title: d.title, description: d.desc,
    events: d.events.map((e) => ({ type: typeOf(d, e.name), fields: parseFields(e.fields).fields })),
    subscribes: d.listens, implements: implementsOf(d),
    permissions: d.kind === 'declarative' ? [] : d.kind === 'process' ? ['Runs as you'] : ['Runs as you', 'Runs code in the console'],
  };
}

/** Build a real SDK part from the draft. */
export function buildPart(d: Draft): SdkPlugin<{ store: Store<PluginRuntime>; send(name: string): boolean }> {
  const evs = d.events.map((e) => { const p = parseFields(e.fields); return event(typeOf(d, e.name), p.fields as Shape, { title: e.name, example: exampleOf(p.fields) }); });
  const id = 'plugin:' + d.id;
  return definePart({
    id, title: d.title, version: '0.1.0', kind: 'plugin', source: id, desc: d.desc || d.title,
    requires: [...(d.lens ? ['diagram'] : []), ...(d.panel ? ['console'] : [])],
    events: evs, subscribes: d.listens, implements: implementsOf(d),
    setup(ctx: PartContext) {
      const store = createStore<PluginRuntime>({ received: [], sent: 0 });
      for (const p of d.listens) {
        ctx.port.subscribe(p, (e) => store.set((s) => ({ ...s, received: [{ type: e.type, source: e.source, time: e.time, payload: e.payload as Record<string, unknown> }, ...s.received].slice(0, 30) })));
      }
      const send = (name: string) => {
        const ev = evs.find((x) => x.type === typeOf(d, name));
        if (!ev) return false;
        const out = ctx.port.publish(ev, { ...(ev.example || {}) } as Record<string, unknown>);
        if (out) store.set((s) => ({ ...s, sent: s.sent + 1 }));
        return !!out;
      };
      if (d.lens) ctx.port.contribute('diagram.lens', d.id, { id: d.id, name: d.lens, from: 'plugin ' + d.id, line: (step: string) => ({ text: `${d.lens.toLowerCase()} for ${step}` }) });
      if (d.panel) ctx.port.contribute('console.panel', d.id, { id: d.id, name: d.title, order: 90, from: 'plugin ' + d.id, Panel: makePanel(d, store, send) });
      return { store, send };
    },
  });
}

export const pluginTried = event('creator.plugin.tried', { plugin: t.string, events: t.number, text: t.opt(t.string) },
  { title: 'A plugin from the creator was started in this console', example: { plugin: 'deploy-notes', events: 1 } });
export const pluginPublished = event('creator.plugin.published', { plugin: t.string, text: t.opt(t.string) },
  { title: 'A plugin from the creator was added to the plugin listing', example: { plugin: 'deploy-notes' } });

interface PluginsLike { manifest(id: string): unknown; publish(m: unknown): void; install(i: { id: string }): boolean }

function setup(ctx: PartContext) {
  const { sdk, port } = ctx;
  const store = createStore<CreatorState>({ draft: { ...TEMPLATES[0].draft, events: TEMPLATES[0].draft.events.map((e) => ({ ...e })), listens: [...TEMPLATES[0].draft.listens] }, tried: null, published: [] });
  const notify = (text: string) => { if (ctx.has('ui')) port.request('ui.toast', { text }); };
  const seams = () => sdk.catalog.seams().map((s) => s.id);
  const taken = (id: string) => {
    const s = store.get();
    if (s.tried === id) return false;
    return sdk.parts().some((p) => p.id === 'plugin:' + id) || (ctx.has('plugins') && !!ctx.use<PluginsLike>('plugins').manifest(id) && !s.published.includes(id));
  };
  const problems = () => check(store.get().draft, taken, seams());
  const untry = () => { const s = store.get(); if (s.tried) { sdk.remove('plugin:' + s.tried); store.patch({ tried: null }); } };
  ctx.onStop(untry);

  const api = ctx.commands({
    edit: command<{ draft: Partial<Draft> }, void>({
      title: 'Change the plugin draft', fields: { draft: t.object() },
      run({ draft }) { store.set((s) => ({ ...s, draft: { ...s.draft, ...draft } })); },
    }),
    template: command<{ id: string }, boolean>({
      title: 'Start from a template', fields: { id: t.string }, cli: 'agentflow plugin new --template ID', mcp: 'agentflow_plugin_new',
      line: (i) => `agentflow plugin new --template ${i.id}`,
      run({ id }) {
        const tp = TEMPLATES.find((x) => x.id === id);
        if (!tp) return false;
        untry();
        store.patch({ draft: { ...tp.draft, events: tp.draft.events.map((e) => ({ ...e })), listens: [...tp.draft.listens] } });
        return true;
      },
    }),
    try: command<void, boolean>({
      title: 'Try the plugin in this console', desc: 'Builds an SDK part from the draft and starts it. The catalog checks its contract like any other plugin.', write: true,
      cli: 'agentflow plugin dev', mcp: 'agentflow_plugin_new', line: () => `agentflow plugin dev ./${store.get().draft.id}`,
      run() {
        const ps = problems();
        if (ps.length) { notify(`Fix ${ps.length} problem${ps.length > 1 ? 's' : ''} first.`); return false; }
        untry();
        const d = store.get().draft;
        const add = sdk.add(buildPart(d));
        if (!add.ok) { notify(add.reason || 'The plugin could not be added.'); return false; }
        const out = sdk.startPart('plugin:' + d.id);
        if (!out.ok) { sdk.remove('plugin:' + d.id); notify(`${d.id} did not start. ${out.reason || ''}`); return false; }
        store.patch({ tried: d.id });
        port.publish(pluginTried, { plugin: d.id, events: d.events.length, text: d.id });
        notify(`${d.id} is running in this console. ${implementsOf(d).length ? 'Look for what it added.' : 'Send its events from the creator.'}`);
        return true;
      },
    }),
    stopTrying: command<void, void>({ title: 'Stop the plugin being tried', run() { untry(); } }),
    send: command<{ name: string }, boolean>({
      title: 'Publish one of the tried plugin\'s events', fields: { name: t.string },
      run({ name }) {
        const s = store.get();
        if (!s.tried) return false;
        return sdk.use<{ send(n: string): boolean }>('plugin:' + s.tried).send(name);
      },
    }),
    publish: command<void, boolean>({
      title: 'Publish to the plugin listing', desc: 'In the product this opens a pull request on the marketplace repository. Here it adds the plugin to the listing.', write: true,
      cli: 'agentflow plugin publish', mcp: 'agentflow_plugin_publish', line: () => `agentflow plugin publish ./${store.get().draft.id}`,
      run() {
        const ps = problems();
        if (ps.length || !ctx.has('plugins')) return false;
        const d = store.get().draft;
        untry();
        const m = manifestOf(d);
        ctx.use<PluginsLike>('plugins').publish({ id: d.id, ver: '0.1.0', kind: d.kind, src: 'you, from the plugin creator', hash: 'sha256:local…build', desc: d.desc || d.title, perm: m.permissions, adds: [...(d.lens ? [`Lens: ${d.lens}`] : []), ...(d.panel ? [`Panel: ${d.title}`] : []), ...d.events.map((e) => `Event: ${typeOf(d, e.name)}`)], part: buildPart(d) });
        store.set((s) => ({ ...s, published: [...s.published, d.id] }));
        port.publish(pluginPublished, { plugin: d.id, text: d.id });
        notify(`${d.id} is in the marketplace list. Install it from the Plugins page.`);
        return true;
      },
    }),
  });

  return {
    store,
    ...api,
    problems,
    source: () => sourceOf(store.get().draft),
    manifest: () => manifestOf(store.get().draft),
    runtime: () => { const s = store.get(); return s.tried && sdk.has('plugin:' + s.tried) ? sdk.use<{ store: Store<PluginRuntime> }>('plugin:' + s.tried).store : null; },
    seams,
  };
}

export type CreatorApi = ReturnType<typeof setup>;

export const creatorPart = definePart<CreatorApi>({
  id: 'creator',
  title: 'Plugin creator',
  version: '0.1.0',
  desc: 'sdk-plugin-creator: scaffold a plugin from a form, check its contract, try it live and publish it.',
  events: [pluginTried, pluginPublished],
  setup,
});
