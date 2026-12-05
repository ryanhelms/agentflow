/** What a save would do, and the shared presets. Pure: the dialogs render these, the part applies them. */
import { FILES, PRESET_LIST, STRATS, presetBranches, presetProtected } from './data';
import { clone, fmt, modelOf, pls, type Model } from './model';
import type { Change, Diag, DraftState, FileDef, Values } from './types';

export interface SavePlan {
  changes: Change[];
  bad: Diag[];
  loose: Change[];
  repo: Change[];
  local: Change[];
  files: FileDef[];
  /** The pipeline changed, so the workflow file is written too. */
  pipeline: boolean;
  /** Changes that also change GitHub branch protection when the pull request merges. */
  protection: Change[];
  number: number;
  branch: string;
  base: string;
  steps: string[];
  summary: string;
}

export function saveSummary(ch: Change[]): string {
  const lo = ch.filter((c) => c.loose).length;
  const first = ch.slice(0, 3).map((c) => `${c.label} ${c.from === undefined ? 'is added' : c.to === undefined ? 'is removed' : 'goes from ' + fmt(c.from) + ' to ' + fmt(c.to)}`);
  return `Summary: ${first.join('; ')}${ch.length > 3 ? `; and ${ch.length - 3} more` : ''}. ${lo ? pls(lo, 'change') + (lo === 1 ? ' loosens' : ' loosen') + ' policy.' : 'Nothing loosens policy.'}`;
}

export function savePlan(s: DraftState): SavePlan {
  const m = modelOf(s);
  const changes = m.changes();
  const repo = changes.filter((c) => c.file.dest === 'pr'), local = changes.filter((c) => c.file.dest === 'local');
  const files = FILES.filter((f) => repo.some((c) => c.file === f));
  const pipeline = repo.some((c) => c.file.id === 'pipeline');
  const number = 242 + s.saves, branch = `agentflow/config-${number}`;
  const written = files.length + (pipeline ? 1 : 0);
  return {
    changes, repo, local, files, pipeline, number, branch,
    bad: m.diags().filter((d) => d.lvl === 'bad'),
    loose: changes.filter((c) => c.loose),
    protection: changes.filter((c) => /rules\.(required_checks|approvals)$/.test(c.label) || c.p === 'policy/protected_branches'),
    base: m.baseBranch().name,
    steps: ['Validate against the selected providers', 'Build the file preview']
      .concat(repo.length ? [`Create branch ${branch}`, `Write ${pls(written, 'file')}`, `Open draft pull request #${number}`] : [], local.length ? ['Save the personal file'] : []),
    summary: saveSummary(changes),
  };
}

const stratPatch = (key: string): Values => ({ '@releases/strategy': key, '@releases/branches': presetBranches(key), 'policy/protected_branches': presetProtected(key), 'worktree/base': STRATS[key]?.base });

/** The draft values one preset would set. */
export function presetPatch(id: string, m: Model): Values {
  if (id === 'strict-review') {
    const br = clone(m.branches());
    br.forEach((b) => { if (b.role === 'default' || b.role === 'integration') b.rules = { ...b.rules, approvals: 2, agent_merge: 'never' }; });
    return { '@releases/branches': br, 'policy/coordinator_merge': true, 'policy/allow_auto_pr_publication': false, 'secops/provider': 'github', 'secops/settings/min_severity': 'medium' };
  }
  if (id === 'solo-trunk') {
    const p = stratPatch('trunk');
    const main = (p['@releases/branches'] as any[]).find((b) => b.role === 'default');
    main.rules = { required_checks: ['ci / test', 'ci / lint'], approvals: 0, merge_method: 'squash', agent_merge: 'automatic' };
    p['policy/coordinator_merge'] = false;
    return p;
  }
  if (id === 'gitflow-rc') return stratPatch('gitflow');
  if (id === 'release-train') return stratPatch('release-train');
  return {};
}

export const presetOf = (id: string) => PRESET_LIST.find((p) => p.id === id);
