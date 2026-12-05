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

/** The stream states at step `n` of the example. */
export function exampleStates(n: number): LiveStates {
  return { overview: OVERVIEW[n % OVERVIEW.length], activity: null, approvals: null, timeline: null, tabs: null };
}
