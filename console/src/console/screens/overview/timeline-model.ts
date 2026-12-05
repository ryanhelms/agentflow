/**
 * The view model of the Overview's operation timeline: typed stream state in, the rows, labels,
 * filters and announcements out. Pure functions with no DOM. The rules are those of the original
 * console's `timeline.js` (docs/design/ui/live-stream.md, "Timeline").
 */
import type { TimelineState, TimelineUsage } from '../../contracts/wire.gen';
import type { Tone } from './panels-model';

const whole = (value: number): number => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const time = (value: string | undefined): number => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : 0; };
function pick<T extends string>(value: string, known: readonly T[], fallback: T): T {
  return known.find((entry) => entry === value) ?? fallback;
}
const words = (value: string): string => value.replaceAll('_', ' ');
const plural = (count: number, one: string, many = one + 's'): string => count + ' ' + (count === 1 ? one : many);

const STATES = ['requested', 'suggested', 'awaiting_approval', 'prepared', 'applied', 'failed', 'approved', 'cancelled', 'expired'] as const;
export type OperationState = typeof STATES[number] | 'unknown';
const STEP_STATES = [...STATES, 'consumed'] as const;
export type StepState = typeof STEP_STATES[number] | 'unknown';
const LINK_KINDS = ['commit', 'branch', 'pr', 'task', 'doc', 'release'] as const;
export type LinkKind = typeof LINK_KINDS[number];
// Plugin annotations (ADR, "Phase 5 timeline annotations").
const ANNOTATION_LEVELS = ['info', 'warning'] as const;
export type AnnotationLevel = typeof ANNOTATION_LEVELS[number];
const MAX_ANNOTATIONS = 5; // MaxTimelineAnnotations
const PLUGIN_ID = /^[a-z][a-z0-9-]{0,38}[a-z0-9]$/;
/** A plugin's text: one line, no control characters, bounded. */
const pluginText = (value: string): string => {
  // eslint-disable-next-line no-control-regex
  const line = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return line.length > 400 ? line.slice(0, 399) + '…' : line;
};
export const PAGE_SIZE = 10;
// A request with no result after this long most likely lost its process.
const STALLED_AFTER = 10 * 60 * 1000;

/** A link is shown only for an absolute https address without credentials. */
export function outbound(target: string): string {
  try {
    const url = new URL(target);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export interface Usage {
  readonly session: string; readonly harness: string; readonly code: string; readonly duration: number;
  readonly used: number; readonly size: number;
  /** -1 when the harness reported no cost. */
  readonly amount: number; readonly currency: string;
}
// What the AI session an operation started used (ADR, "Phase 10B usage"). The harness is shown
// only as an ID of the fixed form; cost is its own figure and is read only with a currency code.
const SESSION_FORM = /^ais_[0-9a-f]{32}$/, CURRENCY_FORM = /^[A-Z]{3}$/, END_CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/, HARNESS_FORM = /^[a-z][a-z0-9-]{0,63}$/;
// A cost or a time beyond these is not a figure one line can show: the cost reads as none, the time stops at the cap.
const MAX_AMOUNT = 1e9, MAX_DURATION = 100000 * 3600000;
export function usageOf(raw: TimelineUsage | undefined): Usage | null {
  if (!raw || !SESSION_FORM.test(raw.session)) return null;
  const cost = raw.cost_reported && raw.cost_amount >= 0 && raw.cost_amount <= MAX_AMOUNT && CURRENCY_FORM.test(raw.cost_currency);
  return {
    session: raw.session, harness: HARNESS_FORM.test(raw.harness) ? raw.harness : '', code: END_CODE.test(raw.code) ? raw.code : '', duration: Math.min(whole(raw.duration_ms), MAX_DURATION),
    used: whole(raw.context_used), size: whole(raw.context_size), amount: cost ? raw.cost_amount : -1, currency: cost ? raw.cost_currency : '',
  };
}
function ranFor(ms: number): string {
  const total = Math.round(ms / 1000);
  if (total < 1) return 'under 1 s';
  const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
  if (hours) return hours + ' h ' + String(minutes).padStart(2, '0') + ' min';
  return minutes ? minutes + ' min ' + String(seconds).padStart(2, '0') + ' s' : seconds + ' s';
}
/**
 * One line under the operation. Context use is what the harness last reported of its context
 * window, not tokens spent; cost is its own claim.
 */
export function usageText(usage: Usage): string {
  const count = (value: number) => value.toLocaleString('en-US');
  let line = 'AI session ' + usage.session + (usage.harness ? ' on harness ' + usage.harness : '') + (usage.duration ? ' ran for ' + ranFor(usage.duration) : '') + (usage.code ? (usage.duration ? '' : ' ended') + ' (end code ' + usage.code + ')' : '') + '.';
  if (usage.used) line += ' Context use: ' + count(usage.used) + (usage.size ? ' of ' + count(usage.size) + ' (' + Math.min(100, Math.round(usage.used / usage.size * 100)) + '%)' : '') + ', as the harness last reported it, not tokens spent.';
  const places = usage.amount > 0 && usage.amount < 0.01 ? 4 : 2;
  line += usage.amount < 0 ? ' Cost: none reported.' : ' Cost: ' + usage.amount.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places }) + ' ' + usage.currency + ', as the harness reported it.';
  return line;
}

