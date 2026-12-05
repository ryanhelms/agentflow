import { useState, type ReactNode } from 'react';
import { usePart, useStore } from '../../sdk/core';
import {
  BRANCH_ROLES, COST, LEVELS, RULES, STEPS, STRATS, TRANS, VERBS, actScope, clone, dot, fieldErr, fmt, laneName, levelWord, stepOf,
  type Branch, type ConfigApi, type FieldDef, type Job, type RoleDef, type StepDef,
} from '../../sdk/config';
import type { DiagramApi } from '../../sdk/diagram';
import { Code, Flag, Glyph, IconButton, OptionSelect, Section, type UiApi } from '../../sdk/ui';
import { Button, Input } from '@agentflow/design-components/atoms';
import { Note, UsesList } from '../molecules';
import type { ConsoleApi } from '../part';
import { AddProperty, ConfigField, type FieldAccess } from './ConfigField';

function useParts() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  const st = useStore(cfg.store);
  const cs = useStore(con.store);
  return { cfg, con, st, cs, m: cfg.model(), ro: cs.ro };
}

function Head({ k, title, children }: { k: ReactNode; title: string; children?: ReactNode }) {
  return (
    <header className="ih">
      <div className="k">{k}</div>
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
    </header>
  );
}

/* ── the flow as a whole ── */
function FlowSubject() {
  const { cfg, con, m, ro } = useParts();
  const [name, setName] = useState('');
  const [role, setRole] = useState('integration');
  const st = STRATS[m.get('@releases/strategy')] || STRATS.custom;
  const strat = m.fieldDef('@releases/strategy') || { p: '@releases/strategy', label: 'Branching strategy', w: 'strategy' as const }, base = m.fieldDef('worktree/base') || { p: 'worktree/base', label: 'Integration branch', w: 'branch' as const };
  const add = () => { const out = cfg.addBranch({ name, role }); if (out.ok) { con.select({ kind: 'branch', id: name.trim() }); setName(''); } };
  if (cfg.real()) return <>
    <Head k="flow" title="Delivery flow">Select a step, provider or configured branch to inspect it. Drag Merge to change the integration branch.</Head>
    <Section title="Configuration"><ConfigField f={base} o={{ disabled: !m.fieldDef('worktree/base') }} /><ConfigField f={strat} o={{ disabled: !m.fieldDef('@releases/strategy') }} /></Section>
    <Section title="Branches"><UsesList label="Branches" items={m.branches().map((b) => ({ key: b.name, a: b.name, b: b.role, onClick: () => con.select({ kind: 'branch', id: b.name }) }))} /><Note>Branches shown here come from the checkout and named configuration fields.</Note></Section>
    <Section title="Providers"><UsesList label="Providers" items={m.roles.map((r) => ({ key: r.id, a: r.name, b: m.provDef(r.id).name, onClick: () => con.select({ kind: 'role', id: r.id }) }))} /></Section>
  </>;
  return (
    <>
      <Head k="flow" title="Delivery flow">Select a step, a provider or a branch to edit it. Drag Merge to change where work lands.</Head>
      <Section title="Strategy">
        <ConfigField f={{ ...strat, desc: st?.desc }} />
        <ConfigField f={base} />
        {!ro ? <Button size="sm" onClick={() => con.open({ dialog: 'presets' })}><Glyph name="box" size={14} />Load a preset</Button> : null}
      </Section>
      <Section title="Branches">
        <UsesList label="Branches" items={m.branches().map((b) => ({ key: b.name, a: laneName(b), b: b.role, onClick: () => con.select({ kind: 'branch', id: b.name }) }))} />
        {!ro ? (
          <form className="addrow" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <Input mono value={name} onChange={(e) => setName(e.target.value)} placeholder="New branch, such as staging" aria-label="New branch name" spellCheck={false} autoComplete="off" />
            <OptionSelect value={role} options={BRANCH_ROLES.filter((r) => r !== 'default')} onChange={setRole} label="Role" small />
            <IconButton icon="plus" label="Add branch" type="submit" />
          </form>
        ) : null}
      </Section>
      <Section title="Providers">
        <UsesList label="Providers" items={m.roles.map((r) => ({ key: r.id, a: r.name, b: m.provDef(r.id).name, onClick: () => con.select({ kind: 'role', id: r.id }) }))} />
      </Section>
      <Section>
        <Note>Demo with example data. Nothing is read from or written to a repository.</Note>
      </Section>
    </>
  );
}

