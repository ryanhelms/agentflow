/**
 * SDK part "plugins": install, turn on, turn off and remove plugins. A plugin is itself an SDK
 * part of kind `plugin`: it announces its events (under `plugin.<id>.`), the patterns it listens
 * to and the seams it plugs into, and the catalog holds it to that.
 *
 * Plugins belong to the person, start off, and are checked against their published hash before
 * install. A code plugin runs as the person and is not sandboxed, so turning one on asks first
 * (the interface does that; this part only records the decision). Safe mode stops every plugin
 * for the session without forgetting which were on.
 *
 * GoF: Facade over the kernel's add, start, stop and remove. EIP: Control Bus.
 */
import { command, createStore, definePart, event, t, type PartContext, type SdkPlugin } from '../core';

export type PluginKind = 'code' | 'process' | 'declarative';

export interface Manifest {
  id: string;
  ver: string;
  kind: PluginKind;
  src: string;
  hash: string;
  desc: string;
  /** What it may do, in words, shown before install and before it is turned on. */
  perm: string[];
  /** What it adds to the console, in words. */
  adds: string[];
  /** The plugin's SDK part. Its id is `plugin:<id>`. */
  part: SdkPlugin<any>;
}

export interface Installed { id: string; on: boolean }
export interface PluginsState { installed: Installed[]; safe: boolean }

const P = { plugin: t.string, version: t.opt(t.string), text: t.opt(t.string) };
export const pluginInstalled = event('plugins.plugin.installed', P, { title: 'A plugin was installed', desc: 'It starts off.', example: { plugin: 'owners-lens', version: '0.2.0' } });
export const pluginRemoved = event('plugins.plugin.removed', P, { title: 'A plugin was removed', example: { plugin: 'owners-lens' } });
export const pluginEnabled = event('plugins.plugin.enabled', P, { title: 'A plugin was turned on', example: { plugin: 'ci-cost' } });
export const pluginDisabled = event('plugins.plugin.disabled', P, { title: 'A plugin was turned off', example: { plugin: 'ci-cost' } });
export const safeModeChanged = event('plugins.safemode.changed', { on: t.boolean }, { title: 'Safe mode was turned on or off', example: { on: true } });

export const partId = (id: string) => 'plugin:' + id;

