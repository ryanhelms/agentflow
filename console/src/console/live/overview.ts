/**
 * The checkout facts of the Overview. The stream's "overview" state (OverviewState in
 * internal/webui/projection_overview.go) keeps them current; `api/state` supplies them until the
 * first snapshot and again when the stream has none for this worktree.
 * Values are read defensively: unknown fields are ignored and missing ones read as empty.
 */
import type { AttentionItem, LoadedState } from '../host';

export interface Overview {
  branch: string;
  /** The short OID, "" before the first commit. */
  head: string;
  oid: string;
  detached: boolean;
  upstream: { name: string; ahead: number; behind: number } | null;
  changed: number;
  staged: number;
  unstaged: number;
  untracked: number;
  /** "", rebase, merge, cherry-pick, revert or bisect. */
  operation: string;
  task: string;
  problems: string[];
}

export function overviewState(raw: unknown): Overview | null {
  if (raw === null || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const count = (value: unknown) => (Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : 0);
  const config = (r.config !== null && typeof r.config === 'object' ? r.config : {}) as Record<string, unknown>;
  const problems = Array.isArray(config.problems) ? config.problems.filter((issue): issue is string => typeof issue === 'string' && issue !== '') : [];
  if (config.valid === false && !problems.length) problems.push('The repository configuration is not valid.');
  const up = r.upstream as Record<string, unknown> | null | undefined;
  const upstream = up !== null && typeof up === 'object' ? { name: text(up.name), ahead: count(up.ahead), behind: count(up.behind) } : null;
  const staged = count(r.staged), unstaged = count(r.unstaged), untracked = count(r.untracked);
  return {
    branch: text(r.branch), head: text(r.head), oid: text(r.oid), detached: r.detached === true, upstream,
    changed: count(r.changed) || staged + unstaged + untracked, staged, unstaged, untracked,
    operation: text(r.operation), task: text(r.task), problems,
  };
}

export const plural = (count: number, one: string, many = one + 's') => count + ' ' + (count === 1 ? one : many);

export const OPERATIONS: Record<string, string> = { rebase: 'Rebase', merge: 'Merge', 'cherry-pick': 'Cherry-pick', revert: 'Revert', bisect: 'Bisect' };

export interface CheckoutFacts { branch: string; head: string; dirty: boolean; operation: string; branchText: string; changes: string }

/** The checkout facts on screen: live when the stream has them, else as loaded. */
export function checkoutFacts(loaded: LoadedState, now: Overview | null): CheckoutFacts {
  if (!now) {
    const count = loaded.dirty_count || 0;
    return {
      branch: loaded.branch || '', head: loaded.head || '', dirty: Boolean(loaded.dirty), operation: '',
      branchText: loaded.branch || 'Detached HEAD', changes: count ? plural(count, 'changed path') : loaded.dirty ? 'Uncommitted changes' : 'None',
    };
  }
  const parts = ([[now.staged, 'staged'], [now.unstaged, 'unstaged'], [now.untracked, 'untracked']] as Array<[number, string]>).filter(([count]) => count).map(([count, label]) => count + ' ' + label);
  const up = now.upstream;
  const sync = up ? [up.ahead && up.ahead + ' ahead', up.behind && up.behind + ' behind'].filter(Boolean).join(', ') : '';
  const branch = now.detached ? '' : now.branch;
  return {
    branch, head: now.head, dirty: now.changed > 0, operation: now.operation,
    branchText: (branch || 'Detached HEAD') + (sync ? ' · ' + sync + (up?.name ? ' ' + up.name : '') : ''),
    changes: parts.join(' · ') || (now.changed ? plural(now.changed, 'changed path') : 'None'),
  };
}

const FOLLOWED: [string, string] = ['Configuration needs attention', 'Uncommitted work'];

/**
 * Configuration problems and uncommitted work follow the stream; every other item (pins, pull
 * requests) stays as the last load reported it.
 */
export function checkoutAttention(loaded: LoadedState, now: Overview | null): AttentionItem[] {
  const listed = loaded.attention || [];
  if (!now) return listed;
  const fresh: AttentionItem[] = now.problems.map((detail) => ({ title: FOLLOWED[0], detail }));
  const facts = checkoutFacts(loaded, now);
  if (facts.dirty) fresh.push({ title: FOLLOWED[1], detail: facts.changes.replaceAll(' · ', ', ') + ' in this worktree. Publication uses only the reviewed configuration file.' });
  return [...fresh, ...listed.filter((entry) => !FOLLOWED.includes(entry.title))];
}

/** A link out of the console: http and https only. Anything else is not a link. */
export function outbound(target: unknown): string {
  if (typeof target !== 'string') return '';
  try {
    const url = new URL(target);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}

export const ROLE_NAMES: Record<string, string> = {
  code_hosting: 'Code hosting', task_management: 'Task management', knowledge_base: 'Knowledge base',
  'devops.checks': 'Checks', 'devops.deployments': 'Deployments', 'devops.releases': 'Releases',
  secops: 'Security operations', notifications: 'Notifications',
};

export const STREAM_LABELS: Record<string, string> = { idle: 'Connecting', connecting: 'Connecting', live: 'Live', reconnecting: 'Reconnecting', resyncing: 'Resyncing', offline: 'Offline' };
export const OFFLINE_NOTES: Record<string, string> = {
  unsupported: 'This console does not serve live updates. Use Resync to reload the checkout.',
  forbidden: 'The console refused the live stream for this worktree. Use Resync to try again.',
  busy: 'Too many live streams are open for this console. Close another console tab, or use Resync.',
  unavailable: 'Live updates are not available for this worktree yet. The console keeps retrying.',
};

export const clock = (at: number | Date) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Names of the common actions an approval or an operation is about (commonActions of app.js). */
export const ACTION_NAMES: Record<string, string> = {
  commit: 'Create a local commit', push: 'Push a branch', pr_open_draft: 'Open a draft pull request',
  pr_open: 'Open a ready pull request', pr_ready_for_review: 'Mark a pull request ready',
  ticket_create: 'Create a task', review_reply: 'Reply to a review',
};

/** A worker request or the notice that Agent Commander cannot be reached (commanderItem of app.js). */
export const commanderItem = (entry: AttentionItem) => Boolean(entry.run_id || entry.request_id) || entry.title === 'Agent Commander unavailable';

/** Why a reply waits for a confirmation (approvalExplanation of app.js). */
export function approvalExplanation(data: { policy?: { action?: string; level?: string; source?: string }; request?: { expires_at?: string }; reason?: string }): string {
  if (!data.policy) return data.reason || '';
  const rule = data.policy;
  let message = rule.action + ' requires ' + rule.level + ' under ' + rule.source + '.';
  if (data.request?.expires_at) message += ' Review by ' + new Date(data.request.expires_at).toLocaleTimeString() + '.';
  return message + (data.reason ? ' ' + data.reason : '');
}
