/**
 * The view model of the Overview's Approvals and Activity panels: typed stream state in, the
 * rows, labels and announcements out. Pure functions with no DOM, so a test can call them. The
 * rules are those of the original console's `live-panels.js`
 * (docs/design/ui/live-stream.md, "Live panels").
 */
import type { ActivityState, ApprovalsState } from '../../contracts/wire.gen';

export type Tone = '' | 'good' | 'warn' | 'bad';

export interface Pull {
  readonly number: number; readonly title: string; readonly url: string; readonly draft: boolean;
  readonly head: string; readonly base: string; readonly author: string; readonly review: string; readonly merge: string;
  readonly worktree: string; readonly ci: '' | 'pending' | 'success' | 'failure'; readonly failed: readonly string[]; readonly dependsOn: number;
}
export interface Issue {
  readonly number: number; readonly title: string; readonly url: string; readonly state: string; readonly reason: string;
  readonly labels: readonly string[]; readonly assignees: readonly string[]; readonly worktree: string;
}
export interface RecentCommit { readonly oid: string; readonly branch: string; readonly subject: string; readonly type: string; readonly scope: string; readonly breaking: boolean }
export interface RecentHook { readonly name: string; readonly client: string; readonly outcome: 'blocked' | 'failed'; readonly reason: string; readonly ms: number }
export interface Recent { readonly id: string; readonly at: number; readonly worktree: string; readonly commit: RecentCommit | null; readonly hook: RecentHook | null }
export type GitHubState = 'ok' | 'disabled' | 'unavailable' | 'rate_limited' | 'unknown';
export interface Activity {
  readonly pulls: readonly Pull[]; readonly issues: readonly Issue[]; readonly recent: readonly Recent[];
  readonly github: { readonly state: GitHubState; readonly retryAt: number };
  readonly handoff: string;
}
export interface Approval {
  readonly id: string; readonly action: string; readonly klass: string; readonly client: string; readonly source: string;
  readonly issued: number; readonly expires: number; readonly state: string; readonly expired: boolean;
  /** "plugin:<id>" when a plugin's write asked. */
  readonly requestedBy: string;
  /** A plugin's request whose plugin run is gone: the console daemon restarted. */
  readonly restarted: boolean;
}
export interface Approvals { readonly open: readonly Approval[]; readonly recent: readonly Approval[] }
export interface Label { readonly label: string; readonly tone: Tone }

const whole = (value: number): number => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const time = (value: string | undefined): number => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : 0; };
const named = (values: readonly string[]): string[] => values.filter((entry) => entry !== '');
function pick<T extends string>(value: string, known: readonly T[], fallback: T): T {
  return known.find((entry) => entry === value) ?? fallback;
}

// "plugin:<id>" names the plugin whose write asked.
const ID_FORM = /^[a-z][a-z0-9-]{0,38}[a-z0-9]$/;
const OPERATION_FORM = /^op_[0-9a-f]{32}$/;
export function requester(value: string): string {
  const id = value.startsWith('plugin:') ? value.slice(7) : '';
  return ID_FORM.test(id) ? id : '';
}
export const approveCommand = (id: string): string => (OPERATION_FORM.test(id) ? 'agentflow plugin approve ' + id : '');

export function activityModel(state: ActivityState): Activity {
  return {
    pulls: state.pulls.filter((pull) => whole(pull.number)).map((pull) => ({
      number: pull.number, title: pull.title, url: pull.url, draft: pull.draft,
      head: pull.head_ref, base: pull.base_ref, author: pull.author, review: pull.review_decision, merge: pull.merge_state, worktree: pull.worktree,
      ci: pick(pull.ci, ['pending', 'success', 'failure', ''], ''), failed: named(pull.failed), dependsOn: whole(pull.depends_on),
    })),
    issues: state.issues.filter((issue) => whole(issue.number)).map((issue) => ({
      number: issue.number, title: issue.title, url: issue.url, state: issue.state || 'open', reason: issue.state_reason,
      labels: named(issue.labels), assignees: named(issue.assignees), worktree: issue.worktree,
    })),
    recent: state.recent.filter((entry) => entry.event_id && (entry.commit || entry.hook)).map((entry) => {
      const commit = entry.commit, hook = entry.hook;
      return {
        id: entry.event_id, at: time(entry.time), worktree: entry.worktree,
        commit: commit ? { oid: commit.oid, branch: commit.branch, subject: commit.subject, type: commit.type, scope: commit.scope, breaking: commit.breaking } : null,
        hook: !commit && hook ? { name: hook.hook, client: hook.client, outcome: pick(hook.outcome, ['blocked', 'failed'], 'failed'), reason: hook.reason, ms: whole(hook.duration_ms) } : null,
      };
    }),
    github: { state: pick(state.github.state, ['ok', 'disabled', 'unavailable', 'rate_limited', 'unknown'], 'unknown'), retryAt: time(state.github.retry_at) },
    handoff: state.handoff,
  };
}

