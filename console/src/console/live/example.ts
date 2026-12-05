/**
 * Example data for the screens that read the daemon: what `api/state` and the stream's states
 * would deliver, for the demo build only. The simulated daemon (daemon.ts) feeds it into the same
 * store fields the real host fills, so the same components show it. Nothing here is real.
 */
import type { LiveStates, LoadedState } from '../host';

export const EXAMPLE_LOADED: LoadedState = {
  root: '/Users/example/agentflow', repository: 'ryanhelms/agentflow', version: '0.69.0', pin: 'v0.69.0',
  branch: 'develop', head: 'a1b2c3d4e5f60718', dirty: true, dirty_count: 2,
  attention: [
    { title: 'Pull request #241 is waiting for review', detail: 'feat(482): add lane layout · ryanhelms/agentflow', url: 'https://github.com/ryanhelms/agentflow/pull/241' },
    { title: 'Checks failed on #240', detail: 'convention · 1 commit message refused' },
  ],
  config: { problems: [], providers: { roles: [
    { role: 'code_hosting', selected: 'github' }, { role: 'task_management', selected: 'linear' }, { role: 'knowledge_base', selected: '' },
    { role: 'devops.checks', selected: 'github' }, { role: 'devops.releases', selected: 'github' }, { role: 'notifications', selected: 'slack' },
  ] } },
};

