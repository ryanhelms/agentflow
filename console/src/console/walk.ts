/** What each step would do for one example task under the draft. Pure, so the CLI could say the same. */
import { cap, levelWord, type Diag, type Model, type StepDef } from '../sdk/config';

export function stepFacts(m: Model, diags: Diag[], s: StepDef): string[] {
  const f: string[] = [], b = m.baseBranch(), d = m.defaultBranch().name;
  const task = (ev: string) => { const v = m.transGet(ev); return v === null ? 'Tasks are off. No status changes.' : v === 'none' ? 'The task status stays as it is.' : `The task moves to ${v}.`; };
  if (s.act) f.push(`The agent ${levelWord(m.effective(s.act))}.`);
  switch (s.id) {
    case 'start': f.push(`Branch feat/482-flow-editor is cut from ${b.name}.`, `Its worktree goes in ${m.get('worktree/root')}.`, task('branch.created')); break;
    case 'commit': f.push(`The message must use one of ${(m.get('commit/types') || []).length} types and fit ${m.get('commit/subject_max')} characters.`, m.get('commit/require_key') ? 'A task key is required in the scope.' : 'A task key is optional.', m.get('commit/ai_trailer') ? 'AI attribution trailers are kept.' : 'AI attribution trailers are removed.'); break;
    case 'pr': f.push(`A draft pull request opens into ${b.name}.`, m.get('policy/allow_auto_pr_publication') ? 'It is marked ready without asking.' : 'Marking it ready asks first.', task('pr.opened')); break;
    case 'checks': {
      const rc = b.rules.required_checks || [];
      f.push(rc.length ? `${b.name} waits for ${rc.join(', ')}.` : `${b.name} requires no checks.`, m.prov('secops') === 'none' ? 'Security checks are off.' : `Findings at ${m.get('secops/settings/min_severity')} or above block the merge.`);
      break;
    }
    case 'merge': {
      const r = b.rules;
      f.push(`${cap(r.merge_method || 'squash')} merge into ${b.name}.`, m.get('policy/coordinator_merge') ? 'Only the coordinator merges.' : 'Any agent may merge.', task('pr.merged'),
        m.prov('notifications') === 'none' ? 'No notification is sent.' : `${m.provDef('notifications').name} posts to ${m.get('notifications/settings/destination') || 'no channel'}.`);
      break;
    }
    case 'release': f.push('The next version comes from the commit types.', b.name === d ? `The tag lands on ${d}.` : `${b.name} publishes ${b.pre || 'no'} prereleases. Promotion to ${d} publishes the release.`, m.prov('devops/releases') === 'none' ? 'Releases are off.' : `Published through ${m.provDef('devops/releases').name}.`); break;
    case 'stg': f.push(task('deploy.staging'), m.prov('devops/deployments') === 'none' ? 'Deployments are off. This event never arrives.' : `The event comes from ${m.provDef('devops/deployments').name}.`); break;
    case 'prod': f.push(task('deploy.production')); break;
  }
  diags.filter((x) => x.lvl === 'bad' && x.sel && x.sel.kind === 'step' && x.sel.id === s.id).forEach((x) => f.push('Save would refuse this: ' + x.msg));
  return f;
}
