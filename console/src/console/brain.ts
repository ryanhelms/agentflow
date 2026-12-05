/**
 * What the assistant knows about agentflow configuration. Plugged into the assistant's
 * `assistant.responder` seam by the console. Pure apart from reading the draft and the selection:
 * every change it proposes is a list of commands, so it goes through the same checks as a person.
 */
import { JOB_TEMPLATES, STRATS, TRANS, fmt, laneName, levelWord, presetBranches, presetProtected, stepOf, type ConfigApi, type Sel } from '../sdk/config';
import type { Call, Responder, Step } from '../sdk/assistant';
import { stepFacts } from './walk';

const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const num = (s: string): number | null => {
  const m = s.match(/\b(\d+)\b/);
  if (m && m[1] !== undefined) return +m[1];
  const w: Record<string, number> = { none: 0, zero: 0, one: 1, two: 2, three: 3, four: 4 };
  for (const [k, v] of Object.entries(w)) if (new RegExp('\\b' + k + '\\b').test(s)) return v;
  return null;
};
const go = (view: string): Call => ({ command: 'console.go', input: { view } });
const sel = (kind: Sel['kind'] | undefined, id?: string): Call => ({ command: 'console.select', input: kind ? { kind, id } : {} });
const flash = (path: string): Call => ({ command: 'console.flash', input: { path } });