/* the status a task moves to when an event arrives */
export function TransField({ ev, label }: { ev: string; label?: string }) {
  const { m } = useParts();
  const k = m.transKind();
  if (!k) return null;
  const t = TRANS[k], p = m.transPath(ev) as string;
  if (!t) return null;
  return <ConfigField f={{ p, label: label || `When ${ev} arrives, move the task to`, w: 'select', opts: t.opts, def: t.def[ev] || 'none' }} o={{ get: () => m.transGet(ev) }} />;
}

function Autonomy({ s }: { s: StepDef }) {
  const { cfg, m } = useParts();
  const act = s.act as string, p = 'policy/max_autonomy/actions/' + act, sc = actScope(act);
  const e = m.effective(act);
  const inherited = () => m.get('policy/max_autonomy/' + sc);
  return (
    <Section title="Autonomy" right={<span className="su">{sc} action</span>}>
      <Note icon="shield">{e ? <><b>Effective: {e}. </b>The agent {levelWord(e)}. Your level is {m.personalLevel(act)}. The repository allows up to {m.ceiling(act)}.</> : 'Effective autonomy is unavailable until its settings arrive.'}</Note>
      <ConfigField
        f={{ p, label: 'Repository ceiling for ' + act, w: 'select', opts: [{ v: '', l: `Same as other ${sc} actions` }, ...LEVELS.map((l) => ({ v: l, l }))] as any, def: '', desc: 'No person can go above this in this repository.',
          loose: (a: string, b: string) => LEVELS.indexOf((b || inherited()) as any) > LEVELS.indexOf((a || inherited()) as any) }}
        o={{ get: () => (p in m.V ? m.V[p] : ''), apply: (v) => cfg.set({ path: p, value: v === '' ? undefined : v }) }}
      />
    </Section>
  );
}

function StepSubject({ s }: { s: StepDef }) {
  const { cfg, con, st, m, ro } = useParts();
  const dg = usePart<DiagramApi>('diagram');
  const lens = useStore(dg.store, (x) => x.lens);
  const unavailable = m.real && m.prov('task_management') === 'unavailable';
  const k = unavailable ? null : m.transKind();
  const available = m.real ? s.f.map((f) => m.fieldDef(f.p)).filter((f): f is FieldDef => !!f) : s.f;
  const shown = m.shownFields(available, st.added);
  const hidden = available.filter((f) => !shown.some((item) => item.p === f.p));
  const uses = m.roles.filter((r) => r.steps.includes(s.id));
  let rules: ReactNode = null;
  if (s.real) {
    rules = (
      <Section title="Event rule">
        {k ? <TransField ev={s.ev} /> : <Note>{unavailable ? 'The task provider is unavailable.' : 'Tasks is off, so this event changes no task.'} <Button variant="link" onClick={() => con.select({ kind: 'role', id: 'task_management' })}>Open Tasks</Button></Note>}
      </Section>
    );
  } else if (s.verbs && k) {
    const set = VERBS.filter((v) => (m.transPath(v) as string) in m.V || (!m.real && TRANS[k]?.def[v]) || st.added['verb:' + v]);
    const rest = VERBS.filter((v) => !set.includes(v));
    rules = (
      <Section title="Commit verbs" right={<span className="su">typed in a commit message</span>}>
        {set.map((v) => <TransField key={v} ev={v} label={`${v} moves the task to`} />)}
        <AddProperty label="Add verb" items={rest.map((v) => ({ key: v, label: v, path: dot(m.transPath(v) as string), desc: 'Add a rule for this verb' }))}
          onPick={(v) => { cfg.reveal({ key: 'verb:' + v }); con.flash({ path: m.transPath(v) as string }); }} />
      </Section>
    );
  }
  return (
    <>
      <Head k={<><span>{s.ev}</span>{s.real ? <Flag>event</Flag> : null}{s.act ? <Flag title="Action name in the autonomy settings">{s.act}</Flag> : null}</>} title={s.name}>{s.desc}</Head>
      {s.f.length ? (
        <Section title="Settings">
          {shown.map((f) => <ConfigField key={f.p} f={f} />)}
          <AddProperty label={`Add property (${hidden.length} more)`} items={hidden.map((f) => ({ key: f.p, label: f.label, path: dot(f.p), desc: f.desc }))}
            onPick={(p) => { cfg.reveal({ key: p }); con.flash({ path: p }); }} />
        </Section>
      ) : null}
      {rules}
      <Section title="Uses">
        <UsesList items={uses.map((r) => ({ key: r.id, a: r.name, b: m.provDef(r.id).name, onClick: () => con.select({ kind: 'role', id: r.id }) }))} />
      </Section>
      {s.act ? <Autonomy s={s} /> : null}
      {lens === 'cost' ? <Section title="CI cost"><Note icon="plugin">About {COST[s.id]} CI minutes each run. From plugin ci-cost, example numbers.</Note></Section> : null}
    </>
  );
}