export function makePluginsPart(listing: Manifest[], installed: string[]) {
  function setup(ctx: PartContext) {
    const { port, sdk } = ctx;
    const known = new Map<string, Manifest>(listing.map((m) => [m.id, m]));
    const store = createStore<PluginsState>({ installed: installed.map((id) => ({ id, on: false })), safe: false });
    for (const id of installed) { const m = known.get(id); if (m) sdk.add(m.part); }
    const notify = (text: string) => { if (ctx.has('ui')) port.request('ui.toast', { text }); };
    const entry = (id: string) => store.get().installed.find((x) => x.id === id);
    const setOn = (id: string, on: boolean) => store.set((s) => ({ ...s, installed: s.installed.map((x) => (x.id === id ? { ...x, on } : x)) }));
    // when this part stops, the plugins it started stop too
    ctx.onStop(() => { for (const x of store.get().installed) sdk.remove(partId(x.id)); });

    const api = ctx.commands({
      install: command<{ id: string }, boolean>({
        title: 'Install a plugin', desc: 'Checks the hash and the build attestation first. The plugin starts off.', write: true,
        cli: 'agentflow plugin install ID', mcp: 'agentflow_plugin', fields: { id: t.string }, line: (i) => `agentflow plugin install ${i.id}`,
        run({ id }) {
          const m = known.get(id);
          if (!m || entry(id)) return false;
          sdk.add(m.part);
          store.set((s) => ({ ...s, installed: [...s.installed, { id, on: false }] }));
          port.publish(pluginInstalled, { plugin: id, version: m.ver, text: `${id} ${m.ver}` });
          return true;
        },
      }),
      remove: command<{ id: string }, boolean>({
        title: 'Remove a plugin', write: true, cli: 'agentflow plugin remove ID', mcp: 'agentflow_plugin', fields: { id: t.string }, line: (i) => `agentflow plugin remove ${i.id}`,
        run({ id }) {
          if (!entry(id)) return false;
          const out = sdk.remove(partId(id));
          if (!out.ok) { notify(out.reason || 'The plugin is still in use.'); return false; }
          store.set((s) => ({ ...s, installed: s.installed.filter((x) => x.id !== id) }));
          port.publish(pluginRemoved, { plugin: id, text: id });
          notify(`Removed ${id}.`);
          return true;
        },
      }),
      enable: command<{ id: string }, boolean>({
        title: 'Turn a plugin on', desc: 'A code plugin runs as you. The console asks before it calls this.', write: true,
        cli: 'agentflow plugin enable ID', mcp: 'agentflow_plugin', fields: { id: t.string }, line: (i) => `agentflow plugin enable ${i.id}`,
        run({ id }) {
          const x = entry(id), m = known.get(id);
          if (!x || !m || x.on) return false;
          setOn(id, true);
          if (!store.get().safe) {
            const out = sdk.startPart(partId(id));
            if (!out.ok) { setOn(id, false); notify(`${id} did not start. ${out.reason || ''}`); return false; }
          }
          port.publish(pluginEnabled, { plugin: id, text: id });
          notify(`${id} is on. Added: ${m.adds.join('; ')}.`);
          return true;
        },
      }),
      disable: command<{ id: string }, boolean>({
        title: 'Turn a plugin off', desc: 'What it added leaves the console at once.', write: true,
        cli: 'agentflow plugin disable ID', mcp: 'agentflow_plugin', fields: { id: t.string }, line: (i) => `agentflow plugin disable ${i.id}`,
        run({ id }) {
          const x = entry(id);
          if (!x || !x.on) return false;
          const out = sdk.stopPart(partId(id));
          if (!out.ok) { notify(out.reason || 'Another part still needs it.'); return false; }
          setOn(id, false);
          port.publish(pluginDisabled, { plugin: id, text: id });
          notify(`${id} is off. What it added is gone.`);
          return true;
        },
      }),
      safeMode: command<{ on: boolean }, void>({
        title: 'Safe mode', desc: 'Stops every plugin for this session. Turning it off starts the ones that were on.', write: true,
        cli: 'agentflow ui --safe-mode', mcp: 'agentflow_ui', fields: { on: t.boolean }, line: (i) => (i.on ? 'agentflow ui --safe-mode' : null),
        run({ on }) {
          if (store.get().safe === on) return;
          store.patch({ safe: on });
          for (const x of store.get().installed) if (x.on) { if (on) sdk.stopPart(partId(x.id)); else sdk.startPart(partId(x.id)); }
          port.publish(safeModeChanged, { on });
          notify(on ? 'Safe mode is on. No plugin runs.' : 'Safe mode is off.');
        },
      }),
    });

    return {
      store,
      ...api,
      manifest: (id: string) => known.get(id),
      installedList: (): Array<Manifest & Installed> => store.get().installed.map((x) => ({ ...(known.get(x.id) as Manifest), ...x })),
      marketList: (): Manifest[] => listing.filter((m) => !entry(m.id)),
      /** Add a plugin to the listing at runtime: one built in the plugin creator. */
      publish(m: Manifest) { known.set(m.id, m); if (!listing.some((x) => x.id === m.id)) listing.push(m); store.set((s) => ({ ...s })); },
    };
  }
  return definePart({
    id: 'plugins',
    title: 'Plugins',
    version: '0.1.0',
    desc: 'Install, turn on, turn off and remove plugins. Each plugin is an SDK part held to the contract it announces.',
    events: [pluginInstalled, pluginRemoved, pluginEnabled, pluginDisabled, safeModeChanged],
    setup,
  });
}

export type PluginsApi = ReturnType<ReturnType<typeof makePluginsPart>['setup']>;