export function configResponder(cfg: ConfigApi, ctx: () => { sel: Sel | null; view: string }): Responder {
  return {
    suggest() {
      const m = cfg.model(), s = ctx().sel, d = m.defaultBranch().name, list: string[] = [];
      if (m.changes().length) list.push('Save the draft');
      if (ctx().view === 'pipeline') list.push('Add a security scan job');
      if (s && s.kind === 'branch' && s.id !== d && m.branches().some((b) => b.name === s.id && b.role !== 'work')) list.push(`Require two approvals on ${s.id}`);
      if (s) list.push(`Explain this ${s.kind === 'role' ? 'provider' : s.kind}`);
      [`Require two approvals on ${d}`, 'Switch tasks to Jira', `What is open against ${m.baseBranch().name}?`, 'Why can agents not merge?', 'Use the trunk strategy'].forEach((x) => { if (!list.includes(x)) list.push(x); });
      return list;
    },
    respond(q: string): Step[] | null {
      const lc = q.toLowerCase(), m = cfg.model(), st = cfg.store.get(), s = ctx().sel;
      const brOf = (x: string) => m.branches().find((b) => b.role !== 'work' && new RegExp('\\b' + b.name.replace('/*', '').replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '\\b').test(x))
        || (s && s.kind === 'branch' && m.branches().find((b) => b.name === s.id && b.role !== 'work')) || m.defaultBranch();

      if (/^undo\b/.test(lc)) return st.undo.length ? [{ run: { command: 'config.undo' } }, { say: 'Undone.' }] : [{ say: 'There is nothing to undo.' }];

      if (/approv/.test(lc)) {
        const b = brOf(lc), n = num(lc) == null ? 2 : Math.min(6, num(lc) as number), cur = b.rules.approvals, was = cur == null ? 0 : cur;
        const steps: Step[] = [{ tool: `agentflow_config get releases.branches[${b.name}]` }, { tool: 'agentflow_config validate --draft', ms: 360 }];
        if (n === was) return [...steps, { say: `${b.name} already needs ${pl(n, 'approval')}. Nothing to change.` }];
        return [...steps,
          { say: `${b.name} needs ${pl(was, 'approval')} today. This sets it to ${n}.${n < was ? ' That loosens policy, so save asks you to confirm it.' : ''} GitHub branch protection gets the same number when the pull request merges.` },
          { propose: { loose: n < was, lines: [{ file: 'releases.yml', key: `branches[${b.name}].rules.approvals`, from: cur, to: n }, { file: 'GitHub', key: 'required_approving_review_count', from: cur, to: n }],
            apply: [{ command: 'config.branchSet', input: { name: b.name, key: 'rules.approvals', value: n, label: `Assistant: ${pl(n, 'approval')} on ${b.name}`, hard: true } }],
            after: [go('flow'), sel('branch', b.name)] } }];
      }

      if (/jira/.test(lc)) {
        if (m.prov('task_management') === 'jira') return [{ say: 'Tasks already use Jira.' }];
        const d = TRANS.jira?.def ?? {}, evs = ['branch.created', 'pr.opened', 'pr.merged'];
        const values: Record<string, unknown> = { 'task_management/settings/projects': ['PLAT'] };
        evs.forEach((e) => { values['@flow-map/defaults/' + e] = d[e]; });
        return [{ tool: 'agentflow_setup_providers --explain' }, { tool: 'agentflow_config validate --draft', ms: 360 },
          { say: 'This moves Tasks to Jira and maps the delivery events to Jira statuses. Jira needs a site address. I cannot know it, so I left it empty. Checks stop the save until you fill it in.' },
          { propose: { lines: [{ file: 'config.yml', key: 'task_management.provider', from: m.prov('task_management'), to: 'jira' }, { file: 'config.yml', key: 'task_management.settings.projects', to: ['PLAT'] }, ...evs.map((e) => ({ file: 'flow-map.yml', key: 'defaults.' + e, to: d[e] }))],
            apply: [{ command: 'config.switchProvider', input: { role: 'task_management', to: 'jira' } }, { command: 'config.patch', input: { values, label: 'Assistant: Jira projects and status moves' } }],
            after: [go('flow'), sel('role', 'task_management'), flash('task_management/settings/site')] } }];
      }

      if (/merge/.test(lc) && /why|can|who|may|allow/.test(lc)) {
        const cm = m.get('policy/coordinator_merge'), e = m.effective('finish'), b = m.baseBranch(), am = b.rules.agent_merge || 'ask first';
        return [{ tool: 'agentflow_policy_explain finish' },
          { say: `Three settings decide it. ${cm ? 'policy.coordinator_merge is on, so only the coordinator merges.' : 'policy.coordinator_merge is off, so any agent may merge.'} The rule on ${b.name} says agent merge: ${am}. Your effective autonomy for finish is ${e}, so the agent ${levelWord(e)}.` },
          { links: [{ label: 'Show the Merge step', calls: [go('flow'), sel('step', 'merge'), flash('policy/coordinator_merge')] }, { label: `Show ${b.name}`, calls: [go('flow'), sel('branch', b.name)] }] }];
      }

      if (/(open|pending).*(pull|\bprs?\b)|what.?s open|what is open|pull requests/.test(lc)) {
        const b = m.baseBranch().name;
        return [{ tool: `gh pr list --base ${b}`, ms: 700 }, { say: `Two pull requests are open against ${b}. #241, feat(482): flow editor lanes, is a draft and its checks are running. #240, docs: plugin contributions, is ready with one approval. This is example data.` }];
      }

      if (/security|scan|vuln/.test(lc)) {
        const t = JOB_TEMPLATES[0];
        if (m.jobs().some((j) => j.name === t.name)) return [{ say: 'The pipeline already has a security-scan job.' }];
        const on = m.requiredOn();
        return [{ tool: 'agentflow_ci status' }, { tool: 'agentflow_ci plan --draft', ms: 420 },
          { say: `This adds a ${t.name} job that runs ${t.run} on every pull request, and requires it on ${on.map((b) => b.name).join(' and ')}. Save writes the job to .github/workflows/ci.yml. Run a static dry run first to check it.` },
          { propose: { lines: [{ file: 'pipeline.yml', key: `jobs[${t.name}]`, to: 'added' }, ...on.map((b) => ({ file: 'releases.yml', key: `branches[${b.name}].rules.required_checks`, to: 'adds ' + t.check }))],
            apply: [{ command: 'config.addJob', input: { name: t.name } }, { command: 'config.setRequired', input: { job: t.name, on: true } }],
            after: [go('pipeline'), sel('job', t.name)] } }];
      }

      const sk = /trunk/.test(lc) ? 'trunk' : /github flow/.test(lc) ? 'github-flow' : /git ?flow/.test(lc) ? 'gitflow' : /train/.test(lc) ? 'release-train' : null;
      const strat = sk ? STRATS[sk] : undefined;
      if (sk && strat) {
        if (m.get('@releases/strategy') === sk) return [{ say: `The strategy is already ${strat.name}.` }];
        const nb = presetBranches(sk) || [], gone = m.branches().filter((b) => b.role !== 'work' && !nb.some((x) => x.name === b.name)).map((b) => b.name);
        const prot = presetProtected(sk) || [], lo = ((m.get('policy/protected_branches') || []) as string[]).some((x) => !prot.includes(x));
        return [{ tool: 'agentflow_release strategy --explain ' + sk },
          { say: `${strat.name}. ${strat.desc} Work would merge into ${strat.base}.${gone.length ? ` These branches leave the flow: ${gone.join(', ')}.` : ''} Rules on branches that stay are kept.${lo ? ' Fewer branches are protected, which loosens policy.' : ''}` },
          { propose: { loose: lo, lines: [{ file: 'releases.yml', key: 'strategy', from: m.get('@releases/strategy'), to: sk }, { file: 'config.yml', key: 'worktree.base', from: m.get('worktree/base'), to: strat.base }, { file: 'config.yml', key: 'policy.protected_branches', from: m.get('policy/protected_branches'), to: prot }],
            apply: [{ command: 'config.setStrategy', input: { key: sk } }], after: [go('flow'), sel(undefined)] } }];
      }

      const chn = q.match(/#[\w-]+/);
      if (chn && /slack|notif|post|channel/.test(lc)) {
        const cur = m.get('notifications/settings/destination');
        if (m.prov('notifications') !== 'slack') return [{ say: 'Notifications do not use Slack right now. Switch the provider first.' }];
        return [{ say: `This posts delivery news to ${chn[0]} instead of ${cur || 'nowhere'}.` },
          { propose: { lines: [{ file: 'config.yml', key: 'notifications.settings.destination', from: cur, to: chn[0] }], apply: [{ command: 'config.set', input: { path: 'notifications/settings/destination', value: chn[0], label: 'Assistant: Slack channel', key: null } }], after: [go('flow'), sel('role', 'notifications')] } }];
      }

      if (/subject|summary line|characters|chars/.test(lc) && num(lc) != null) {
        const asked = num(lc) as number, n = Math.max(13, Math.min(120, asked)), cur = m.get('commit/subject_max');
        if (n === cur) return [{ say: `The limit is already ${n} characters.` }];
        return [{ say: `This sets the longest commit summary to ${n} characters.${n !== asked ? ' The allowed range is 13 to 120.' : ''}` },
          { propose: { lines: [{ file: 'config.yml', key: 'commit.subject_max', from: cur, to: n }], apply: [{ command: 'config.set', input: { path: 'commit/subject_max', value: n, label: 'Assistant: subject length', key: null } }], after: [go('flow'), sel('step', 'commit')] } }];
      }

      if (/explain|what does|tell me about|this (step|branch|provider|job)|selected/.test(lc)) {
        if (!s) return [{ say: 'Nothing is selected. Select a step, a provider or a branch, then ask again.' }];
        if (s.kind === 'step') { const x = stepOf(s.id); if (x) return [{ tool: 'agentflow_simulate --step ' + x.id, ms: 400 }, { say: `${x.name}. ${x.desc} With this draft: ${stepFacts(m, cfg.diags(), x).join(' ')}` }]; }
        if (s.kind === 'role') { const r = m.roleOf(s.id); return [{ say: `${r.name}. ${r.desc} It uses ${m.provDef(r.id).name}. ${pl(r.steps.length, 'step')} depend${r.steps.length === 1 ? 's' : ''} on it: ${r.steps.map((x) => stepOf(x)?.name).join(', ')}.` }]; }
        if (s.kind === 'branch') {
          const b = m.branches().find((x) => x.name === s.id);
          if (b) { const r = b.rules || {}, ks = Object.keys(r); return [{ say: `${laneName(b)} is a ${b.role} branch. ${ks.length ? 'Its rules: ' + ks.map((k) => `${k.replace(/_/g, ' ')} ${fmt(r[k])}`).join('; ') + '.' : 'It has no rules of its own.'}` }]; }
        }
        if (s.kind === 'job') {
          const j = m.jobs().find((x) => x.name === s.id);
          if (j) return [{ say: `Job ${j.name} runs ${j.run} in stage ${j.stage} on ${j.on}, with a ${j.timeout} minute limit. ${m.isRequired(j) ? 'It is required to merge.' : 'It is not required to merge.'}${j.opaque ? ' Agentflow cannot read its step, so it leaves it as written.' : ''}` }];
        }
      }

      if (/\bsave\b|publish|open (a |the )?(draft )?(pr|pull request)/.test(lc)) {
        const n = m.changes().length;
        if (!n) return [{ say: 'The draft has no changes, so there is nothing to save.' }];
        const bad = cfg.diags().filter((d) => d.lvl === 'bad'), first = bad[0];
        if (first) return [{ tool: 'agentflow_config validate --draft' }, { say: `I cannot save yet. ${pl(bad.length, 'check')} would refuse it. First: ${first.msg} I pass through the same checks as you do.` }, { run: { command: 'console.openDock', input: { side: 'bottom', tab: 'checks' } } }];
        return [{ tool: 'agentflow_config validate --draft' }, { say: `${pl(n, 'change')} pass validation. The review is open. You confirm it. I pass through the same checks as you do.` }, { run: { command: 'console.open', input: { dialog: 'save' } } }];
      }

      if (/dry run|simulate|walk/.test(lc)) return [{ say: 'Starting a walk-through of one task through the draft.' }, { run: { command: 'console.walk' } }];
      if (/node|runtime|copilot/.test(lc)) return [{ tool: 'node --version', ms: 300 }, { say: 'Node is installed, so the assistant runtime is running. If it were missing, I would offer to install it and ask you first.' }];
      return null;
    },
  };
}