function RoleSubject({ r }: { r: RoleDef }) {
  const { cfg, con, st, m, ro } = useParts();
  const cur = m.prov(r.id), pd = m.provDef(r.id), note = st.notes[r.id];
  const fs = m.roleFields(r.id), shown = m.shownFields(fs, st.added), hidden = fs.filter((f) => !shown.includes(f));
  const k = r.id === 'task_management' && cur !== 'unavailable' ? m.transKind() : null;
  const evs = ['branch.created', 'pr.opened', 'pr.merged', 'deploy.staging', 'deploy.production'];
  const name = (id: string) => (r.prov[id] || { name: id }).name;
  const need = fs.filter((f) => f.req && fieldErr(f, m.get(f.p))).map((f) => f.label);
  return (
    <>
      <Head k={dot(r.id + '/provider')} title={r.name}>{r.desc}</Head>
      <Section title="Provider">
        <div className="radio" role="radiogroup" aria-label={r.name + ' provider'}>
          {Object.entries(r.prov).map(([id, pv]) => (
            <button key={id} type="button" role="radio" aria-checked={id === cur} disabled={ro} onClick={() => { if (id !== cur) cfg.switchProvider({ role: r.id, to: id }); }}>
              <span className="grow">{pv.name}</span>
              {pv.plug ? <Flag tone="info" title={'From plugin ' + pv.plug}>Plugin</Flag> : null}
              {id === r.def ? <span className="su">default</span> : null}
            </button>
          ))}
        </div>
        {pd.missing ? <Note tone="warn">{cur === 'unavailable' ? 'Provider details are unavailable.' : `${cur} comes from a plugin that is off. Turn the plugin on, or pick another provider.`}</Note> : null}
        {note && note.to === cur ? (
          <Note icon="sync">
            <b>{name(note.from)} to {name(note.to)}. </b>
            {note.kept.length ? `Kept: ${note.kept.join(', ')}. ` : ''}
            {note.removed.length ? `Removed: ${note.removed.join(', ')}. ` : ''}
            {!note.kept.length && !note.removed.length ? 'No settings were affected. ' : ''}
            {need.length ? `Now required: ${need.join(', ')}. ` : ''}
            {!ro ? <Button variant="link" onClick={() => { cfg.clearNote({ role: r.id }); cfg.undo(); }}>Undo</Button> : null}
          </Note>
        ) : null}
      </Section>
      {fs.length ? (
        <Section title={pd.name + ' settings'}>
          {shown.map((f) => <ConfigField key={f.p} f={f} />)}
          <AddProperty label={`Add property (${hidden.length} more)`} items={hidden.map((f) => ({ key: f.p, label: f.label, path: dot(f.p), desc: f.desc }))}
            onPick={(p) => { cfg.reveal({ key: p }); con.flash({ path: p }); }} />
        </Section>
      ) : null}
      {k ? (
        <Section title="Status moves" right={<span className="su">{TRANS[k]?.map ? 'flow-map.yml' : 'config.yml'}</span>}>
          <UsesList items={evs.map((ev) => {
            const step = STEPS.find((x) => x.ev === ev) as StepDef;
            return { key: ev, a: ev, b: String(m.transGet(ev)), onClick: () => { con.select({ kind: 'step', id: step.id }); con.flash({ path: m.transPath(ev) as string }); } };
          })} />
        </Section>
      ) : null}
      <Section title="Used by">
        <UsesList items={r.steps.map((id) => { const s = stepOf(id) as StepDef; return { key: id, a: s.name, b: s.ev, onClick: () => con.select({ kind: 'step', id }) }; })} />
      </Section>
    </>
  );
}

