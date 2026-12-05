/** The repository-backed draft: file descriptions and compositions use the classic endpoints. */
import { createStore } from '../core';
import type { ConfigurationFile, HostApi } from '../../console/host';
import type { Branch, Schema, Values } from './types';
export type { Schema } from './types';
import { announce } from '../../console/live/announce';

export interface RealDocument { value: unknown; schema: Schema }
export interface RealDraft { content: string; base_digest: string }
interface Change { path: string; before: RealDraft | null; after: RealDraft | null }
export interface RealState { root: string; files: ConfigurationFile[]; documents: Record<string, RealDocument>; originals: Record<string, RealDocument>; drafts: Record<string, RealDraft>; undo: Change[]; redo: Change[]; status: 'idle' | 'loading' | 'ready' | 'error'; error: string; busy: boolean }
const storageKey = 'agentflow.drafts:' + new URL('../', location.href).pathname;

export function realConfig(host: HostApi) {
  const store = createStore<RealState>({ root: '', files: [], documents: {}, originals: {}, drafts: {}, undo: [], redo: [], status: 'loading', error: '', busy: false });
  let revision = 0, seen = 0, restored = false, active = false, pending = Promise.resolve();
  let storageFailed = false, publishing = false;
  function persist() {
    const s = store.get();
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      const previous = saved.root === s.root ? saved : {};
      localStorage.setItem(storageKey, JSON.stringify({ ...previous, root: s.root, files: Object.entries(s.drafts) }));
      storageFailed = false;
    } catch { storageFailed = true; store.patch({ error: 'Could not save your draft in this browser.' }); }
  }
  function restore(root: string): Record<string, RealDraft> {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (!saved || saved.root !== root || !Array.isArray(saved.files)) return {};
      return Object.fromEntries(saved.files.filter((row: unknown) => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1]?.content === 'string' && typeof row[1]?.base_digest === 'string'));
    } catch { return {}; }
  }
  async function describe(file: ConfigurationFile, draft: RealDraft): Promise<RealDocument> {
    return host.request<RealDocument>('api/document', { path: file.path, content: draft.content, base_digest: draft.base_digest });
  }
  async function load() {
    const state = host.store.get(), loaded = state.loaded;
    if (!loaded || !state.loadedAt || state.loadedAt === seen) return;
    const reloading = seen !== 0;
    seen = state.loadedAt;
    if (!Array.isArray(loaded.config?.files)) { revision++; store.patch({ root: loaded.root || '', files: [], documents: {}, originals: {}, status: 'error', error: 'The checkout did not provide its configuration files. Use Resync to try again.' }); return; }
    const current = ++revision, root = loaded.root || '', files = loaded.config?.files || [];
    const changedRoot = !!store.get().root && store.get().root !== root;
    const drafts = restored ? store.get().drafts : restore(root); restored = true;
    store.patch({ root, files, drafts, status: active ? 'loading' : 'idle', error: '', ...(changedRoot ? { documents: {}, originals: {}, undo: [], redo: [] } : {}) });
    if (!active) return;
    const documents: Record<string, RealDocument> = {}, originals: Record<string, RealDocument> = {};
    const errors: string[] = [];
    await Promise.all(files.filter((f) => f.editable && f.digest).map(async (file) => {
      const draft = drafts[file.path] || { content: file.content || '', base_digest: file.digest || '' };
      if (draft.base_digest !== file.digest) { errors.push(file.path + ': checkout changed; recover or discard your draft.'); return; }
      try {
        const doc = await describe(file, draft);
        documents[file.path] = doc;
        originals[file.path] = drafts[file.path] ? await describe(file, { content: file.content || '', base_digest: file.digest || '' }) : doc;
      } catch (e) { errors.push(file.path + ': ' + (e instanceof Error ? e.message : String(e))); }
    }));
    if (revision === current) { store.patch({ documents, originals, status: 'ready', error: errors.join('\n') }); if (reloading) announce('Repository configuration reloaded.'); }
  }
  function edit(path: string, keys: string[], value: unknown): Promise<void> {
    const run = async () => {
      const current = store.get(), file = current.files.find((f) => f.path === path);
      if (!file?.editable || !file.digest) { const error = 'This file is not editable.'; store.patch({ error }); throw new Error(error); }
      const draft = current.drafts[path] || { content: file.content || '', base_digest: file.digest };
      if (draft.base_digest !== file.digest) { const error = 'The checkout changed. Recover or discard the draft first.'; store.patch({ error }); throw new Error(error); }
      store.patch({ busy: true, error: '' });
      const started = revision;
      try {
        const body: Record<string, unknown> = { path, content: draft.content, base_digest: draft.base_digest, keys, operation: value === undefined ? 'remove' : 'set' };
        if (value !== undefined) body.value = value;
        const result = await host.request<{ content: string }>('api/document/edit', body);
        if (typeof result.content !== 'string') throw new Error('The server returned no editable source.');
        const next = { ...draft, content: result.content }, doc = await describe(file, next);
        if (started !== revision || store.get().root !== current.root || store.get().files.find((item) => item.path === path)?.digest !== file.digest) throw new Error('The checkout changed while staging this edit.');
        const drafts = { ...store.get().drafts };
        if (next.content === (file.content || '')) delete drafts[path]; else drafts[path] = next;
        const change = { path, before: current.drafts[path] || null, after: drafts[path] || null };
        store.patch({ drafts, documents: { ...store.get().documents, [path]: doc }, undo: [...store.get().undo, change], redo: [] }); persist();
      } catch (e) { store.patch({ error: e instanceof Error ? e.message : String(e) }); throw e; }
      finally { store.patch({ busy: false }); }
    };
    const next = pending.then(run); pending = next.catch(() => {}); return next;
  }
  function switchProvider(role: string, value: string): Promise<void> {
    const path = '.agentflow/config.yml';
    const run = async () => {
      const current = store.get(), file = current.files.find((f) => f.path === path);
      if (!file?.editable || !file.digest) { const error = 'The repository configuration is not editable.'; store.patch({ error }); throw new Error(error); }
      const draft = current.drafts[path] || { content: file.content || '', base_digest: file.digest };
      if (draft.base_digest !== file.digest) { const error = 'The checkout changed. Recover or discard the draft first.'; store.patch({ error }); throw new Error(error); }
      const started = revision; store.patch({ busy: true, error: '' });
      try {
        const result = await host.request<{ content: string }>('api/compose', { path, content: draft.content, base_digest: draft.base_digest, role, operation: 'select', value });
        if (typeof result.content !== 'string') throw new Error('The server returned no editable source.');
        const next = { ...draft, content: result.content }, doc = await describe(file, next);
        if (started !== revision || store.get().root !== current.root || store.get().files.find((item) => item.path === path)?.digest !== file.digest) throw new Error('The checkout changed while staging this edit.');
        const drafts = { ...store.get().drafts };
        if (next.content === (file.content || '')) delete drafts[path]; else drafts[path] = next;
        const change = { path, before: current.drafts[path] || null, after: drafts[path] || null };
        store.patch({ drafts, documents: { ...store.get().documents, [path]: doc }, undo: [...store.get().undo, change], redo: [] }); persist();
      } catch (e) { store.patch({ error: e instanceof Error ? e.message : String(e) }); throw e; }
      finally { store.patch({ busy: false }); }
    };
    const next = pending.then(run); pending = next.catch(() => {}); return next;
  }
  async function move(direction: 'undo' | 'redo') {
    const state = store.get(), list = state[direction], change = list[list.length - 1];
    if (!change || state.busy) return;
    const file = state.files.find((f) => f.path === change.path), target = direction === 'undo' ? change.before : change.after;
    const base = change.before?.base_digest || change.after?.base_digest;
    if (!file?.digest || !base || base !== file.digest || (target && target.base_digest !== file.digest)) { store.patch({ error: 'The checkout changed; this draft cannot be restored automatically.' }); return; }
    store.patch({ busy: true, error: '' });
    try {
      const doc = await describe(file, target || { content: file.content || '', base_digest: file.digest });
      const drafts = { ...store.get().drafts }; if (target) drafts[change.path] = target; else delete drafts[change.path];
      const next = store.get();
      store.patch({ drafts, documents: { ...next.documents, [change.path]: doc },
        undo: direction === 'undo' ? next.undo.slice(0, -1) : [...next.undo, change],
        redo: direction === 'redo' ? next.redo.slice(0, -1) : [...next.redo, change] }); persist();
    } catch (e) { store.patch({ error: e instanceof Error ? e.message : String(e) }); }
    finally { store.patch({ busy: false }); }
  }
  function published(path: string, content: string) {
    const current = store.get();
    if (current.drafts[path]?.content !== content) return;
    const drafts = { ...current.drafts }; delete drafts[path];
    const documents = { ...current.documents }, original = current.originals[path];
    if (original) documents[path] = original; else delete documents[path];
    store.patch({ drafts, documents, undo: current.undo.filter((c) => c.path !== path), redo: current.redo.filter((c) => c.path !== path) }); persist();
  }
  async function discard(path: string) {
    const current = store.get(), file = current.files.find((f) => f.path === path);
    if (!file?.digest || !file.editable || current.busy) return;
    store.patch({ busy: true, error: '' });
    try {
      const doc = await describe(file, { content: file.content || '', base_digest: file.digest });
      const state = store.get(), drafts = { ...state.drafts }; delete drafts[path];
      store.patch({ drafts, documents: { ...state.documents, [path]: doc }, originals: { ...state.originals, [path]: doc }, undo: state.undo.filter((c) => c.path !== path), redo: state.redo.filter((c) => c.path !== path) }); persist();
    } catch (e) { store.patch({ error: e instanceof Error ? e.message : String(e) }); }
    finally { store.patch({ busy: false }); }
  }
  const protect = (event: Event) => { if (store.get().busy || Object.keys(store.get().drafts).length) { event.preventDefault(); const warning = 'The configuration changed on disk. Save or discard your edits, then use Resync to load it.'; store.patch({ error: warning }); announce(warning); } };
  const protectUnload = (event: BeforeUnloadEvent) => { if (storageFailed && Object.keys(store.get().drafts).length) { event.preventDefault(); event.returnValue = ''; } };
  window.addEventListener('agentflow-before-config-reload', protect);
  window.addEventListener('beforeunload', protectUnload);
  const unsubscribe = host.store.subscribe(() => { void load(); });
  void load();
  return { store, edit, switchProvider,
    /** A publication of a staged edit started or ended. */
    setPublishing(on: boolean) { publishing = on; },
    /** What a navigation away would lose: a publication under way, or a staged edit the browser could not store. */
    leaving: () => ({ saveInProgress: publishing, hasUnsavedDrafts: storageFailed && Object.keys(store.get().drafts).length > 0 }), activate() { if (!active) { active = true; seen = 0; void load(); } }, undo: () => move('undo'), redo: () => move('redo'), discard, published, stop() { revision++; unsubscribe(); window.removeEventListener('agentflow-before-config-reload', protect); window.removeEventListener('beforeunload', protectUnload); } };
}
export type RealConfig = ReturnType<typeof realConfig>;

