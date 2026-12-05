// The Plugins page as data (docs/design/ui/plugins.md): the typed "plugins" state of the event
// stream in, what the page shows out. Nothing here touches the document, so the same functions
// serve the page, the rail's count and the tests.
//
// A plugin's own text (name, description, deny message) is untrusted: it is shortened to one
// line here and always drawn as text, never as markup, and never read as an instruction.
import type { ApprovalsState, PluginsState } from '../../contracts/wire.gen';

const count = (value: number): number => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const time = (value: string | undefined): number => { const at = Date.parse(value ?? ''); return Number.isFinite(at) && at > 0 ? at : 0; };
const pick = <T extends string, F extends string>(value: string, known: readonly T[], fallback: F): T | F => known.find((entry) => entry === value) ?? fallback;
const words = (value: string): string => value.replaceAll('_', ' ');
export const plural = (n: number, one: string, many = one + 's'): string => n + ' ' + (n === 1 ? one : many);

/** Text of several lines, as it is: only a character that hides or reorders text is replaced, so the reader sees it was there. */
function block(value: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const lines = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '\ufffd');
  return lines.length > max ? lines.slice(0, max) + '\n…' : lines;
}
/** Display text from a plugin: one line, no control characters, bounded. */
function shown(value: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const line = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return line.length > max ? line.slice(0, max - 1) + '…' : line;
}

const STATES = ['installed', 'starting', 'running', 'degraded', 'backoff', 'failed', 'stopping', 'stopped', 'removed'] as const;
export type PluginState = typeof STATES[number] | 'unknown' | '';
const TIERS = ['declarative', 'process', 'builtin'] as const;
export type Tier = typeof TIERS[number] | 'unknown';
const POINTS = ['handler', 'permission_rule'] as const;
// manifest.Manifest.ID: the form that names the Settings group plugins.<id>.
const ID_FORM = /^[a-z][a-z0-9-]{0,38}[a-z0-9]$/;
const HASH_FORM = /^sha256:[0-9a-f]{64}$/;
const PLAIN_CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const NAME_PATTERN = /^[a-z0-9*][a-z0-9_.*-]{0,95}$/;
export const MAX_LETTERS = 20; // MaxPluginLetters
const CRASH_LOOP = 5;          // restarts in 10 minutes before "failed" (ADR, "Phase 5 limits")

// Event patterns, event types and command names are identifiers. One that is not is left out
// rather than shown.
const names = (values: readonly string[]): string[] => [...new Set(values.filter((item) => NAME_PATTERN.test(item)))];

export interface Extension {
  readonly point: typeof POINTS[number]; readonly name: string;
  readonly on: readonly string[]; readonly invokes: readonly string[]; readonly annotates: boolean; readonly deny: string;
}
export interface Permissions { readonly subscribe: readonly string[]; readonly publish: readonly string[]; readonly invoke: readonly string[] }
export interface Plugin {
  readonly id: string; readonly valid: boolean; readonly name: string; readonly description: string; readonly version: string;
  readonly tier: Tier; readonly hash: string; readonly installed: number; readonly enabled: boolean; readonly disabledHere: boolean;
  readonly state: PluginState; readonly code: string; readonly since: number; readonly restarts: number; readonly retry: number;
  readonly delivered: number; readonly deadLetters: number; readonly dropped: number; readonly invocations: number; readonly published: number;
  readonly extensions: readonly Extension[]; readonly permissions: Permissions;
}
export interface Letter { readonly key: string; readonly plugin: string; readonly event: string; readonly type: string; readonly code: string; readonly at: number }
export interface Plugins {
  readonly host: boolean;
  /** Why every plugin write is held and no plugin starts (the personal config.yml cannot be read). It can quote that file, so the page shows it as data. */
  readonly held: string;
  readonly plugins: readonly Plugin[];
  readonly letters: readonly Letter[];
}