/* ── a branch: its fields live inside the branches list of releases.yml ── */
export function useBranchAccess() {
  const { cfg, st } = useParts();
  return (name: string, key: string, label: string, x: { hard?: boolean; extra?: ReactNode } = {}): FieldAccess => {
    const pick = (l: Branch[] | undefined) => {
      const o = (l || []).find((y) => y.name === name);
      if (!o) return undefined;
      return key.startsWith('rules.') ? (o.rules || {})[key.slice(6)] : (o as any)[key];
    };
    return {
      path: `branches[${name}].${key}`, file: '.agentflow/releases.yml', isSet: () => true, extra: x.extra,
      get: () => pick(st.V['@releases/branches']), saved: () => pick(st.saved['@releases/branches']),
      apply: (v) => { cfg.branchSet({ name, key, value: v, label: `${name}: ${label}`, hard: x.hard }); },
      revert: () => { cfg.branchSet({ name, key, value: clone(pick(st.saved['@releases/branches'])), label: 'Revert ' + key, hard: true }); },
    };
  };
}

function Protection({ name }: { name: string }) {
  const { st, m } = useParts();
  const ui = usePart<UiApi>('ui');
  const b = m.branches().find((x) => x.name === name) as Branch;
  const sb = ((st.saved['@releases/branches'] || []) as Branch[]).find((x) => x.name === name) || ({ rules: {} } as Branch);
  const prot = (m.get('policy/protected_branches') || []).includes(name), was = (st.saved['policy/protected_branches'] || []).includes(name);
  if (m.prov('code_hosting') === 'none') return <Note>Code hosting is off. These rules apply inside agentflow only.</Note>;
  const rc = (r: Branch['rules']) => fmt((r || {}).required_checks || []), ap = (r: Branch['rules']) => ((r || {}).approvals == null ? 'unset' : String(r.approvals));
  const rows: Array<[string, string, string]> = [
    ['Protected', was ? 'yes' : 'no', prot ? 'yes' : 'no'],
    ['Required checks', was ? rc(sb.rules) : 'none', prot ? rc(b.rules) : 'none'],
    ['Approvals', was ? ap(sb.rules) : 'unset', prot ? ap(b.rules) : 'unset'],
  ];
  const line = `agentflow release protect --branch ${name} --dry-run`;
  return (
    <>
      <div className="cmp" role="table" aria-label="GitHub branch protection">
        <div className="hd" role="columnheader">Setting</div><div className="hd" role="columnheader">On GitHub now</div><div className="hd" role="columnheader">After save</div>
        {rows.map(([l, a, c]) => (
          <div key={l} role="row" style={{ display: 'contents' }}>
            <div role="cell">{l}</div><div role="cell" className="mono">{a}</div><div role="cell" className={a !== c ? 'mono df' : 'mono'}>{c}</div>
          </div>
        ))}
      </div>
      <p className="fh">Applied when the pull request merges. Merge method and agent merge stay in agentflow.</p>
      <div className="fp"><button type="button" data-tip="Copy command" onClick={() => ui.copy({ text: line, what: 'Command' })}>{line}</button></div>
    </>
  );
}

