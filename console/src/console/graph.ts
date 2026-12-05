/**
 * Turns the configuration draft into the diagram's model, and the console's own lenses.
 * Pure: the diagram knows nothing about configuration, and this file knows nothing about React.
 * GoF: Adapter (configuration model to diagram model), Strategy (one function per lens).
 */
import { STEPS, STRATS, laneName, stepOf, type Branch, type Diag, type Model } from '../sdk/config';
import type { GLane, GNode, GSocket, GraphModel, LensLine } from '../sdk/diagram';

export interface LaneOrder {
  order: Branch[];
  def: Branch;
  base: Branch;
  work: Branch;
}

const WORK: Branch = { name: 'task/*', role: 'work', pre: 'pr', from: null, target: null, rules: {} };

/** Lanes from the top: other branches, hotfixes, then the default, release and base branches, and work last. */
export function laneList(m: Model): LaneOrder {
  const br = m.branches(), def = m.defaultBranch(), base = m.baseBranch();
  const work = br.find((b) => b.role === 'work') || (m.real ? { ...WORK, name: '(worktree unavailable)' } : WORK);
  const rest = br.filter((b) => b.name !== def.name && b.name !== base.name && b.role !== 'work');
  const hot = rest.filter((b) => b.role === 'hotfix'), rel = rest.filter((b) => b.role === 'release'), oth = rest.filter((b) => b.role !== 'hotfix' && b.role !== 'release');
  return { order: base.name === def.name ? [...oth, ...hot, ...rel, def, work] : [...oth, ...hot, def, ...rel, base, work], def, base, work };
}

export type MarkKind = 'changed' | 'warn' | 'bad';

/** Corner marks: a change sets "changed", a warning or a blocking check outranks it. Notes (info) mark nothing. */
export function markMap(m: Model, diags: Diag[]): Record<string, MarkKind> {
  const mk: Record<string, MarkKind> = {};
  m.changes().forEach((c) => { if (c.sel) mk[c.sel.kind + ':' + c.sel.id] = 'changed'; });
  diags.forEach((d) => {
    if (!d.sel || d.lvl === 'info') return;
    const k = d.sel.kind + ':' + d.sel.id;
    if (mk[k] !== 'bad') mk[k] = d.lvl;
  });
  return mk;
}

export const laneNote = (b: Branch): string => (b.pre ? b.pre + ' prerelease' : b.role === 'default' || b.role === 'release' ? 'stable release' : b.role);

export function graphOf(m: Model, diags: Diag[], line: (id: string) => LensLine | null): GraphModel {
  const { order, def, base, work } = laneList(m);
  const prot = (m.get('policy/protected_branches') || []) as string[];
  const mk = markMap(m, diags);
  const lanes: GLane[] = order.map((b) => ({
    id: b.name,
    title: m.real ? b.name : laneName(b),
    note: m.real ? b.name === '(worktree unavailable)' ? 'worktree branch unavailable' : b.role === 'work' ? 'worktree branch' : b.role === 'integration' ? 'integration branch' : b.name === '(not configured)' ? 'default branch unavailable' : 'configured default branch' : laneNote(b),
    locked: prot.includes(b.name),
    dashed: b.role === 'work',
    accepts: b.role === 'default' || b.role === 'integration',
    way: b.pre ? b.pre + ' prerelease' : b.name,
    kind: b.role,
    label: 'Branch ' + (m.real ? b.name : laneName(b)),
  }));
  const nodes: GNode[] = STEPS.map((s, i) => {
    const l = line(s.id);
    return {
      id: s.id,
      title: s.name,
      over: s.ev,
      sub: l ? l.text : '',
      subTone: l ? l.tone : undefined,
      mark: mk['step:' + s.id],
      lane: i < 4 ? work.name : s.id === 'merge' ? base.name : def.name,
      movable: !!s.drag,
      moveTip: 'Drag to another branch',
      label: s.name + ' step',
    };
  });
  const sockets: GSocket[] = m.roles.map((r) => {
    const pd = m.provDef(r.id);
    return { id: r.id, title: r.name, value: pd.sn || pd.name, off: m.prov(r.id) === 'none', mark: mk['role:' + r.id], nodes: r.steps, label: r.name + ' provider' };
  });
  return { nodes, sockets, lanes, base: base.name, work: work.name, bay: 'Providers' };
}

/* ---- the console's lenses ------------------------------------------------------------------ */

export function rulesLine(m: Model, id: string): LensLine {
  const base = m.baseBranch();
  switch (id) {
    case 'start': return { text: 'from ' + base.name };
    case 'commit': {
      const types = m.get('commit/types'), maximum = m.get('commit/subject_max');
      return { text: Array.isArray(types) && typeof maximum === 'number' ? `${types.length} types, ${maximum} chars` : 'commit rules unavailable' };
    }
    case 'pr': return { text: 'into ' + base.name };
    case 'checks': {
      if (m.real) return { text: 'branch checks unavailable', tone: 'warn' };
      const n = (base.rules.required_checks || []).length;
      return n ? { text: n + ' required' } : { text: 'none required', tone: 'warn' };
    }
    case 'merge': { const policy = m.get('policy/coordinator_merge'); return { text: policy === undefined ? 'merge policy unavailable' : policy ? 'coordinator only' : 'agents may merge' }; }
    case 'release': { const strategy = m.get('@releases/strategy'); return { text: strategy ? (STRATS[strategy] || { name: String(strategy) }).name : 'strategy unavailable' }; }
    default: {
      if (m.prov('task_management') === 'unavailable') return { text: 'task provider unavailable', tone: 'warn' };
      const s = stepOf(id);
      const v = s ? m.transGet(s.ev) : null;
      return { text: v === null ? 'tasks off' : v === 'none' ? 'task unchanged' : 'task: ' + v };
    }
  }
}

export function autonomyLine(m: Model, id: string): LensLine {
  const s = stepOf(id);
  if (!s || !s.act) return { text: 'runs in CI' };
  const e = m.effective(s.act);
  if (!e) return { text: 'autonomy unavailable', tone: 'warn' };
  return { text: e === 'auto' ? 'runs alone' : e === 'confirm' ? 'asks first' : 'suggests only', tone: e === 'auto' ? 'ok' : e === 'suggest' ? 'warn' : undefined };
}

export function activityLine(a: { n: number; t: string } | undefined): LensLine {
  return a ? { text: `${a.n} today, ${a.t.slice(0, 5)}`, tone: 'ok' } : { text: 'quiet so far' };
}