export function approvalsModel(state: ApprovalsState): Approvals {
  const items = (list: ApprovalsState['open']): Approval[] => list.filter((entry) => entry.operation_id).map((entry) => ({
    id: entry.operation_id, action: entry.action, klass: entry.class, client: entry.client, source: entry.policy_source,
    issued: time(entry.issued_at), expires: time(entry.expires_at), state: entry.state, expired: entry.expired,
    requestedBy: entry.requested_by, restarted: entry.daemon_restarted,
  }));
  return { open: items(state.open), recent: items(state.recent) };
}

/** One readiness label per pull request, the most blocking fact first. */
export function pullReadiness(pull: Pull): Label {
  if (pull.draft) return { label: 'Draft', tone: '' };
  if (pull.merge === 'dirty') return { label: 'Conflicts', tone: 'bad' };
  if (pull.ci === 'failure') return { label: 'Checks failing', tone: 'bad' };
  if (pull.review === 'changes_requested') return { label: 'Changes requested', tone: 'warn' };
  if (pull.ci === 'pending') return { label: 'Checks running', tone: 'warn' };
  if (pull.review === 'review_required') return { label: 'Review required', tone: 'warn' };
  if (pull.merge === 'behind') return { label: 'Behind base', tone: 'warn' };
  if (pull.merge === 'blocked') return { label: 'Blocked', tone: 'warn' };
  if (pull.merge === 'clean' || pull.merge === 'has_hooks') return { label: 'Ready to merge', tone: 'good' };
  return { label: 'Open', tone: '' };
}

export const CI_LABELS: Readonly<Record<Pull['ci'], string>> = { success: 'Checks passing', pending: 'Checks running', failure: 'Checks failing', '': 'No checks' };
const REVIEW_LABELS = new Map([['approved', 'Approved'], ['changes_requested', 'Changes requested'], ['review_required', 'Review required']]);
const HOOK_REASONS = new Map([['convention', 'commit convention'], ['repo_boundary', 'repository boundary'], ['never_list', 'never-list'], ['error', 'error']]);
export const HEALTH_LABELS: Readonly<Record<GitHubState, string>> = { ok: 'GitHub up to date', disabled: 'GitHub not connected', unavailable: 'GitHub unavailable', rate_limited: 'GitHub rate limited', unknown: 'GitHub state unknown' };
const HEALTH_NOTES = new Map<GitHubState, string>([
  ['disabled', 'This repository has no GitHub remote, so pull requests and issues are not followed.'],
  ['unavailable', 'Agentflow cannot read GitHub right now. Pull requests and issues show the last values it read.'],
  ['rate_limited', 'GitHub asked Agentflow to wait. Pull requests and issues show the last values it read.'],
]);
const APPROVAL_STATES = new Map<string, Label>([
  ['pending', { label: 'Waiting for approval', tone: 'warn' }], ['approved', { label: 'Approved, not used yet', tone: 'good' }],
  ['consumed', { label: 'Used', tone: 'good' }], ['cancelled', { label: 'Cancelled', tone: '' }], ['expired', { label: 'Expired', tone: 'bad' }],
]);
const EXPIRED: Label = { label: 'Expired', tone: 'bad' };
const CLASS_NAMES = new Map([['local', 'local write'], ['remote', 'remote write']]);
const ISSUE_REASONS = new Map([['completed', 'completed'], ['not_planned', 'not planned']]);
const OUTCOMES = new Map([['consumed', 'used'], ['cancelled', 'cancelled'], ['expired', 'expired']]);

export const words = (value: string): string => value.replaceAll('_', ' ');
const plural = (count: number, one: string, many = one + 's'): string => count + ' ' + (count === 1 ? one : many);
export const reviewLabel = (review: string): string => REVIEW_LABELS.get(review) ?? (review ? words(review) : '');
export const className = (klass: string): string => CLASS_NAMES.get(klass) ?? klass;

/** "4 min 05 s" above a minute, "32 s" below, "" once it has passed. */
export function remaining(ms: number): string {
  const left = Math.ceil(ms / 1000);
  if (left <= 0) return '';
  const hours = Math.floor(left / 3600), minutes = Math.floor(left % 3600 / 60), seconds = left % 60;
  if (hours) return hours + ' h ' + String(minutes).padStart(2, '0') + ' min';
  if (minutes) return minutes + ' min ' + String(seconds).padStart(2, '0') + ' s';
  return seconds + ' s';
}