function BranchSubject({ name }: { name: string }) {
  const { cfg, con, st, m, ro } = useParts();
  const access = useBranchAccess();
  const b = m.branches().find((x) => x.name === name);
  if (!b) return <FlowSubject />;
  if (cfg.real()) return <><Head k="configuration" title={name}>This branch is named by the checkout or repository configuration.</Head>
    <Section title="Repository settings"><ConfigField f={{ p: 'worktree/base', label: 'Integration branch', w: 'branch' }} /><ConfigField f={{ p: 'policy/protected_branches', label: 'Protected branches', w: 'chips' }} />
      <ConfigField f={{ p: '@releases/default_branch', label: 'Default release branch', w: 'text' }} o={{ disabled: !cfg.real()?.store.get().files.some((f) => f.path === '.agentflow/releases.yml' && f.editable) }} /></Section></>;
  const work = b.role === 'work', base = m.baseBranch();
  const on = STEPS.filter((s, i) => (work ? i < 4 : s.id === 'merge' ? base === b : i > 4 && b.role === 'default'));
  const stepsHere = on.length ? <Section title="Steps on this branch"><UsesList items={on.map((s) => ({ key: s.id, a: s.name, b: s.ev, onClick: () => con.select({ kind: 'step', id: s.id }) }))} /></Section> : null;
  if (work) {
    return (
      <>
        <Head k="releases.yml" title="Task branches">One short branch for each task. Agentflow creates and removes them.</Head>
        <Section title="Branch">
          <ConfigField f={{ p: `@releases/branches#${name}.pre`, label: 'Prerelease channel', w: 'text', sug: ['pr', 'dev'], desc: 'Builds from task branches are tagged with this.' }} o={access(name, 'pre', 'Prerelease channel')} />
          <Note icon="branch">Cut from {base.name} and merged back into it. <Button variant="link" onClick={() => { con.select({ kind: 'step', id: 'start' }); con.flash({ path: 'worktree/base' }); }}>Change the integration branch</Button></Note>
        </Section>
        {stepsHere}
      </>
    );
  }
  const unset = RULES.filter((r) => !(r.k in (b.rules || {})));
  const prot = (m.get('policy/protected_branches') || []) as string[];
  const savedProt = (st.saved['policy/protected_branches'] || []) as string[];
  const setProt = (v: boolean) => { const l = prot.filter((x) => x !== name); cfg.set({ path: 'policy/protected_branches', value: v ? [...l, name] : l, label: `${name}: protected` }); };
  const about: Record<string, string> = { default: 'Releases are cut here.', integration: 'Work collects here before it is promoted.', release: 'A release is stabilised here.', hotfix: 'Urgent fixes for a released version.', other: 'A branch with its own rules.' };
  return (
    <>
      <Head k={`releases.yml branches[${name}]`} title={name}>{about[b.role]}</Head>
      <Section title="Branch">
        <ConfigField f={{ p: `@releases/branches#${name}.role`, label: 'Role', w: 'select', opts: BRANCH_ROLES }} o={access(name, 'role', 'Role', { hard: true })} />
        <ConfigField f={{ p: `@releases/branches#${name}.pre`, label: 'Prerelease channel', w: 'text', sug: ['alpha', 'beta', 'rc', 'next', 'hotfix'], ph: 'none: stable releases', desc: 'Versions built here carry this label.' }} o={access(name, 'pre', 'Prerelease channel')} />
        <ConfigField f={{ p: 'policy/protected_branches#' + name, label: 'Protected', w: 'toggle', desc: 'Agents never push here directly.', loose: (a: boolean, c: boolean) => a && !c }}
          o={{ path: 'policy.protected_branches', file: '.agentflow/config.yml', isSet: () => true, get: () => prot.includes(name), saved: () => savedProt.includes(name), apply: (v) => setProt(!!v), revert: () => setProt(savedProt.includes(name)) }} />
      </Section>
      <Section title="Rules" right={<span className="su">schema: branch rule</span>}>
        {RULES.filter((r) => r.k in (b.rules || {})).map((r) => (
          <ConfigField key={r.k}
            f={{ p: `@releases/branches#${name}.rules.${r.k}`, label: r.label, w: r.w, opts: r.opts, min: r.min, max: r.max, desc: r.desc, def: r.k === 'approvals' ? 0 : r.def,
              loose: r.k === 'required_checks' ? (a: string[], c: string[]) => (a || []).some((y) => !(c || []).includes(y)) : r.loose,
              sug: r.k === 'required_checks' ? m.jobs().map((j) => j.check) : r.sug }}
            o={access(name, 'rules.' + r.k, r.label, { extra: !ro ? <IconButton small icon="x" label="Remove this rule" onClick={() => cfg.branchSet({ name, key: 'rules.' + r.k, value: undefined, label: `${name}: remove ${r.label}`, hard: true })} /> : null })} />
        ))}
        <AddProperty label="Add rule" items={unset.map((r) => ({ key: r.k, label: r.label, path: 'rules.' + r.k, desc: r.desc }))}
          onPick={(k) => { const r = RULES.find((x) => x.k === k); if (!r) return; cfg.branchSet({ name, key: 'rules.' + k, value: r.w === 'chips' ? [] : r.def, label: `${name}: add ${r.label}`, hard: true }); con.flash({ path: `@releases/branches#${name}.rules.${k}` }); }} />
      </Section>
      <Section title="GitHub branch protection"><Protection name={name} /></Section>
      {stepsHere}
      {!ro && b.role !== 'default' ? (
        <Section><Button size="sm" onClick={() => { if (cfg.removeBranch({ name }).ok) con.select({}); }}><Glyph name="trash" size={14} />Remove branch</Button></Section>
      ) : null}
    </>
  );
}