export function pluginsModel(state: PluginsState): Plugins {
  const seen = new Set<string>();
  const plugins: Plugin[] = [];
  for (const item of state.plugins) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    const extensions: Extension[] = [];
    for (const extension of item.extensions) {
      const point = POINTS.find((known) => known === extension.point);
      if (!point) continue;
      extensions.push({ point, name: shown(extension.name, 64), on: names(extension.on), invokes: names(extension.invokes), annotates: extension.annotates, deny: shown(extension.deny, 512) });
    }
    plugins.push({
      id: item.id, valid: ID_FORM.test(item.id),
      name: shown(item.name, 64) || item.id, description: shown(item.description, 512),
      version: shown(item.version, 40), tier: pick(item.tier, TIERS, 'unknown'),
      hash: HASH_FORM.test(item.hash) ? item.hash : '', installed: time(item.installed_at),
      enabled: item.enabled, disabledHere: item.disabled_here,
      state: pick(item.state, STATES, item.state ? 'unknown' : ''), code: item.code,
      since: time(item.since), restarts: count(item.restarts), retry: time(item.retry_at),
      delivered: count(item.delivered), deadLetters: count(item.dead_letters), dropped: count(item.dropped),
      invocations: count(item.invocations), published: count(item.published),
      extensions,
      permissions: { subscribe: names(item.permissions.subscribe), publish: names(item.permissions.publish), invoke: names(item.permissions.invoke) },
    });
  }
  const letterIDs = new Set<string>();
  const letters: Letter[] = [];
  for (const letter of state.dead_letters) {
    if (!letter.plugin || letters.length >= MAX_LETTERS) continue;
    const key = letter.plugin + '/' + letter.event_id + '/' + letter.time;
    if (letterIDs.has(key)) continue;
    letterIDs.add(key);
    letters.push({ key, plugin: letter.plugin, event: letter.event_id, type: NAME_PATTERN.test(letter.event_type) ? letter.event_type : '', code: letter.code, at: time(letter.time) });
  }
  return { host: state.host, held: block(state.held, 4000), plugins, letters };
}

export interface StateView { readonly label: string; readonly tone: '' | 'good' | 'warn' | 'bad'; readonly attention: boolean }
/**
 * One tag and one mark per plugin. The label carries the meaning; the tone and the mark's shape
 * repeat it. `attention` marks what the rail counts.
 */
export const STATE_VIEWS: Readonly<Record<PluginState, StateView>> = {
  '': { label: 'Not running', tone: '', attention: false },
  installed: { label: 'Not enabled', tone: '', attention: false },
  starting: { label: 'Starting', tone: '', attention: false },
  running: { label: 'Running', tone: 'good', attention: false },
  degraded: { label: 'Degraded', tone: 'warn', attention: true },
  backoff: { label: 'Restarting', tone: 'warn', attention: true },
  failed: { label: 'Failed', tone: 'bad', attention: true },
  stopping: { label: 'Stopping', tone: '', attention: false },
  stopped: { label: 'Stopped', tone: '', attention: false },
  removed: { label: 'Removed', tone: '', attention: false },
  unknown: { label: 'Unknown state', tone: '', attention: false },
};

// Lifecycle codes are fixed identifiers (bus.PluginCode*), never a plugin's own error text.
// Each has a short clause that completes "It …".
const CODES: ReadonlyMap<string, string> = new Map([
  ['exited', 'its program exited'],
  ['crashed', 'its program crashed'],
  ['timeout', 'a request to it timed out'],
  ['protocol', 'it sent a message Agentflow could not read'],
  ['ping', 'it stopped answering health checks'],
  ['launch', 'its program could not be started'],
  ['overflow', 'it fell behind and events were dropped'],
  ['crash_loop', 'it restarted ' + CRASH_LOOP + ' times in 10 minutes'],
  ['hash_mismatch', 'its installed files changed'],
  ['manifest_invalid', 'its installed manifest is no longer valid'],
]);
export function codeShort(code: string): string {
  if (!code || code === 'enabled' || code === 'disabled') return '';
  return CODES.get(code) ?? (PLAIN_CODE.test(code) ? 'reason code ' + code : 'the reason is not readable');
}
const sentence = (clause: string): string => (clause ? clause.charAt(0).toUpperCase() + clause.slice(1) + '.' : '');

// Dead letter codes (ADR, "Phase 5 Dead Letter Channel").
const LETTER_CODES: ReadonlyMap<string, string> = new Map([
  ['timeout', 'timed out'], ['crashed', 'the plugin crashed'], ['exited', 'the plugin exited'], ['protocol', 'unreadable reply'],
  ['action', 'an action failed'], ['rpc_error', 'the plugin returned an error'],
]);
export const letterShort = (code: string): string => LETTER_CODES.get(code) ?? (code && PLAIN_CODE.test(code) ? words(code) : 'unknown reason');

export const TIER_VIEWS: Readonly<Record<Tier, readonly [name: string, hint: string]>> = {
  declarative: ['Declarative', 'YAML rules that Agentflow reads. It runs no code of its own.'],
  process: ['Process', 'Its own program, started by the daemon. It runs as you.'],
  builtin: ['Built in', 'Part of Agentflow itself.'],
  unknown: ['Unknown tier', 'Agentflow does not know this kind of plugin.'],
};

export function clock(at: number, now: number, seconds = false): string {
  if (!at) return '';
  const format: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  if (seconds) format.second = '2-digit';
  if (new Date(at).toDateString() !== new Date(now).toDateString()) { format.month = 'short'; format.day = 'numeric'; }
  return new Date(at).toLocaleString([], format);
}
/** "1 min 05 s", as the approvals countdown reads. */
export function remaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60), seconds = total % 60;
  return minutes ? minutes + ' min ' + String(seconds).padStart(2, '0') + ' s' : seconds + ' s';
}