/** Map the server's parsed documents into the paths used by the diagram. */
export function realValues(documents: Record<string, RealDocument>, branch: string): Values {
  const values: Values = {};
  const flatten = (value: unknown, path: string) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) flatten(child, path ? path + '/' + key : key);
    } else if (path) values[path] = value;
  };
  for (const [file, doc] of Object.entries(documents)) {
    const prefix = file === '.agentflow/config.yml' ? '' : file === '.agentflow/releases.yml' ? '@releases/' : file === 'flow-map.yml' ? '@flow-map/' : '';
    if (prefix || file === '.agentflow/config.yml') flatten(doc.value, prefix.replace(/\/$/, ''));
  }
  // Only branches actually named by the checkout's files are added to the graph.
  const defaultName = values['@releases/default_branch'];
  const base = values['worktree/base'];
  const branches: Branch[] = [];
  if (typeof defaultName === 'string' && defaultName) branches.push({ name: defaultName, role: 'default', pre: '', from: null, target: null, rules: {} });
  if (typeof base === 'string' && base && base !== defaultName) branches.push({ name: base, role: 'integration', pre: '', from: null, target: null, rules: {} });
  // The worktree branch is identified as such, not claimed to be a release branch.
  if (branch && branch !== base && branch !== defaultName) branches.push({ name: branch, role: 'work', pre: '', from: null, target: null, rules: {} });
  values['@releases/branches'] = branches;
  values['@pipeline/jobs'] = [];
  return values;
}

export function effectiveValues(core: Record<string, unknown> | undefined): Values {
  const values: Values = {};
  const flatten = (value: unknown, path: string) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) flatten(child, path ? path + '/' + key : key);
    } else if (path) values[path] = value;
  };
  flatten(core, '');
  return values;
}