const base = { branch: 'develop', head: 'a1b2c3d', oid: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', detached: false, upstream: { name: 'origin/develop', ahead: 0, behind: 0 }, changed: 2, staged: 0, unstaged: 2, untracked: 0, operation: '', task: '', config: { valid: true, problems: [] as string[] } };

/** The "overview" state, one frame after another: the changes a reader would see arrive live. */
const OVERVIEW = [
  base,
  { ...base, staged: 1, unstaged: 1 },
  { ...base, branch: 'feat/482-flow-editor', head: 'c4d5e6f', oid: 'c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f7', upstream: { name: 'origin/feat/482-flow-editor', ahead: 1, behind: 0 }, changed: 0, staged: 0, unstaged: 0, task: 'ryanhelms/agentflow#482' },
  { ...base, branch: 'feat/482-flow-editor', head: 'c4d5e6f', upstream: { name: 'origin/feat/482-flow-editor', ahead: 1, behind: 2 }, changed: 0, staged: 0, unstaged: 0, operation: 'rebase' },
  { ...base, changed: 1, staged: 0, unstaged: 0, untracked: 1, config: { valid: false, problems: ['commit.types must be a list'] } },
];

const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const pull = (number: number, title: string, extra: Record<string, unknown>) => ({ number, title, url: 'https://github.com/ryanhelms/agentflow/pull/' + number, state: 'open', draft: false, head_ref: 'feat/' + number, base_ref: 'develop', author: 'ryanhelms', ...extra });

/** The "activity" state: pull requests, issues, recent commits and stopped hooks. */
const activity = (n: number) => ({
  pulls: [
    pull(241, 'feat(482): add lane layout', { review_decision: n % 3 ? 'approved' : 'review_required', merge_state: 'clean', ci: n % 3 === 1 ? 'pending' : 'success', worktree: 'main' }),
    pull(240, 'fix(479): keep the base lane next to work', { ci: 'failure', failed: ['convention'], merge_state: 'blocked' }),
    pull(242, 'docs: describe the flow editor', { draft: true, depends_on: 241, base_ref: 'feat/241' }),
  ],
  issues: [{ number: 482, title: 'Flow editor', url: 'https://github.com/ryanhelms/agentflow/issues/482', state: 'open', labels: ['console'], assignees: ['ryanhelms'], worktree: 'main' }],
  recent: [
    ...(n % 2 ? [{ event_id: 'c' + n, type: 'commit.created', time: at(-5000), worktree: 'main', commit: { oid: '5e6f7a8b9c0d', branch: 'feat/482-flow-editor', subject: 'feat(482): add lane layout', type: 'feat', scope: '482' } }] : []),
    { event_id: 'c0', type: 'commit.created', time: at(-900000), worktree: 'main', commit: { oid: '9f8e7d6c5b4a', branch: 'develop', subject: 'fix(479): keep base lane next to work', type: 'fix', scope: '479' } },
    { event_id: 'h0', type: 'hook.ran', time: at(-1800000), worktree: 'main', hook: { hook: 'commit-msg', client: 'claude-code', outcome: 'blocked', reason: 'convention', duration_ms: 12 } },
  ],
  github: { state: 'ok' }, handoff: '',
});

// the approval's times are fixed when the page opens, so its countdown runs
const ASKED = at(-60000), DUE = at(240000);
/** The "approvals" state: one request that waits, then is approved and used. */
const approvals = (n: number) => {
  const push = { operation_id: 'op_' + '4'.repeat(32), action: 'push', class: 'remote', client: 'claude-code', policy_source: '.agentflow/config.yml', issued_at: ASKED, expires_at: DUE };
  const used = { operation_id: 'op_' + '1'.repeat(32), action: 'commit', class: 'local', client: 'claude-code', policy_source: '.agentflow/config.yml', issued_at: at(-3600000), expires_at: at(-3300000), state: 'consumed' };
  const step = n % 4;
  return step < 2 ? { open: [{ ...push, state: step ? 'approved' : 'pending' }], recent: [used] } : { open: [], recent: [{ ...push, state: 'consumed' }, used] };
};

/** Worker requests, as `api/activity` would report them to a tab that Agent Commander opened. */
export const EXAMPLE_REQUESTS = [{ title: 'Worker asks: which base branch?', detail: 'feat/482-flow-editor · asked 2 minutes ago', run_id: 'run-example', request_id: 'req-example' }];

/** The stream states at step `n` of the example. */
export function exampleStates(n: number): LiveStates {
  return { overview: OVERVIEW[n % OVERVIEW.length], activity: activity(n), approvals: approvals(n), timeline: null, tabs: null, harnesses: { detector: true, auto_probe: true, checked_at: at(-5000), registry: { agents: 2 }, harnesses: [
    { id: 'gemini', name: 'Gemini CLI', kind: 'native', state: 'native', code: 'ok', command: 'gemini', path: '~/.local/bin/gemini', probe: { status: 'ok', code: 'ok', probed_at: at(-60000), duration_ms: 500 }, auth: { status: 'unknown', code: 'no_check' } },
    { id: 'cursor', name: 'Cursor', kind: 'native', state: 'native', code: n % 2 ? 'ok' : 'not_probed', command: 'cursor-agent', probe: n % 2 ? { status: 'ok', code: 'ok', probed_at: at(-5000) } : { status: 'none', code: 'not_probed' }, auth: { status: 'unknown', code: 'no_check' } },
  ] }, plugins: { host: true, plugins: [{ id: 'timeline-notes', name: 'Timeline notes', version: '1.0.0', tier: 'declarative', enabled: true, state: n % 3 === 1 ? 'degraded' : 'running', description: 'Adds notes to the timeline.', extensions: [], permissions: { subscribe: [], publish: [], invoke: [] } }], dead_letters: [] }, settings: { revisions: { personal: "p1", repo: "r" + (n % 2) }, catalog_revision: "sha256:fixture-1", values: [
    { id: 'repo:task_management.provider', layer: { set: true, json: 'github-issues' }, effective: { set: true, json: 'github-issues' }, source: 'repo', active: true },
    { id: 'repo:commit.subject_max', layer: { set: true, json: n % 2 ? 80 : 72 }, effective: { set: true, json: n % 2 ? 80 : 72 }, source: 'repo', active: true },
    { id: 'repo:commit.require_key', layer: { set: true, json: false }, effective: { set: true, json: false }, source: 'repo', active: true },
  ], problems: [], branch: "develop", protected: false } };
}