const AGAIN = 'It starts again when you change its settings, turn it off and on, or install it again.';
/** What the card says under the name: what the state means and what to do. One entry per state. */
const DETAILS: Readonly<Record<PluginState, (plugin: Plugin, host: boolean, now: number, why: string) => string>> = {
  '': (_plugin, host) => (host ? 'The plugin host has not reported this plugin yet.' : 'The plugin host is not running, so this plugin does not run.'),
  installed: () => 'Installed and turned off. It does nothing until you enable it.',
  starting: () => 'Agentflow is starting it.',
  running: (plugin) => (plugin.disabledHere ? 'Running, but turned off in this repository: it gets no events from here and cannot act here.' : ''),
  degraded: (plugin, _host, _now, why) => 'Running, but ' + (plugin.code === 'timeout' ? 'a delivery to it timed out' : plugin.code === 'ping' || !why ? 'it missed health checks' : why) + '. Agentflow restarts it if this continues.',
  backoff: (plugin, _host, now, why) => {
    const left = plugin.retry - now;
    const when = !plugin.retry ? 'Agentflow restarts it shortly.' : left > 0 ? 'Restarts in ' + remaining(left) + ' (at ' + clock(plugin.retry, now, true) + ').' : 'Restarting now.';
    const tries = plugin.restarts ? ' Restart ' + Math.min(plugin.restarts, CRASH_LOOP) + ' of ' + CRASH_LOOP + ' in 10 minutes.' : '';
    return (sentence(why) ? sentence(why) + ' ' : '') + when + tries;
  },
  failed: (plugin, _host, _now, why) => {
    if (plugin.code === 'hash_mismatch') return 'Its installed files changed after you installed it, so Agentflow will not run it. Check the plugin, then install it again from its folder.';
    if (plugin.code === 'manifest_invalid') return 'Its installed manifest is no longer valid, so Agentflow will not run it. Install it again from its folder.';
    if (plugin.code === 'crash_loop') return 'It restarted ' + CRASH_LOOP + ' times in 10 minutes, so Agentflow stopped it. ' + AGAIN;
    if (plugin.code === 'protocol') return 'It answered in a protocol version Agentflow does not speak, so Agentflow stopped it. ' + AGAIN;
    return (sentence(why) || 'It failed. No reason was recorded.') + ' Agentflow stopped it. ' + AGAIN;
  },
  stopping: () => 'Agentflow is stopping it.',
  stopped: (plugin) => (plugin.enabled ? 'Stopped with the daemon. It starts when the daemon starts.' : 'Turned off.'),
  removed: () => 'Removed. Its card leaves with the next update.',
  unknown: () => 'Agentflow reported a state this console does not know.',
};
export const detail = (plugin: Plugin, host: boolean, now: number): string => DETAILS[plugin.state](plugin, host, now, codeShort(plugin.code));
/** What the explanation rests on. The countdown changes its words every second; only a change of this is news. */
export const detailBasis = (plugin: Plugin): string => plugin.state + '|' + plugin.code + '|' + plugin.restarts + '|' + plugin.retry + '|' + plugin.disabledHere + '|' + plugin.enabled;