export function clock(at: number, now: number): string {
  if (!at) return '';
  const date = new Date(at);
  const sameDay = date.toDateString() === new Date(now).toDateString();
  return date.toLocaleString([], sameDay ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** A link is kept only when it is http or https. */
export function outbound(target: string): string {
  try {
    const url = new URL(target);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}

export function issueStatus(issue: Issue): Label {
  if (issue.state !== 'closed') return { label: 'Open', tone: '' };
  const reason = ISSUE_REASONS.get(issue.reason);
  return { label: 'Closed' + (reason ? ' · ' + reason : ''), tone: issue.reason === 'not_planned' ? '' : 'good' };
}

export function recentText(entry: Recent): string {
  if (entry.commit) return entry.commit.subject || 'Commit ' + entry.commit.oid.slice(0, 7);
  const hook = entry.hook;
  if (!hook) return '';
  return (hook.name || 'A') + ' hook ' + hook.outcome + (hook.reason ? ': ' + (HOOK_REASONS.get(hook.reason) ?? words(hook.reason)) : '');
}

export function recentKind(entry: Recent): string {
  const commit = entry.commit;
  if (commit) return [commit.type + (commit.scope ? '(' + commit.scope + ')' : ''), commit.breaking ? 'breaking change' : ''].filter(Boolean).join(' · ');
  return entry.hook?.ms ? 'after ' + entry.hook.ms + ' ms' : '';
}

export function dependsText(pull: Pull, activity: Activity): string {
  if (!pull.dependsOn) return '';
  const parent = activity.pulls.find((other) => other.number === pull.dependsOn);
  return 'Depends on #' + pull.dependsOn + (parent ? ' (' + pullReadiness(parent).label.toLowerCase() + ')' : '');
}

export interface Health { readonly state: GitHubState; readonly label: string; readonly note: string }
export function health(github: Activity['github'], now: number): Health {
  let label = HEALTH_LABELS[github.state];
  if (github.state === 'rate_limited' && github.retryAt) {
    const left = remaining(github.retryAt - now);
    label += left ? ' · retries at ' + clock(github.retryAt, now) + ' (in ' + left + ')' : ' · retrying now';
  }
  return { state: github.state, label, note: HEALTH_NOTES.get(github.state) ?? '' };
}

/** What changed between two activity states, as short sentences. */
export function activityChanges(before: Activity, after: Activity, now: number): string[] {
  const out: string[] = [];
  const old = new Map(before.pulls.map((pull) => [pull.number, pull]));
  for (const pull of after.pulls) {
    const was = old.get(pull.number);
    old.delete(pull.number);
    const ready = pullReadiness(pull).label;
    const review = REVIEW_LABELS.get(pull.review);
    if (!was) out.push('Pull request #' + pull.number + ' opened: ' + (pull.title || 'untitled'));
    else if (pullReadiness(was).label !== ready) out.push('Pull request #' + pull.number + ': ' + ready.toLowerCase());
    else if (was.ci !== pull.ci) out.push('Pull request #' + pull.number + ': ' + CI_LABELS[pull.ci].toLowerCase());
    else if (was.review !== pull.review && review) out.push('Pull request #' + pull.number + ': ' + review.toLowerCase());
  }
  for (const number of old.keys()) out.push('Pull request #' + number + ' is no longer open');
  const issues = new Map(before.issues.map((issue) => [issue.number, issue]));
  for (const issue of after.issues) {
    const was = issues.get(issue.number);
    if (was && was.state !== issue.state) out.push('Issue #' + issue.number + ' ' + (issue.state === 'closed' ? 'closed' : 'reopened'));
  }
  const seen = new Set(before.recent.map((entry) => entry.id));
  for (const entry of after.recent) {
    if (seen.has(entry.id)) continue;
    out.push(entry.commit ? 'New commit' + (entry.commit.branch ? ' on ' + entry.commit.branch : '') + ': ' + recentText(entry) : recentText(entry));
  }
  if (before.github.state !== after.github.state) {
    if (after.github.state === 'ok') out.push('GitHub updates restored');
    else if (after.github.state === 'rate_limited') out.push('GitHub is rate limited' + (after.github.retryAt ? '. Retries at ' + clock(after.github.retryAt, now) : ''));
    else out.push(HEALTH_LABELS[after.github.state]);
  }
  return out;
}

/** At most three changes in one announcement, then a count of the rest. */
export function sentence(changes: readonly string[]): string {
  if (!changes.length) return '';
  const shown = changes.slice(0, 3);
  if (changes.length > shown.length) shown.push('and ' + plural(changes.length - shown.length, 'more change'));
  return shown.join('. ') + '.';
}

export interface Due { readonly label: string; readonly state: '' | 'soon' | 'expired'; readonly left: number }
export function expiry(item: Approval, now: number): Due {
  const left = item.expires ? item.expires - now : 0;
  if (item.expired || (item.expires && left <= 0)) return { label: 'Expired', state: 'expired', left: 0 };
  if (!item.expires) return { label: '', state: '', left: Infinity };
  return { label: 'Expires in ' + remaining(left), state: left <= 60000 ? 'soon' : '', left };
}

/** What one approval row shows at a moment in time. */
export interface ApprovalRow {
  readonly status: Label; readonly expiry: string; readonly expiryState: string; readonly requested: string; readonly klass: string;
  readonly client: string; readonly source: string; readonly id: string;
  /** The command a person runs to answer a plugin's request; "" when there is none. */
  readonly approve: string;
  /** The daemon restarted after the plugin asked: the command only cancels the request. */
  readonly gone: boolean;
}
export function approvalRow(item: Approval, now: number): ApprovalRow {
  const due = expiry(item, now);
  const open = item.state === 'pending' || item.state === 'approved';
  // A plugin's request that the daemon's restart left behind waits for nothing.
  const gone = item.restarted && item.state === 'pending' && due.state !== 'expired';
  const status = open && due.state === 'expired' ? EXPIRED : gone ? { label: 'Daemon restarted', tone: 'bad' as const } : APPROVAL_STATES.get(item.state) ?? { label: words(item.state) || 'Unknown', tone: '' as const };
  const asker = requester(item.requestedBy);
  return {
    status,
    // The countdown changes every second; it is never highlighted.
    expiry: open && due.state !== 'expired' ? due.label : '', expiryState: due.state || 'waiting',
    requested: item.issued ? 'Requested ' + clock(item.issued, now) : '', klass: className(item.klass),
    client: asker ? 'Asked by plugin ' + asker : item.client ? 'Asked by ' + item.client : '',
    // The rule and the ID help answer an open request; an outcome needs neither.
    source: open && item.source ? 'Rule ' + item.source : '', id: open ? item.id : '',
    approve: asker && item.state === 'pending' && due.state !== 'expired' ? approveCommand(item.id) : '', gone,
  };
}

export type ActionName = (action: string) => string;
/** The name a person reads for an action; an unknown one is shown in words. */
export const actionNamer = (known: (action: string) => string | undefined): ActionName =>
  (action) => known(action) || words(action).replaceAll('.', ' · ') || 'Unnamed action';

export function approvalChanges(before: Approvals, after: Approvals, now: number, name: ActionName, lapsed: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const open = new Map(before.open.map((item) => [item.id, item]));
  for (const item of after.open) {
    const was = open.get(item.id);
    if (!was) {
      const due = expiry(item, now);
      out.push('Approval requested: ' + name(item.action) + (due.label ? '. ' + due.label : ''));
    } else if (was.state !== item.state && item.state === 'approved') out.push(name(item.action) + ' approved');
  }
  const known = new Set(before.recent.map((item) => item.id));
  for (const item of after.recent) {
    const outcome = OUTCOMES.get(item.state);
    if (known.has(item.id) || !outcome || lapsed.has(item.id)) continue;
    out.push('Approval for ' + name(item.action) + ' ' + outcome);
  }
  return out;
}

export function waiting(state: Approvals, now: number): number {
  return state.open.filter((item) => item.state === 'pending' && !item.restarted && expiry(item, now).state !== 'expired').length;
}

/** Whether a clock must run: an approval that can still expire, or a GitHub retry time ahead. */
export function counting(activity: Activity | null, approvals: Approvals | null, now: number): boolean {
  const retry = activity?.github.state === 'rate_limited' && activity.github.retryAt > now;
  return retry || Boolean(approvals?.open.some((item) => expiry(item, now).state !== 'expired'));
}

/** The one-minute warning and the expiry of open approvals, each announced once. */
export function tickChanges(approvals: Approvals, now: number, name: ActionName, warned: Set<string>, lapsed: Set<string>): string[] {
  const changes: string[] = [];
  for (const item of approvals.open) {
    const due = expiry(item, now);
    if (due.state === 'expired' && !lapsed.has(item.id)) {
      lapsed.add(item.id);
      changes.push('Approval for ' + name(item.action) + ' expired');
    } else if (due.state === 'soon' && !warned.has(item.id)) {
      warned.add(item.id);
      // An approval that arrives with under a minute left was announced with its time.
      if (due.left > 50000) changes.push('Approval for ' + name(item.action) + ' expires in 1 minute');
    }
  }
  return changes;
}