export interface OpLinkView { readonly kind: LinkKind; readonly id: string; readonly url: string }
export interface Step { readonly id: string; readonly type: string; readonly at: number; readonly state: StepState; readonly code: string; readonly seq: number }
export interface Annotation { readonly id: string; readonly plugin: string; readonly text: string; readonly url: string; readonly level: AnnotationLevel; readonly at: number }
export interface Operation {
  readonly id: string; readonly operation: string; readonly action: string; readonly klass: string; readonly client: string;
  readonly worktree: string; readonly subject: string; readonly task: string; readonly branch: string;
  readonly state: OperationState; readonly code: string;
  readonly approval: { readonly state: string; readonly expires: number } | null;
  readonly links: readonly OpLinkView[];
  readonly started: number; readonly updated: number;
  readonly steps: readonly Step[];
  /** Oldest first, as the server orders them. */
  readonly annotations: readonly Annotation[];
  readonly usage: Usage | null;
  readonly truncated: boolean;
}
export interface TimelineModel { readonly operations: readonly Operation[]; readonly truncated: boolean }

/** Keep the first entry of each key. */
function unique<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = keyOf(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function timelineModel(state: TimelineState): TimelineModel {
  const operations = unique(state.operations, (op) => op.id).map((op): Operation => ({
    id: op.id, operation: op.operation, action: op.action, klass: op.class, client: op.client,
    worktree: op.worktree, subject: op.subject, task: op.task, branch: op.branch,
    state: pick(op.state, STATES, 'unknown'), code: op.code,
    approval: op.approval ? { state: op.approval.state, expires: time(op.approval.expires_at) } : null,
    links: unique(op.links.filter((link) => LINK_KINDS.some((kind) => kind === link.kind) && link.id), (link) => link.kind + ':' + link.id)
      .map((link) => ({ kind: pick(link.kind, LINK_KINDS, 'doc'), id: link.id, url: outbound(link.url) })),
    started: time(op.started), updated: time(op.updated) || time(op.started),
    steps: unique(op.steps, (step) => step.event_id)
      .map((step) => ({ id: step.event_id, type: step.type, at: time(step.time), state: pick(step.state, STEP_STATES, 'unknown'), code: step.code, seq: whole(step.seq) })),
    // Text and URL come from a plugin: the text stays text and only an https address becomes a link.
    annotations: unique(op.annotations.filter((note) => pluginText(note.text)), (note) => note.event_id).slice(-MAX_ANNOTATIONS)
      .map((note) => ({ id: note.event_id, plugin: PLUGIN_ID.test(note.plugin) ? note.plugin : '', text: pluginText(note.text), url: outbound(note.url), level: pick(note.level, ANNOTATION_LEVELS, 'info'), at: time(note.time) })),
    usage: usageOf(op.usage),
    truncated: op.truncated,
  }));
  return { operations, truncated: state.truncated };
}

export interface Origin { readonly kind: 'cli' | 'console' | 'unknown' | 'agent'; readonly label: string; readonly from: string }
/** Who ran the operation: the command line, an agent through MCP, or the console itself. */
export function origin(client: string): Origin {
  if (client === 'cli') return { kind: 'cli', label: 'Command line', from: 'From the command line' };
  if (client === 'daemon') return { kind: 'console', label: 'Console', from: 'From the console' };
  if (!client) return { kind: 'unknown', label: 'Unknown origin', from: '' };
  return { kind: 'agent', label: client, from: 'From ' + client + ' (agent)' };
}

export type ShownState = OperationState | 'stalled';
export type StateGroup = '' | 'active' | 'waiting' | 'applied' | 'failed' | 'suggested' | 'ended';
export interface StateView { readonly label: string; readonly tone: Tone; readonly group: StateGroup }
/**
 * One tag and one mark per operation state (GoF Strategy by table). The label carries the
 * meaning; the tone and the mark shape repeat it.
 */
export const STATE_VIEWS: Readonly<Record<ShownState, StateView>> = {
  requested: { label: 'In progress', tone: '', group: 'active' },
  stalled: { label: 'No result recorded', tone: '', group: 'active' },
  awaiting_approval: { label: 'Waiting for approval', tone: 'warn', group: 'waiting' },
  approved: { label: 'Approved, not applied yet', tone: 'good', group: 'active' },
  prepared: { label: 'Ready to apply', tone: '', group: 'active' },
  applied: { label: 'Applied', tone: 'good', group: 'applied' },
  failed: { label: 'Failed', tone: 'bad', group: 'failed' },
  suggested: { label: 'Suggested only', tone: '', group: 'suggested' },
  cancelled: { label: 'Cancelled', tone: '', group: 'ended' },
  expired: { label: 'Approval expired', tone: 'bad', group: 'ended' },
  unknown: { label: 'Unknown state', tone: '', group: '' },
};

// Failure and suggestion codes are fixed identifiers (ADR, "Codes, never error text"). Each has
// a short form for a step and a sentence for the row.
const CODES = new Map<string, readonly [short: string, sentence: string]>([
  ['approval_expired', ['approval expired', 'The approval expired before the operation ran. Ask for a fresh preview.']],
  ['operation_changed', ['request changed', 'The request changed after it was approved, or the policy became stricter. Ask for a fresh preview.']],
  ['approval_consumed', ['approval already used', 'The approval was already used. Check the earlier result before you retry.']],
  ['approval_cancelled', ['approval cancelled', 'The approval was cancelled.']],
  ['approval_pending', ['not approved yet', 'The operation was resumed before a person approved it.']],
  ['invalid_token', ['confirmation not valid', 'The confirmation token was not valid.']],
  ['cancelled', ['cancelled', 'The operation was cancelled before it finished.']],
  ['timeout', ['timed out', 'The operation timed out.']],
  ['native_read_required', ['provider read needed', 'The agent has to read from its own provider connection first, then run the operation again.']],
  ['invalid', ['input not valid', 'The input was not valid, so nothing ran.']],
  ['blocked', ['blocked by a check', 'A check blocked the operation, so nothing ran.']],
  ['unexpected_result', ['unexpected result', 'The operation returned a result Agentflow did not expect.']],
  ['unknown_status', ['unexpected result', 'The operation returned a status Agentflow does not know.']],
  ['error', ['error', 'The operation returned an error. The terminal or agent session that ran it shows the details.']],
  ['suggest_only', ['policy suggests only', 'The policy only suggests this operation.']],
]);
const PLAIN_CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;

export function codeShort(code: string): string {
  if (!code) return '';
  return CODES.get(code)?.[0] || (PLAIN_CODE.test(code) ? words(code) : 'unknown reason');
}

export function codeText(state: string, code: string): string {
  if (state === 'suggested') return 'The policy only suggests this operation, so nothing ran. Run it yourself if you want it.';
  if (state !== 'failed') return '';
  if (!code) return 'The operation failed. No reason was recorded.';
  return CODES.get(code)?.[1] || 'The operation failed. Reason code: ' + (PLAIN_CODE.test(code) ? code : 'not readable') + '.';
}

/** The label of one step. `first` is false for a request that resumes the operation after an approval. */
export function stepLabel(step: Pick<Step, 'type' | 'state' | 'code'>, first = true): string {
  switch (step.type) {
    case 'op.requested': return first ? 'Requested' : 'Requested again';
    case 'op.awaiting_approval': return 'Waiting for approval';
    case 'approval.requested': return 'Approval requested';
  }
  switch (step.state) {
    case 'requested': return first ? 'Requested' : 'Requested again';
    case 'awaiting_approval': return 'Waiting for approval';
    case 'approved': return 'Approved';
    case 'consumed': return 'Approval used';
    case 'cancelled': return 'Cancelled';
    case 'expired': return 'Approval expired';
    case 'prepared': return 'Prepared';
    case 'applied': return 'Applied';
    case 'suggested': return 'Suggested, not run';
    case 'failed': return 'Failed' + (step.code ? ': ' + codeShort(step.code) : '');
  }
  return 'Unknown step';
}

/** The steps of an operation with their labels: only the first request reads "Requested". */
export function labelledSteps(op: Operation): Array<Step & { readonly label: string }> {
  let requests = 0;
  return op.steps.map((step) => ({ ...step, label: stepLabel(step, step.state !== 'requested' || requests++ === 0) }));
}

const LINK_NAMES: Readonly<Record<LinkKind, string>> = { commit: 'Commit', branch: 'Branch', pr: 'Pull request', task: 'Task', doc: 'Document', release: 'Release' };
export function linkLabel(link: Pick<OpLinkView, 'kind' | 'id'>): string {
  if (link.kind === 'commit') return 'Commit ' + (/^[0-9a-f]{8,64}$/.test(link.id) ? link.id.slice(0, 7) : link.id);
  if (link.kind === 'pr') return 'Pull request ' + (/^\d+$/.test(link.id) ? '#' : '') + link.id;
  return LINK_NAMES[link.kind] + ' ' + link.id;
}

const CLASS_NAMES = new Map([['local', 'local write'], ['remote', 'remote write']]);
export const className = (klass: string): string => CLASS_NAMES.get(klass) ?? klass;

export function clock(at: number, now: number, seconds = false): string {
  if (!at) return '';
  const format: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  if (seconds) format.second = '2-digit';
  if (new Date(at).toDateString() !== new Date(now).toDateString()) { format.month = 'short'; format.day = 'numeric'; }
  return new Date(at).toLocaleString([], format);
}

export function shownState(op: Operation, now: number): ShownState {
  if (op.state === 'requested' && op.updated && now - op.updated > STALLED_AFTER) return 'stalled';
  return op.state;
}

export interface Filters { readonly worktree: string; readonly state: string; readonly origin: string }
/** The filters a timeline opens with. `own` is this console's worktree ID, "*" when it serves no single worktree. */
export const defaultFilters = (own: string): Filters => ({ worktree: own === '*' ? 'all' : 'own', state: 'all', origin: 'all' });

/** Does `op` pass the filters? */
export function matches(op: Operation, filters: Filters, own: string, now: number): boolean {
  if (filters.worktree === 'own') {
    // An operation of the whole repository belongs to every worktree's view.
    if (own !== '*' && op.worktree && op.worktree !== own) return false;
  } else if (filters.worktree !== 'all' && op.worktree !== filters.worktree.slice(3)) return false;
  if (filters.state !== 'all' && STATE_VIEWS[shownState(op, now)].group !== filters.state) return false;
  if (filters.origin !== 'all') {
    const from = origin(op.client);
    if (filters.origin.startsWith('client:') ? op.client !== filters.origin.slice(7) : from.kind !== filters.origin) return false;
  }
  return true;
}

export type ActionName = (action: string) => string | undefined;
/** The name of an operation for a person: a known action name, or its identifier in words. */
export function operationName(op: Pick<Operation, 'action' | 'operation'>, known: ActionName): string {
  const name = known(op.action) || known(op.operation);
  if (name) return name;
  const plain = words(op.operation || op.action).replaceAll('.', ' ').trim();
  return plain ? plain.charAt(0).toUpperCase() + plain.slice(1) : 'Unnamed operation';
}

export const placeOf = (worktree: string, own: string): string => (!worktree ? 'Whole repository' : worktree === own ? 'This worktree' : 'Worktree ' + worktree);

export function waitingText(op: Operation, now: number): string {
  if (op.state === 'approved') return 'A person approved it. The session that asked can now apply it.';
  const expires = op.approval?.expires;
  return 'A person has to approve it before it runs.' + (expires ? ' The approval expires at ' + clock(expires, now) + '.' : '');
}

export type Choice = readonly [value: string, label: string];
export interface Controls { readonly worktrees: Choice[]; readonly states: Choice[]; readonly origins: Choice[]; readonly reset: boolean }
/** The choices of the three filters. A chosen value that is no longer offered stays in its list. */
export function controls(model: TimelineModel, filters: Filters, own: string): Controls {
  const worktrees = new Set<string>(), clients = new Set<string>();
  let fromConsole = false;
  for (const op of model.operations) {
    if (op.worktree && op.worktree !== own) worktrees.add(op.worktree);
    const from = origin(op.client);
    if (from.kind === 'agent') clients.add(op.client);
    if (from.kind === 'console') fromConsole = true;
  }
  const keep = (choices: Choice[], value: string): Choice[] => (choices.some(([key]) => key === value) ? choices : [...choices, [value, value.split(':').pop() ?? value]]);
  const places: Choice[] = own === '*' ? [['all', 'All worktrees']] : [['own', 'This worktree'], ['all', 'All worktrees']];
  for (const id of [...worktrees].sort()) places.push(['wt:' + id, 'Worktree ' + id]);
  const origins: Choice[] = [['all', 'All origins'], ['cli', 'Command line'], ['agent', 'Agents (MCP)']];
  if (fromConsole) origins.push(['console', 'Console']);
  if (clients.size > 1) for (const client of [...clients].sort()) origins.push(['client:' + client, 'Agent ' + client]);
  const initial = defaultFilters(own);
  return {
    worktrees: keep(places, filters.worktree),
    states: keep([['all', 'All states'], ['waiting', 'Waiting for approval'], ['active', 'In progress'], ['applied', 'Applied'], ['failed', 'Failed'], ['suggested', 'Suggested only'], ['ended', 'Cancelled or expired']], filters.state),
    origins: keep(origins, filters.origin),
    reset: !(filters.worktree === initial.worktree && filters.state === 'all' && filters.origin === 'all'),
  };
}

export function summary(shown: number, matching: number, total: number): string {
  const scope = matching === total ? '' : ' · ' + plural(total, 'operation') + ' in the repository';
  if (!matching) return total ? 'No operations match these filters' + scope + '.' : '';
  return (shown < matching ? 'Showing ' + shown + ' of ' + plural(matching, 'operation') : plural(matching, 'operation')) + scope + '.';
}

/**
 * What to say about a live change: the results only. A request and its approval are announced by
 * the Approvals panel.
 */
export function changes(before: TimelineModel, after: TimelineModel, filters: Filters, own: string, now: number, known: ActionName): string[] {
  const old = new Map(before.operations.map((op) => [op.id, op]));
  const out: string[] = [];
  for (const op of after.operations) {
    if (old.get(op.id)?.state === op.state || !matches(op, filters, own, now)) continue;
    const lead = origin(op.client).label + ': ' + operationName(op, known);
    if (op.state === 'applied') out.push(lead + ' applied' + (op.subject ? ': ' + op.subject : ''));
    else if (op.state === 'failed') out.push(lead + ' failed' + (op.code ? ': ' + codeShort(op.code) : ''));
    else if (op.state === 'suggested') out.push(lead + ' was suggested, not run');
  }
  return out;
}