/* ── a CI job: its fields live inside the jobs list of pipeline.yml ── */
export function useJobAccess(name: string) {
  const { cfg, st } = useParts();
  return (key: keyof Job & string, label: string): FieldAccess => {
    const pick = (l: Job[] | undefined) => ((l || []).find((y) => y.name === name) || ({} as Job))[key];
    return {
      path: `jobs[${name}].${key}`, file: '.agentflow/pipeline.yml', isSet: () => true,
      get: () => pick(st.V['@pipeline/jobs']), saved: () => pick(st.saved['@pipeline/jobs']),
      apply: (v) => { cfg.jobSet({ name, key, value: v, label: `${name}: ${label}` }); },
      revert: () => { cfg.jobSet({ name, key, value: clone(pick(st.saved['@pipeline/jobs'])), label: 'Revert ' + key }); },
    };
  };
}

export const JOB_ON = ['pr.opened', 'pr.merged', 'deploy.staging', 'deploy.production', 'tag'];
function JobSubject({ name }: { name: string }) {
  const { cfg, con, st, m, ro } = useParts();
  const j = m.jobs().find((x) => x.name === name);
  if (!j) return <FlowSubject />;
  const acc = useJobAccess(name);
  const savedDefault = ((st.saved['@releases/branches'] || []) as Branch[]).find((b) => b.role === 'default');
  return (
    <>
      <Head k={`pipeline.yml jobs[${name}]`} title={name}>{j.src === 'imported' ? 'Read from .github/workflows/ci.yml. Edits here are written back on save.' : 'Defined in agentflow. Save writes it to .github/workflows/ci.yml.'}</Head>
      {j.opaque ? (
        <Section>
          <Note tone="warn">Agentflow cannot read this step, so it never changes it. The job still runs as written.</Note>
          <Code block>{j.run}</Code>
          <Button size="sm" onClick={() => con.open({ dialog: 'report', arg: j.name })}><Glyph name="up2" size={14} />Report it so agentflow can learn it</Button>
        </Section>
      ) : null}
      <Section title="Job">
        <ConfigField f={{ p: `@pipeline/jobs#${name}.stage`, label: 'Stage', w: 'stepper', min: 0, max: 4, desc: 'Jobs in one stage run together.' }} o={acc('stage', 'Stage')} />
        <ConfigField f={{ p: `@pipeline/jobs#${name}.on`, label: 'Runs on', w: 'select', opts: ['pr.opened', 'pr.merged', 'deploy.staging', 'deploy.production', 'tag'] }} o={acc('on', 'Runs on')} />
        {!j.opaque ? <ConfigField f={{ p: `@pipeline/jobs#${name}.run`, label: 'Command', w: 'text', req: true, sug: ['make test', 'make lint', 'make build', 'go test -race ./...'] }} o={acc('run', 'Command')} /> : null}
        <ConfigField f={{ p: `@pipeline/jobs#${name}.timeout`, label: 'Time limit, minutes', w: 'stepper', min: 1, max: 120 }} o={acc('timeout', 'Time limit')} />
      </Section>
      <Section title="Check" right={<span className="mono">{j.check}</span>}>
        <ConfigField f={{ p: '@releases/branches#required.' + j.check, label: 'Required to merge', w: 'toggle', desc: `Blocks merges into ${m.requiredOn().map((b) => b.name).join(' and ')} until this job passes.`, loose: (a: boolean, c: boolean) => a && !c }}
          o={{ path: `branches[${m.defaultBranch().name}].rules.required_checks`, file: '.agentflow/releases.yml', isSet: () => true, get: () => m.isRequired(j),
            saved: () => ((savedDefault?.rules || {}).required_checks || []).includes(j.check), apply: (v) => { cfg.setRequired({ job: name, on: !!v }); }, revert: () => { cfg.setRequired({ job: name, on: !m.isRequired(j) }); } }} />
      </Section>
      {!ro ? <Section><Button size="sm" onClick={() => { if (cfg.removeJob({ name }).ok) con.select({}); }}><Glyph name="trash" size={14} />Remove job</Button></Section> : null}
    </>
  );
}

/** The inspector: one panel, five subjects (flow, step, provider, branch, job), all built from ConfigField. */
export function Inspector() {
  const { cs, m } = useParts();
  const s = cs.sel;
  const step = s && s.kind === 'step' ? stepOf(s.id) : undefined;
  const role = s && s.kind === 'role' ? m.roles.find((r) => r.id === s.id) : undefined;
  const key = s ? s.kind + ':' + s.id : 'flow';
  return (
    <div className="insp" key={key}>
      {step ? <StepSubject s={step} /> : role ? <RoleSubject r={role} /> : s && s.kind === 'branch' ? <BranchSubject name={s.id} /> : s && s.kind === 'job' ? <JobSubject name={s.id} /> : <FlowSubject />}
    </div>
  );
}