// Approvals a plugin's write waits for. requested_by is "plugin:<id>" for a plugin's request;
// the operation ID goes into a command the reader copies, so only an ID of the fixed form is used.
const OPERATION_FORM = /^op_[0-9a-f]{32}$/;
export function requester(value: string): string {
  const id = value.startsWith('plugin:') ? value.slice(7) : '';
  return ID_FORM.test(id) ? id : '';
}
export const approveCommand = (id: string): string => (OPERATION_FORM.test(id) ? 'agentflow plugin approve ' + id : '');
export interface Waiting {
  readonly id: string; readonly plugin: string; readonly action: string; readonly expires: number;
  /** The console daemon restarted after the plugin asked, so the plugin run that waited is gone. */
  readonly restarted: boolean;
}
export function pluginApprovals(state: ApprovalsState | null): Waiting[] {
  const seen = new Set<string>();
  const out: Waiting[] = [];
  for (const item of state?.open ?? []) {
    if (item.state !== 'pending' || item.expired) continue;
    const plugin = requester(item.requested_by);
    if (!plugin || !approveCommand(item.operation_id) || seen.has(item.operation_id)) continue;
    seen.add(item.operation_id);
    out.push({ id: item.operation_id, plugin, action: item.action, expires: time(item.expires_at), restarted: item.daemon_restarted });
  }
  return out;
}
/** Which requests wait, and which of them a restart left behind: the page is drawn again only when this changes. */
export const waitingKey = (items: readonly Waiting[]): string => items.map((item) => item.id + (item.restarted ? '!' : '')).join();
/** The name of what a plugin asked for, when the console has no name of its own for the action. */
export function plainAction(action: string): string {
  const plain = words(PLAIN_CODE.test(action) ? action : 'a write').replaceAll('.', ' ');
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

export const settingsRoute = (plugin: Plugin): string => (plugin.valid ? '#settings?group=' + encodeURIComponent('plugins.' + plugin.id) : '');
/** The name a failed delivery is listed under when its plugin is no longer installed. */
export const orphanName = (plugin: string): string => (ID_FORM.test(plugin) ? plugin : 'Unknown plugin');

/** How many plugins need a person: what the rail counts. */
export const attention = (state: Plugins): number => state.plugins.filter((plugin) => STATE_VIEWS[plugin.state].attention).length;

export function summary(state: Plugins): string {
  const total = state.plugins.length;
  if (!total) return '';
  const running = state.plugins.filter((plugin) => plugin.state === 'running' || plugin.state === 'degraded').length;
  const off = state.plugins.filter((plugin) => !plugin.enabled).length;
  const needs = attention(state);
  const failed = state.plugins.reduce((sum, plugin) => sum + plugin.deadLetters, 0);
  const parts = [plural(total, 'plugin') + ' installed', running + ' running'];
  // While config.yml cannot be read, nobody knows which plugins are turned off.
  if (off && !state.held) parts.push(off + ' turned off');
  if (needs) parts.push(needs === 1 ? '1 needs attention' : needs + ' need attention');
  if (failed) parts.push(plural(failed, 'failed delivery', 'failed deliveries') + ' since the daemon started');
  return parts.join(' · ') + '.';
}

/** Whether a restart counts down, so the page needs a clock. */
export const counting = (state: Plugins | null, now: number): boolean => !!state && state.plugins.some((plugin) => plugin.state === 'backoff' && plugin.retry > now);

/** What to say about a live change: lifecycle changes and new failures. */
export function changes(before: Plugins, after: Plugins): string[] {
  const old = new Map(before.plugins.map((plugin) => [plugin.id, plugin]));
  const out: string[] = [];
  for (const plugin of after.plugins) {
    const was = old.get(plugin.id);
    old.delete(plugin.id);
    if (!was) { out.push('Plugin ' + plugin.name + ' installed'); continue; }
    if (was.state !== plugin.state) {
      const why = codeShort(plugin.code);
      if (plugin.state === 'failed') out.push('Plugin ' + plugin.name + ' failed' + (why ? ': ' + why : ''));
      else if (plugin.state === 'backoff') out.push('Plugin ' + plugin.name + ' is restarting' + (why ? ': ' + why : ''));
      else if (plugin.state === 'degraded') out.push('Plugin ' + plugin.name + ' is degraded');
      else if (plugin.state === 'running') out.push('Plugin ' + plugin.name + ' is running');
      else if (plugin.state === 'stopped' || plugin.state === 'installed') out.push('Plugin ' + plugin.name + ' stopped');
    } else if (plugin.deadLetters > was.deadLetters) {
      out.push('Plugin ' + plugin.name + ': ' + plural(plugin.deadLetters - was.deadLetters, 'delivery', 'deliveries') + ' failed');
    }
    if (!before.held && !after.held && was.enabled !== plugin.enabled && was.state === plugin.state) out.push('Plugin ' + plugin.name + (plugin.enabled ? ' enabled' : ' turned off'));
  }
  for (const gone of old.values()) out.push('Plugin ' + gone.name + ' removed');
  if (before.host && !after.host) out.push('The plugin host stopped');
  // Said first: it explains every other change of that moment.
  if (!before.held && after.held) out.unshift('Your personal config.yml cannot be read. No plugin starts and plugin writes are held');
  if (before.held && !after.held) out.unshift('Your personal config.yml can be read again. Plugins start and plugin writes are no longer held');
  return out;
}
/** The requests that are new since `before`, as sentences. A request a restart left behind is not news. */
export function waitingChanges(before: readonly Waiting[], after: readonly Waiting[], state: Plugins): string[] {
  const known = new Set(before.map((item) => item.id));
  return after.filter((item) => !item.restarted && !known.has(item.id))
    .map((item) => 'Plugin ' + (state.plugins.find((plugin) => plugin.id === item.plugin)?.name || item.plugin) + ' waits for your approval');
}
/** At most three changes in one announcement, then how many more. "" when there is nothing to say. */
export function said(sentences: readonly string[]): string {
  if (!sentences.length) return '';
  const first = sentences.slice(0, 3);
  if (sentences.length > first.length) first.push('and ' + plural(sentences.length - first.length, 'more change'));
  return first.join('. ') + '.';
}
