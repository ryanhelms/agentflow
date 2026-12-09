// The Harnesses page as data (docs/design/ui/harnesses.md): the typed "harnesses" state of the
// event stream in, what the page shows out. Nothing here touches the document.
//
// Text from the state (names, descriptions, fix text, sign-in methods, paths) is shortened to
// one line here and always drawn as text, never as markup. A command is offered to copy only
// when it is one plain line.
import type { HarnessesState, SignInStatus } from '../../contracts/wire.gen';

const count = (value: number): number => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const time = (value: string | undefined): number => { const at = Date.parse(value ?? ''); return Number.isFinite(at) && at > 0 ? at : 0; };
const pick = <T extends string, F extends string>(value: string, known: readonly T[], fallback: F): T | F => known.find((entry) => entry === value) ?? fallback;
const words = (value: string): string => value.replaceAll('_', ' ');
export const plural = (n: number, one: string, many = one + 's'): string => n + ' ' + (n === 1 ? one : many);
export const capital = (value: string): string => (value ? value.charAt(0).toUpperCase() + value.slice(1) : '');
// Control characters, line separators and the characters that reorder text (bidirectional controls).
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
const UNSAFE_ALL = new RegExp(UNSAFE.source + '+', 'g');
/** Display text from the state: one line, bounded. */
export function shown(value: string, max: number): string {
  const line = value.replace(UNSAFE_ALL, ' ').replace(/\s+/g, ' ').trim();
  return line.length > max ? line.slice(0, max - 1) + '…' : line;
}
/** One line of an install's output: its spacing kept, control characters shown as nothing. */
const outputLine = (value: string): string => { const line = value.replace(UNSAFE_ALL, ''); return line.length > 2100 ? line.slice(0, 2099) + '…' : line; };
// Text the reader copies into a shell: kept exactly, or not offered at all. Cutting or cleaning
// a command would change what it does.
const commandLine = (line: string): string => (line && line.length <= 512 && line === line.trim() && !UNSAFE.test(line) ? line : '');
// A sign-in command comes from what a harness answered, so the page checks it again before it
// offers it (the report already did): no shell syntax, and no variable in front that changes
// which program runs, what it loads or what it trusts (ADR, "Phase 6 fix text").
const SHELL_SYNTAX = /[;|&$`<>()'"\n\r]/;
const LOOKUP_NAMES: ReadonlySet<string> = new Set(['PATH', 'NODE_OPTIONS', 'NODE_PATH', 'PYTHONPATH', 'PYTHONSTARTUP', 'BASH_ENV', 'ENV', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'REQUESTS_CA_BUNDLE', 'GIT_SSH_COMMAND', 'GIT_SSH']);
function signInCommand(value: string): string {
  const line = commandLine(value);
  if (!line || SHELL_SYNTAX.test(line)) return '';
  const tokens = line.split(' ');
  let index = 0;
  for (; index < tokens.length; index++) {
    const assign = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(tokens[index] ?? '');
    const variable = assign?.[1];
    if (!variable) break;
    const name = variable.toUpperCase();
    if (variable !== name || LOOKUP_NAMES.has(name) || name.startsWith('LD_') || name.startsWith('DYLD_')) return '';
  }
  // Something must be left to run after the variables.
  return index < tokens.length && tokens[index] ? line : '';
}
/** A link is made only from an absolute https address without credentials. */
function httpsAddress(raw: string): string {
  if (!raw || raw.length > 2048 || UNSAFE.test(raw) || /\s/.test(raw)) return '';
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && url.hostname ? url.href : '';
  } catch { return ''; }
}

// harness.State. not_installed is not sent to the page; one that arrives anyway is left out.
const STATES = ['native', 'adapter_installed', 'adapter_available', 'needs_auth', 'incompatible'] as const;
export type HarnessState = typeof STATES[number] | 'unknown';
const KINDS = ['native', 'adapter'] as const;
export type Kind = typeof KINDS[number] | 'unknown';
const PROBE_STATES = ['none', 'ok', 'failed', 'refused', 'cached'] as const;
const AUTH_STATES = ['signed_in', 'signed_out', 'unknown'] as const;
// The definition ID (ADR, "Phase 6 harness definitions"). Only an ID of this form is sent in a probe request.
export const ID_FORM = /^[a-z][a-z0-9-]{0,63}$/;
const PLAIN_CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const COMMIT_FORM = /^[0-9a-f]{7,64}$/;
export const SETTINGS_GROUP = 'ai';
export const PROBE_EVERY = 60000; // one probe a minute per console (ADR, "Phase 6 harnesses projection")
export const CHECK_EVERY = 10000; // one focus check every 10 s per console
export const ASKED_FOR = 15000;   // how long "Probe requested" waits for the stream to show it

const CAPABILITIES = [
  ['load_session', 'resuming a session'], ['image', 'images'], ['audio', 'audio'], ['embedded_context', 'embedded context'],
  ['mcp_http', 'MCP servers over HTTP'], ['mcp_sse', 'MCP servers over SSE'], ['logout', 'signing out'],
] as const;

export interface SignInMethod { readonly method: string; readonly type: 'agent' | 'terminal'; readonly name: string; readonly description: string; readonly command: string; readonly unsafe: boolean;
  /** The command Agentflow runs when the reader presses Sign in; empty when it cannot. */
  readonly runs: string }
export interface ProbeView { readonly status: typeof PROBE_STATES[number]; readonly code: string; readonly at: number; readonly duration: number }
export interface Auth { readonly status: typeof AUTH_STATES[number]; readonly code: string; readonly at: number }
/** runs is the command Agentflow itself runs when the reader presses Install; empty when it cannot. */
export interface FixView { readonly text: string; readonly command: string; readonly url: string; readonly runs: string; readonly kind: RunKind }
/** What a run does: install the harness, or run its sign-in command. */
export type RunKind = 'install' | 'sign_in';
const INSTALL_STATES = ['running', 'installed', 'failed', 'cancelled'] as const;
/** The install the reader started from the page: the running one, or the last that ended. */
export interface Install {
  readonly harness: string; readonly kind: RunKind; readonly command: string; readonly status: typeof INSTALL_STATES[number];
  readonly code: string; readonly exitCode: number; readonly message: string;
  /** What the package manager printed: data, shown as text. dropped counts older lines no longer kept. */
  readonly lines: readonly string[]; readonly dropped: number;
  readonly started: number; readonly ended: number;
}
export const INSTALL_LINES = 400;
export interface Harness {
  readonly id: string; readonly probeable: boolean;
  /** The registry has an icon for it, which the page loads from harness-icons/<id>.svg. */
  readonly logo: boolean;
  readonly name: string; readonly description: string; readonly kind: Kind;
  readonly state: HarnessState; readonly code: string; readonly sources: readonly string[];
  readonly quarantined: boolean; readonly quarantineReason: string;
  readonly command: string; readonly args: readonly string[]; readonly versionArgs: readonly string[]; readonly noVersion: boolean;
  readonly path: string; readonly base: { readonly name: string; readonly command: string; readonly path: string } | null;
  readonly version: string; readonly versionCode: string; readonly registryVersion: string;
  readonly probe: ProbeView;
  readonly acp: { readonly protocol: number; readonly agent: string; readonly agentVersion: string; readonly can: readonly string[]; readonly cannot: readonly string[] } | null;
  readonly signIn: readonly SignInMethod[]; readonly auth: Auth; readonly fix: FixView | null; readonly notes: readonly string[];
}
export interface Skipped { readonly dir: string; readonly reason: string }
export interface ProblemView { readonly layer: string; readonly id: string; readonly code: string; readonly message: string }
export interface Harnesses {
  readonly detector: boolean;
  readonly registry: { readonly commit: string; readonly committed: number; readonly agents: number };
  readonly autoProbe: boolean;
  readonly harnesses: readonly Harness[]; readonly skipped: readonly Skipped[]; readonly problems: readonly ProblemView[];
  readonly checked: number; readonly probing: readonly string[];
  readonly install: Install | null;
}

export const authOf = (auth: Pick<SignInStatus, 'status' | 'code' | 'checked_at'>): Auth =>
  ({ status: pick(auth.status, AUTH_STATES, 'unknown'), code: PLAIN_CODE.test(auth.code) ? auth.code : '', at: time(auth.checked_at) });

export function harnessesModel(state: HarnessesState): Harnesses {
  const seen = new Set<string>();
  const harnesses: Harness[] = [];
  for (const item of state.harnesses) {
    const id = shown(item.id, 64);
    if (!id || id !== item.id || seen.has(id) || item.state === 'not_installed') continue;
    seen.add(id);
    const signIn: SignInMethod[] = [];
    for (const method of item.sign_in) {
      if (signIn.length >= 8) continue;
      const type = pick(method.type, ['agent', 'terminal'], 'agent');
      const command = signInCommand(method.command);
      signIn.push({
        method: shown(method.method, 64), type, name: shown(method.name, 64) || shown(method.method, 64) || 'Sign in',
        description: shown(method.description, 256),
        command: type === 'terminal' && !method.unsafe ? command : '',
        unsafe: type === 'terminal' && (method.unsafe || !command),
        runs: type === 'terminal' && !method.unsafe && ID_FORM.test(id) ? commandLine(method.runs) : '',
      });
    }
    const fix = item.fix ? { text: shown(item.fix.text, 600), command: commandLine(item.fix.command), url: httpsAddress(item.fix.url), runs: ID_FORM.test(id) ? commandLine(item.fix.runs) : '', kind: item.fix.kind === 'sign_in' ? 'sign_in' as const : 'install' as const } : null;
    const acp = item.acp;
    harnesses.push({
      id, probeable: ID_FORM.test(id), logo: ID_FORM.test(id) && state.icons.includes(id),
      name: shown(item.name, 64) || id, description: shown(item.description, 256),
      kind: pick(item.kind, KINDS, 'unknown'),
      state: pick(item.state, STATES, 'unknown'), code: PLAIN_CODE.test(item.code) ? item.code : '',
      sources: item.sources.map((source) => shown(source, 80)).filter(Boolean).slice(0, 8),
      quarantined: item.quarantined, quarantineReason: shown(item.quarantine_reason, 256),
      command: shown(item.command, 256), args: item.args.slice(0, 16).map((arg) => shown(arg, 256)),
      versionArgs: item.version_args.slice(0, 16).map((arg) => shown(arg, 256)), noVersion: item.no_version,
      path: shown(item.path, 1024),
      base: item.base ? { name: shown(item.base.name, 64), command: shown(item.base.command, 256), path: shown(item.base.path, 1024) } : null,
      version: shown(item.version, 40), versionCode: item.version_code, registryVersion: shown(item.registry_version, 40),
      probe: { status: pick(item.probe.status, PROBE_STATES, 'none'), code: PLAIN_CODE.test(item.probe.code) ? item.probe.code : '', at: time(item.probe.probed_at), duration: count(item.probe.duration_ms) },
      acp: acp ? {
        protocol: count(acp.protocol_version), agent: shown(acp.agent_title, 64) || shown(acp.agent_name, 64), agentVersion: shown(acp.agent_version, 40),
        can: CAPABILITIES.filter(([key]) => acp[key]).map(([, label]) => label),
        cannot: CAPABILITIES.filter(([key]) => !acp[key]).map(([, label]) => label),
      } : null,
      signIn, auth: authOf(item.auth),
      fix: fix && (fix.text || fix.command || fix.url) ? fix : null,
      notes: item.notes.map((note) => shown(note, 300)).filter(Boolean).slice(0, 8),
    });
  }
  const skipped: Skipped[] = [];
  for (const item of state.skipped_path) {
    if (!shown(item.dir, 1024) || skipped.length >= 50) continue;
    skipped.push({ dir: shown(item.dir, 1024), reason: shown(item.reason, 120) });
  }
  const problems: ProblemView[] = [];
  for (const item of state.problems) {
    if (problems.length >= 50) continue;
    const problem = { layer: shown(item.layer, 80), id: shown(item.id, 64), code: PLAIN_CODE.test(item.code) ? item.code : '', message: shown(item.message, 400) };
    if (problem.message || problem.code) problems.push(problem);
  }
  const run = state.fix;
  const install: Install | null = run && ID_FORM.test(run.harness) && commandLine(run.command) ? {
    harness: run.harness, kind: run.kind === 'sign_in' ? 'sign_in' : 'install', command: run.command, status: pick(run.status, INSTALL_STATES, 'failed'),
    code: PLAIN_CODE.test(run.code) ? run.code : '', exitCode: Number.isSafeInteger(run.exit_code) ? run.exit_code : -1, message: shown(run.message, 600),
    lines: run.lines.slice(-INSTALL_LINES).map(outputLine),
    dropped: Math.max(0, count(run.lines_total) - Math.min(run.lines.length, INSTALL_LINES)),
    started: time(run.started_at), ended: time(run.ended_at),
  } : null;
  return {
    detector: state.detector,
    registry: { commit: COMMIT_FORM.test(state.registry.commit) ? state.registry.commit : '', committed: time(state.registry.committed_at), agents: count(state.registry.agents) },
    autoProbe: state.auto_probe,
    harnesses, skipped, problems,
    checked: time(state.checked_at),
    probing: [...new Set(state.probing.filter((id) => seen.has(id)))],
    install,
  };
}

// A harness is ready when its command was found and answered a probe with ACP version 1, now or
// in the cached result. Every other found harness needs attention.
const answered = (harness: Harness): boolean => harness.probe.code === 'ok' && (harness.probe.status === 'ok' || harness.probe.status === 'cached');
export const ready = (harness: Harness): boolean => (harness.state === 'native' || harness.state === 'adapter_installed') && answered(harness);
/** The command itself is on PATH (for adapter_available only the base CLI is). */
export const found = (harness: Harness): boolean => harness.state !== 'adapter_available';

export interface StateView { readonly label: string; readonly tone: '' | 'good' | 'warn' | 'bad'; readonly mark: 'ready' | 'attention' | 'bad' | 'idle' }
// One tag and one mark per harness. The label carries the meaning; the tone, the card's keyline
// and the mark's shape repeat it. A state that is not here is read from the probe.
const STATE_VIEWS: Readonly<Partial<Record<HarnessState, StateView>>> = {
  needs_auth: { label: 'Sign-in needed', tone: 'warn', mark: 'attention' },
  incompatible: { label: 'Incompatible', tone: 'bad', mark: 'bad' },
  adapter_available: { label: 'Adapter not installed', tone: 'warn', mark: 'attention' },
  unknown: { label: 'Unknown state', tone: '', mark: 'idle' },
};
export function view(harness: Harness): StateView {
  if (ready(harness)) return { label: 'Ready', tone: 'good', mark: 'ready' };
  const fixed = STATE_VIEWS[harness.state];
  if (fixed) return fixed;
  if (harness.probe.status === 'failed' || harness.probe.status === 'cached') return { label: 'Probe failed', tone: 'warn', mark: 'attention' };
  if (harness.probe.status === 'refused') return { label: 'Not probed', tone: '', mark: 'idle' };
  return { label: 'Not checked yet', tone: '', mark: 'idle' };
}

const INCOMPATIBLE: ReadonlyMap<string, string> = new Map([
  ['protocol_version', 'It speaks another version of ACP. Agentflow needs version 1.'],
  ['version_too_old', 'This version is too old for Agentflow.'],
  // R37: a registry name that other programs share, and the program found did not prove it is this harness.
  ['ambiguous_name', 'Its command is a common program name, and the program found there did not report this harness\'s version. Agentflow does not start it. If it is this harness, name its file in a harness override on the Settings page.'],
]);
const PROBE_MEANINGS: ReadonlyMap<string, string> = new Map([
  ['timeout', 'It did not answer the probe in time.'],
  ['exited', 'It exited before it answered the probe.'],
  ['launch', 'Agentflow could not start it.'],
  ['needs_person', 'Automatic probes are off, so Agentflow has not started it.'],
  ['shim', 'It is a Windows command script, which Agentflow does not start.'],
  ['plugin_launch', 'A plugin chose how it is started, so Agentflow probes it only when you probe this harness by name.'],
  ['test_guard', 'It was not started, because this is a test run.'],
]);
/**
 * What the state means when the report sends no fix text of its own. The fix text is
 * Agentflow's own template and comes first when present.
 */
export function meaning(harness: Harness): string {
  if (ready(harness)) return '';
  if (harness.state === 'adapter_available') return (harness.base?.name || 'Its base CLI') + ' is installed, but its ACP adapter is not.';
  if (harness.state === 'needs_auth') return harness.code === 'auth_required' ? 'It said that it needs you to sign in.' : 'You are signed out of it.';
  if (harness.state === 'incompatible') return INCOMPATIBLE.get(harness.code) ?? 'It did not answer like an ACP agent.';
  if (harness.state === 'unknown') return 'Agentflow reported a state this console does not know.';
  return PROBE_MEANINGS.get(harness.probe.code) ?? 'Found on your PATH. Agentflow has not started it yet, so it does not know whether it speaks ACP.';
}

export const STATE_NAMES: Readonly<Record<HarnessState, string>> = {
  native: 'Native', adapter_installed: 'Adapter installed', adapter_available: 'Adapter available',
  needs_auth: 'Needs sign-in', incompatible: 'Incompatible', unknown: 'Unknown',
};
export const KIND_VIEWS: Readonly<Record<Kind, readonly [name: string, hint: string]>> = {
  native: ['Native', 'The product\'s own program speaks ACP.'],
  adapter: ['Adapter', 'A separate program that speaks ACP for a CLI.'],
  unknown: ['Unknown kind', 'Agentflow does not know this kind of harness.'],
};
const PROBE_CODES: ReadonlyMap<string, string> = new Map([
  ['timeout', 'No answer in time'], ['exited', 'Exited before it answered'], ['launch', 'Could not be started'],
  ['protocol', 'Did not answer like an ACP agent'], ['protocol_version', 'Answered with another ACP version'],
  ['needs_person', 'Not run: automatic probes are off'], ['shim', 'Not run: it is a Windows command script'], ['test_guard', 'Not run in a test'],
  ['plugin_launch', 'Not run: a plugin chose how it starts, so only its own Probe now runs it'],
]);
export function probeText(probe: ProbeView): string {
  if (probe.status === 'none') return 'Not run yet';
  const took = probe.duration ? ' in ' + (probe.duration >= 10000 ? Math.round(probe.duration / 1000) + ' s' : probe.duration + ' ms') : '';
  const what = probe.code === 'ok' ? 'Answered' + took : PROBE_CODES.get(probe.code) ?? (probe.code ? 'Code ' + probe.code : 'No result recorded');
  return what + (probe.status === 'cached' ? ' (saved result)' : '');
}

// The sign-in check's verdict. "Not known" is never shown as signed out: the label, the sentence
// and the mark's shape all differ.
const AUTH_CODES: ReadonlyMap<string, string> = new Map([
  ['no_check', 'Agentflow has no verified way to check sign-in for this harness.'],
  ['env_credential', 'You may be signed in with an environment variable; Agentflow cannot check that.'],
  ['timeout', 'The sign-in check did not answer in time.'],
  ['exit_code', 'The sign-in check gave an answer Agentflow does not know.'],
  ['launch', 'Agentflow could not start the sign-in check.'],
  ['off', 'Sign-in checks are turned off.'],
  ['needs_person', 'Automatic probes are off, so Agentflow has not checked. Probe it yourself to check.'],
  ['base_missing', 'Its base CLI was not found, so Agentflow could not check.'],
  ['unsafe_environment', 'Agentflow did not check, because a configuration folder of this harness is inside a repository it works in.'],
  ['test_guard', 'The sign-in check does not run in a test.'],
]);
export interface AuthView { readonly label: string; readonly mark: 'in' | 'out' | 'unknown'; readonly detail: string }
export function authView(auth: Pick<Auth, 'status' | 'code'>): AuthView {
  if (auth.status === 'signed_in') return { label: 'Signed in', mark: 'in', detail: '' };
  if (auth.status === 'signed_out') return { label: 'Signed out', mark: 'out', detail: 'Its own status command says you are not signed in.' };
  return { label: 'Sign-in not known', mark: 'unknown', detail: AUTH_CODES.get(auth.code) ?? (auth.code ? 'Reason code ' + auth.code + '.' : 'Agentflow has not checked.') };
}

const SOURCE_NAMES: ReadonlyMap<string, string> = new Map([['registry', 'the ACP registry'], ['agentflow', 'Agentflow'], ['personal', 'your settings']]);
export const sourceName = (source: string): string => SOURCE_NAMES.get(source) ?? (source.startsWith('plugin:') && source.length > 7 ? 'plugin ' + source.slice(7) : source);
const NOTE_CODES: ReadonlyMap<string, string> = new Map([
  ['registry_env_ignored', 'The ACP registry lists environment variables for this harness. Agentflow never applies them.'],
  ['quarantined', 'The ACP registry has quarantined this agent.'],
  ['plugin_launch', 'A plugin chose this harness\'s command or arguments. Agentflow never starts it on its own, for an agent or with Probe now at the top of the page; only this card\'s Probe now does.'],
]);
/** The notes under a card. The quarantine reason is registry text: shown after Agentflow's own sentence, as text. */
export function notesOf(harness: Harness): string[] {
  const quarantine = harness.quarantineReason ? 'The ACP registry has quarantined this agent: ' + harness.quarantineReason : '';
  const noted = harness.notes.concat(harness.quarantined || quarantine ? ['quarantined'] : []);
  return [...new Set(noted)].map((note) => (note === 'quarantined' && quarantine ? quarantine : NOTE_CODES.get(note) ?? note));
}
const SKIP_REASONS: ReadonlyMap<string, string> = new Map([
  ['relative', 'an empty or relative entry'], ['inside_repository', 'inside a repository Agentflow is working in'],
  ['node_modules', 'a node_modules folder'], ['unsafe_permissions', 'writable by others, or not owned by you'],
  ['shim', 'a Windows command script'], ['test_guard', 'outside the test\'s temporary folder'], ['missing', 'does not exist'],
]);
export const skipReason = (reason: string): string => SKIP_REASONS.get(reason) ?? (PLAIN_CODE.test(reason) ? words(reason) : reason || 'no reason given');

export function clock(at: number, now: number): string {
  if (!at) return '';
  const format: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  if (new Date(at).toDateString() !== new Date(now).toDateString()) { format.month = 'short'; format.day = 'numeric'; }
  return new Date(at).toLocaleString([], format);
}
/** "1 min 05 s", as the approvals countdown reads. */
export function remaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60), seconds = total % 60;
  return minutes ? minutes + ' min ' + String(seconds).padStart(2, '0') + ' s' : seconds + ' s';
}

/** Fix text names commands between backticks: the text in pieces, each marked as words or as code. */
export function prose(value: string): { readonly code: boolean; readonly text: string }[] {
  const parts = value.split('`');
  if (parts.length % 2 === 0) return [{ code: false, text: value }];
  return parts.map((text, index) => ({ code: index % 2 === 1, text })).filter((part) => part.text !== '');
}
// The fix text is Agentflow's own, written once for the command line and this page. On this page
// the product's name starts a clause with a capital, as in every other sentence here; a command
// keeps its case.
const cased = (text: string): string => text.replace(/\bagentflow(?= (?:cannot|could|needs|never|does|did|ignores|refuses|reads|runs|starts|finds|checks|shows|is|has|asks|uses|keeps|will|can)\b)/g, 'Agentflow');
/** The sentence of the fix box: Agentflow's fix text, or what the state means. */
export function fixSentence(harness: Harness): string {
  const text = harness.fix?.text || meaning(harness);
  // The command line's text says where to press Install. This is that place.
  const cut = harness.fix?.runs && harness.fix.kind === 'install' ? text.indexOf(' agentflow installs it when you ask') : -1;
  return cased(cut >= 0 ? text.slice(0, cut) + ' Agentflow installs it when you press Install.' : text);
}
/** Agentflow can apply this harness's fix itself: an install or, for a harness that is too old, an update. */
export const installs = (harness: Harness, detector: boolean): boolean => detector && Boolean(harness.fix?.runs) && harness.fix?.kind === 'install' && !probeIsFix(harness, detector);
/** Agentflow can run this harness's own sign-in command, the one its fix shows. */
export const runsSignIn = (harness: Harness, detector: boolean): boolean => detector && Boolean(harness.fix?.runs) && harness.fix?.kind === 'sign_in';
/** The first https address in a sign-in's output, for the button that opens it. */
export function signInLink(lines: readonly string[]): string {
  for (const line of lines) {
    const found = /https:\/\/[^\s"'<>]+/.exec(line);
    if (found) return httpsAddress(found[0]);
  }
  return '';
}
/** What the install button is called for this harness. */
export const installWord = (harness: Harness): string => (harness.state === 'incompatible' ? 'Update' : 'Install');
/** The time an install took or has taken so far. */
export function installTook(install: Install, now: number): string {
  const total = Math.max(0, Math.round(((install.ended || now) - install.started) / 1000));
  return install.started ? (total >= 60 ? Math.floor(total / 60) + ' min ' + String(total % 60).padStart(2, '0') + ' s' : total + ' s') : '';
}

/**
 * A harness that was found and never started needs one thing: a probe. Its fix box holds the
 * card's own Probe now button instead of a terminal command. That button names the harness's
 * ID, which is the only probe that starts a harness a plugin chose how to start (plugin_launch);
 * Probe now at the top skips those.
 */
export const probeIsFix = (harness: Harness, detector: boolean): boolean => detector && harness.probeable && (harness.state === 'native' || harness.state === 'adapter_installed')
  && (harness.probe.code === 'not_probed' || harness.probe.code === 'needs_person' || harness.probe.code === 'plugin_launch' || harness.probe.status === 'none');
/** A harness a plugin chose how to start. */
export const pluginLaunch = (harness: Harness): boolean => harness.notes.includes('plugin_launch') && Boolean(harness.command);
/**
 * The card's fix is a sign-in command: only the state needs_auth has one (internal/harness/fix.go).
 * A harness that is signed out in another state has a fix for that state, which is no sign-in.
 */
export const signsIn = (harness: Harness, detector: boolean): boolean => harness.state === 'needs_auth' && Boolean(harness.fix?.command) && !probeIsFix(harness, detector);

/** What to say about a live change: a harness found or gone, and a change of state. */
export function changes(before: Harnesses, after: Harnesses): string[] {
  const old = new Map(before.harnesses.map((harness) => [harness.id, harness]));
  const out: string[] = [];
  for (const harness of after.harnesses) {
    const was = old.get(harness.id);
    old.delete(harness.id);
    const label = view(harness).label.toLowerCase();
    if (!was) { out.push('Harness ' + harness.name + ' found: ' + label); continue; }
    if (view(was).label !== view(harness).label) out.push('Harness ' + harness.name + ': ' + label);
    else if (was.auth.status !== harness.auth.status) out.push('Harness ' + harness.name + ': ' + authView(harness.auth).label.toLowerCase());
  }
  for (const gone of old.values()) out.push('Harness ' + gone.name + ' is no longer found');
  if (before.probing.length && !after.probing.length) out.push('Probe finished');
  // Said first: with three or more other changes it would be folded into "and N more changes".
  if (before.detector && !after.detector) out.unshift('Harness detection stopped');
  return out;
}
/** At most three changes in one announcement, then how many more. "" when there is nothing to say. */
export function said(sentences: readonly string[]): string {
  if (!sentences.length) return '';
  const first = sentences.slice(0, 3);
  if (sentences.length > first.length) first.push('and ' + plural(sentences.length - first.length, 'more change'));
  return first.join('. ') + '.';
}

/** The probe a console asked for and the stream has not shown yet, and when it may probe again. */
export interface ProbeWait { readonly asked: number; readonly until: number }
export const busy = (state: Harnesses | null, wait: ProbeWait, now: number): boolean =>
  Boolean(state?.probing.length) || (wait.asked > 0 && now - wait.asked <= ASKED_FOR) || now < wait.until;
/** The line beside every probe button: a probe is rate limited per console, so the buttons say when the next one may start. */
export function probeStatus(state: Harnesses | null, wait: ProbeWait, now: number): string {
  if (!state) return '';
  if (state.probing.length) {
    const names = state.probing.map((id) => state.harnesses.find((harness) => harness.id === id)?.name || id);
    return names.length === 1 ? 'Probing ' + names[0] + '…' : 'Probing ' + names.length + ' harnesses…';
  }
  if (wait.asked > 0 && now - wait.asked <= ASKED_FOR) return 'Probe requested. The results arrive here.';
  const left = wait.until - now;
  return left > 0 ? 'You can probe again in ' + remaining(left) + '.' : '';
}
/** The registry copy in words. */
export function registryText(registry: Harnesses['registry']): string {
  const out: string[] = [];
  if (registry.commit) out.push('commit ' + registry.commit.slice(0, 12));
  if (registry.committed) out.push('from ' + new Date(registry.committed).toLocaleDateString([], { dateStyle: 'medium' }));
  if (registry.agents) out.push(plural(registry.agents, 'agent'));
  return out.join(' · ') || 'Not reported';
}
