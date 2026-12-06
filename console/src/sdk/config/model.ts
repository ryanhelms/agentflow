/**
 * The read side of the configuration: pure functions over one draft state. Nothing here changes
 * anything. Every change goes through a command of the config part (see `part.ts`), so the model
 * can be rebuilt from the state at any time and cached per state object.
 */
import { CONFLICTS, EXAMPLE_FIELDS, FILES, LEVELS, PERSONAL_FIELDS, POLICY_FIELDS, REMOTE_ACTS, ROLES, RULES, STEPS, STRATS, TRANS } from './data';
import type { Branch, Change, Diag, DraftState, Extensions, FieldDef, FileDef, Job, Level, ProviderDef, RoleDef, Sel, StepDef, Values } from './types';
import { schemaAt, type Schema } from './types';

export const eq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
export const clone = <T,>(o: T): T => (o === undefined ? o : JSON.parse(JSON.stringify(o)));
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export const pls = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

export function fileOf(p: string): FileDef {
  for (const f of FILES) if (f.pre && p.startsWith(f.pre)) return f;
  return FILES[0];
}

/** The path as it reads in the file: `commit.subject_max`. */
export function dot(p: string): string {
  return p.slice(fileOf(p).pre.length).replace(/\//g, '.');
}

export function fmt(v: unknown): string {
  if (v === undefined || v === null || v === '') return 'unset';
  if (v === true) return 'on';
  if (v === false) return 'off';
  if (Array.isArray(v)) return v.length ? (typeof v[0] === 'object' ? v.length + ' items' : v.join(', ')) : 'none';
  if (typeof v === 'object') { const n = Object.keys(v).length; return n === 1 ? '1 key' : n + ' keys'; }
  return String(v);
}

export const laneName = (b: Branch): string => (b.role === 'work' ? 'task branches' : b.name);
export const actScope = (a: string): 'remote' | 'local' => (REMOTE_ACTS.includes(a) ? 'remote' : 'local');
export const stepOf = (id: string): StepDef | undefined => STEPS.find((s) => s.id === id);

export const fileFlag = (p: string): string => {
  const f = fileOf(p);
  return f.id === 'config' ? '' : f.id === 'personal' ? ' --personal' : ' --file ' + f.path;
};

/** Quote a value for a shell line. */
export const shq = (v: unknown): string => {
  const s = Array.isArray(v) ? v.join(',') : String(v);
  return /^[\w./#:=,@~*-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`;
};

export function fieldErr(f: Pick<FieldDef, 'req' | 'pat' | 'patMsg'>, v: unknown): string {
  const empty = v === undefined || v === '' || (Array.isArray(v) && !v.length);
  if (f.req && empty) return 'Required.';
  if (f.pat && !empty && !new RegExp(f.pat).test(String(v))) return f.patMsg || 'Not a valid value.';
  return '';
}

export function levelWord(l: Level): string {
  return l === 'auto' ? 'acts without asking' : l === 'confirm' ? 'asks before it acts' : 'only suggests the command';
}

/** Flatten one level, so `rules.approvals` reads as a key. `name` identifies the item and is left out. */
export function flat(o: Record<string, any>): Record<string, any> {
  const r: Record<string, any> = {};
  for (const k in o) {
    if (k === 'name') continue;
    if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) { for (const j in o[k]) r[k + '.' + j] = o[k][j]; } else r[k] = o[k];
  }
  return r;
}

export function setDeep(o: Record<string, any>, k: string, v: unknown): void {
  const i = k.indexOf('.');
  if (i < 0) { if (v === undefined) delete o[k]; else o[k] = v; return; }
  const a = k.slice(0, i), b = k.slice(i + 1);
  o[a] = o[a] || {};
  if (v === undefined) delete o[a][b]; else o[a][b] = v;
}

export interface Model {
  real: boolean;
  V: Values;
  saved: Values;
  roles: RoleDef[];
  recognizers: string[];
  roleOf(id: string): RoleDef;
  prov(role: string): string;
  provDef(role: string): ProviderDef;
  roleFields(role: string): FieldDef[];
  allFields(): FieldDef[];
  fieldDef(p: string): FieldDef | undefined;
  get(p: string): any;
  branches(): Branch[];
  jobs(): Job[];
  defaultBranch(): Branch;
  baseBranch(): Branch;
  requiredOn(): Branch[];
  isRequired(j: Job): boolean;
  transKind(): string | null;
  transPath(ev: string): string | null;
  transGet(ev: string): string | null;
  ceiling(act: string): Level;
  personalLevel(act: string): Level;
  effective(act: string): Level;
  diffVals(a: Values, b: Values): Change[];
  changes(): Change[];
  diags(): Diag[];
  shownFields(fs: FieldDef[], added: Record<string, true>): FieldDef[];
}

function rolesWith(ext: Extensions): RoleDef[] {
  return ROLES.map((r) => {
    const prov: Record<string, ProviderDef> = {};
    for (const [id, d] of Object.entries(r.prov)) {
      if (id === 'none') continue;
      const extra = ext.fields.filter((f) => f.role === r.id && f.provider === id).map((f) => ({ ...f.field, plug: f.plug }));
      prov[id] = extra.length ? { ...d, f: [...d.f, ...extra] } : d;
    }
    for (const p of ext.providers) if (p.role === r.id) prov[p.id] = { ...p.def, plug: p.plug };
    if (r.prov.none) prov.none = r.prov.none;
    return { ...r, prov };
  });
}

export function makeModel(V: Values, saved: Values, ext: Extensions, conflicts: string[], defaults: Values = {}, real = false, schemas: Record<string, Schema> = {}): Model {
  const actual = (f: FieldDef): FieldDef | undefined => {
    if (!real) return f;
    const schema = schemaAt(schemas, f.p);
    if (!schema) return undefined;
    const choices = schema.enum?.filter((item): item is string => typeof item === 'string');
    return { ...f, req: schema.required, def: schema.default, sug: schema.suggestions, opts: choices?.length ? choices : f.w === 'select' ? undefined : f.opts,
      w: f.w === 'select' && !choices?.length ? 'text' : f.w };
  };
  const roles = rolesWith(ext).map((role) => {
    if (!real) return role;
    const key = role.id + '/provider', selected = V[key] || defaults[key], providerSchema = schemaAt(schemas, key);
    const choices = [...new Set([...(providerSchema?.enum?.filter((item): item is string => typeof item === 'string') || []), ...(typeof selected === 'string' && selected ? [selected] : [])])];
    const prov = Object.fromEntries(choices.map((id) => [id, role.prov[id] || { name: id, f: [] }]));
    return { ...role, def: typeof providerSchema?.default === 'string' ? providerSchema.default : 'unavailable', prov };
  });
  const roleOf = (id: string) => roles.find((r) => r.id === id) as RoleDef;
  const prov = (role: string): string => { const k = role + '/provider'; return k in V ? V[k] : k in defaults ? defaults[k] : real ? 'unavailable' : roleOf(role).def; };
  const provDef = (role: string): ProviderDef => roleOf(role).prov[prov(role)] || { name: prov(role), f: [], missing: true };
  const roleFields = (role: string): FieldDef[] => {
    const r = roleOf(role);
    return provDef(role).f.map((f) => actual({ ...f, p: role + '/settings/' + f.p, own: { kind: 'role', id: role } as Sel, ownName: r.name })).filter((f): f is FieldDef => !!f);
  };
  let fields: FieldDef[] | null = null;
  const allFields = (): FieldDef[] => {
    if (fields) return fields;
    const out: FieldDef[] = [];
    STEPS.forEach((s) => s.f.forEach((f) => { const field = actual({ ...f, own: { kind: 'step', id: s.id }, ownName: s.name }); if (field) out.push(field); }));
    roles.forEach((r) => roleFields(r.id).forEach((f) => out.push(f)));
    POLICY_FIELDS.forEach((f) => { const field = actual({ ...f, own: { kind: 'file', id: 'config' }, ownName: 'Policy' }); if (field) out.push(field); });
    if (!real) { PERSONAL_FIELDS.forEach((f) => out.push({ ...f, own: { kind: 'file', id: 'personal' }, ownName: 'Personal' })); for (const [k, list] of Object.entries(EXAMPLE_FIELDS)) list.forEach((f) => out.push({ ...f, own: { kind: 'file', id: k }, ownName: 'Example' })); }
    return (fields = out);
  };
  const fieldDef = (p: string) => allFields().find((f) => f.p === p);
  const get = (p: string): any => {
    if (p in V) return V[p];
    if (p in defaults) return defaults[p];
    if (real) return undefined;
    if (p.endsWith('/provider')) { const r = roles.find((x) => x.id === p.slice(0, -9)); if (r) return r.def; }
    const f = fieldDef(p);
    return f ? f.def : undefined;
  };
  const branches = (): Branch[] => V['@releases/branches'] || [];
  const jobs = (): Job[] => V['@pipeline/jobs'] || [];
  const defaultBranch = (): Branch => branches().find((b) => b.role === 'default') || { name: '(not configured)', role: 'other', pre: '', from: null, target: null, rules: {} };
  const baseBranch = (): Branch => {
    const n = get('worktree/base'), b = branches().find((x) => x.name === n);
    return b && (b.role === 'default' || b.role === 'integration') ? b : defaultBranch();
  };
  const requiredOn = (): Branch[] => [...new Set([defaultBranch(), baseBranch()])];
  const isRequired = (j: Job): boolean => ((defaultBranch().rules || {}).required_checks || []).includes(j.check);

  /* task transitions depend on the task provider */
  const transKind = (): string | null => { const p = prov('task_management'); return p === 'none' ? null : TRANS[p] ? p : 'simple'; };
  const transPath = (ev: string): string | null => { const k = transKind(); if (!k) return null; return TRANS[k]?.map ? '@flow-map/defaults/' + (real && ev.startsWith('#') ? 'verbs/' + ev.slice(1) : ev) : 'task_management/settings/transitions/' + ev; };
  const transGet = (ev: string): string | null => { const k = transKind(); if (!k) return null; const p = transPath(ev) as string; return p in V ? V[p] : real ? null : TRANS[k]?.def[ev] || 'none'; };

  /* autonomy: the effective level is the lower of the person's level and the repository ceiling */
  const ceiling = (a: string): Level => { const k = 'policy/max_autonomy/actions/' + a; return k in V ? V[k] : get('policy/max_autonomy/' + actScope(a)); };
  const personalLevel = (a: string): Level => get('@personal/autonomy/' + actScope(a));
  const effective = (a: string): Level => LEVELS[Math.min(LEVELS.indexOf(ceiling(a)), LEVELS.indexOf(personalLevel(a)))] as Level;

  /* change list */
  const looseSub = (root: string, k: string, a: any, b: any): boolean => {
    if (root !== 'branches') return false;
    const r = RULES.find((x) => 'rules.' + x.k === k);
    if (!r) return false;
    if (r.k === 'required_checks') return (a || []).some((x: string) => !(b || []).includes(x));
    const z = r.k === 'approvals' ? 0 : r.def;
    return r.loose ? !!r.loose(a === undefined ? z : a, b === undefined ? z : b) : false;
  };
  const looseExtra = (p: string, a: any, b: any): boolean => {
    if (p === 'secops/provider') return b === 'none' && a !== 'none';
    if (p === 'secops/settings/min_severity') { const o = ['low', 'medium', 'high', 'critical']; return o.indexOf(b === undefined ? 'high' : b) > o.indexOf(a === undefined ? 'high' : a); }
    if (p.startsWith('policy/max_autonomy/actions/')) { const inh = get('policy/max_autonomy/' + actScope(p.split('/').pop() as string)); return LEVELS.indexOf(b === undefined ? inh : b) > LEVELS.indexOf(a === undefined ? inh : a); }
    return false;
  };
  const subChanges = (p: string, a: any[], b: any[], out: Change[]) => {
    const file = fileOf(p), root = p === '@releases/branches' ? 'branches' : 'jobs';
    const kind = root === 'jobs' ? 'job' : 'branch';
    const A: Record<string, any> = Object.fromEntries(a.map((x) => [x.name, x])), B: Record<string, any> = Object.fromEntries(b.map((x) => [x.name, x]));
    for (const n in B) if (!A[n]) out.push({ p, file, label: `${root}[${n}]`, from: undefined, to: 'added', loose: false, sel: { kind, id: n }, revert: { kind: 'remove', p, name: n } });
    for (const n in A) {
      if (!B[n]) { out.push({ p, file, label: `${root}[${n}]`, from: 'present', to: undefined, loose: false, revert: { kind: 'restore', p, name: n, item: clone(A[n]) } }); continue; }
      const fa = flat(A[n]), fb = flat(B[n]);
      for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
        if (!eq(fa[k], fb[k])) out.push({ p, file, label: `${root}[${n}].${k}`, from: fa[k], to: fb[k], loose: looseSub(root, k, fa[k], fb[k]), sel: { kind, id: n }, revert: { kind: 'sub', p, name: n, key: k, value: clone(fa[k]) } });
      }
    }
  };
  const ownerOf = (p: string): Sel | undefined => {
    const m = p.match(/(?:transitions|defaults)\/(.+)$/);
    if (m) { const st = STEPS.find((x) => x.ev === m[1]); return { kind: 'step', id: st ? st.id : 'commit' }; }
    if (p.startsWith('policy/max_autonomy/actions/')) { const st = STEPS.find((x) => x.act === p.split('/').pop()); return st && { kind: 'step', id: st.id }; }
    if (p.endsWith('/provider')) return { kind: 'role', id: p.slice(0, -9) };
    const pre = p.split('/settings/')[0], r = roles.find((x) => x.id === pre);
    return r ? { kind: 'role', id: r.id } : undefined;
  };
  const diffVals = (A: Values, B: Values): Change[] => {
    const out: Change[] = [];
    for (const p of new Set([...Object.keys(A), ...Object.keys(B)])) {
      const a = A[p], b = B[p];
      if (eq(a, b)) continue;
      if (p === '@releases/branches' || p === '@pipeline/jobs') { subChanges(p, a || [], b || [], out); continue; }
      const fd = fieldDef(p);
      out.push({ p, file: fileOf(p), label: dot(p), from: a, to: b, sel: fd ? fd.own : ownerOf(p),
        loose: !!(fd && fd.loose && fd.loose(a === undefined ? fd.def : a, b === undefined ? fd.def : b)) || looseExtra(p, a, b),
        revert: { kind: 'value', p, value: clone(a) } });
    }
    return out;
  };
  let changeList: Change[] | null = null;
  const changes = () => changeList || (changeList = diffVals(saved, V));

  /* validation: what save would refuse, and what it would warn about */
  let diagList: Diag[] | null = null;
  const diags = (): Diag[] => {
    if (diagList) return diagList;
    const d: Diag[] = [];
    const add = (lvl: Diag['lvl'], msg: string, o: Partial<Diag> = {}) => d.push({ lvl, msg, ...o });
    roles.forEach((r) => {
      const pd = provDef(r.id);
      if (pd.missing) add('bad', `${r.name}: provider ${prov(r.id)} comes from a plugin that is off.`, { sel: { kind: 'role', id: r.id }, fix: { label: `Turn ${r.name} off`, command: 'config.switchProvider', input: { role: r.id, to: 'none' } } });
      roleFields(r.id).forEach((f) => { const e = fieldErr(f, get(f.p)); if (e) add('bad', `${r.name}: ${f.label}. ${e}`, { sel: { kind: 'role', id: r.id }, p: f.p }); });
    });
    STEPS.forEach((s) => s.f.forEach((f) => { const e = fieldErr(f, get(f.p)); if (e) add('bad', `${s.name}: ${f.label}. ${e}`, { sel: { kind: 'step', id: s.id }, p: f.p }); }));
    const br = branches(), base = get('worktree/base'), bb = br.find((b) => b.name === base), def = defaultBranch();
    if (!bb || !(bb.role === 'default' || bb.role === 'integration')) {
      add('bad', `Integration branch ${base || '(empty)'} is not a default or integration branch.`, { sel: { kind: 'step', id: 'start' }, p: 'worktree/base', fix: { label: 'Use ' + def.name, command: 'config.setBase', input: { name: def.name } } });
    } else {
      const st = STRATS[get('@releases/strategy')];
      if (st && st.base && st.base !== base) add('info', `${st.name} normally merges work into ${st.base}. This flow merges into ${base}.`, { sel: { kind: 'step', id: 'merge' } });
    }
    if (get('commit/require_key') && prov('task_management') === 'none') add('bad', 'Commits need a task key, but Tasks is off.', { sel: { kind: 'step', id: 'commit' }, p: 'commit/require_key', fix: { label: 'Stop requiring a key', command: 'config.set', input: { path: 'commit/require_key', value: false } } });
    if (prov('notifications') === 'slack' && !get('notifications/settings/destination')) add('warn', 'Notifications: no Slack channel is set. Nothing will be posted.', { sel: { kind: 'role', id: 'notifications' }, p: 'notifications/settings/destination' });
    const have = new Set(jobs().map((j) => j.check));
    br.forEach((b) => ((b.rules || {}).required_checks || []).forEach((c) => {
      if (!have.has(c)) add('warn', `${b.name} requires the check "${c}", but no job reports it. Merges would wait forever.`, { sel: { kind: 'branch', id: b.name },
        fix: { label: 'Remove the check', command: 'config.branchSet', input: { name: b.name, key: 'rules.required_checks', value: (b.rules.required_checks || []).filter((y) => y !== c), label: 'Remove check ' + c } } });
    }));
    const prot: string[] = get('policy/protected_branches') || [];
    if (def && !prot.includes(def.name)) add('warn', `${def.name} is the default branch but is not protected.`, { sel: { kind: 'branch', id: def.name }, fix: { label: 'Protect it', command: 'config.set', input: { path: 'policy/protected_branches', value: [...prot, def.name] } } });
    jobs().filter((j) => j.opaque).forEach((j) => add('info', `Pipeline: job ${j.name} has a step agentflow cannot read. It is kept as written.`, { sel: { kind: 'job', id: j.name }, view: 'pipeline' }));
    if (conflicts.length) add('warn', `${conflicts.length} CI settings changed both on GitHub and here.`, { fix: { label: 'Resolve', command: 'console.openDialog', input: { id: 'conflicts' } } });
    return (diagList = d);
  };

  const shownFields = (fs: FieldDef[], added: Record<string, true>) => fs.map(actual).filter((f): f is FieldDef => !!f && (!f.adv || f.p in V || !!added[f.p]));

  return {
    real, V, saved, roles, recognizers: ['GitHub Actions', ...ext.recognizers.map((r) => r.name)],
    roleOf, prov, provDef, roleFields, allFields, fieldDef, get, branches, jobs, defaultBranch, baseBranch, requiredOn, isRequired,
    transKind, transPath, transGet, ceiling, personalLevel, effective, diffVals, changes, diags, shownFields,
  };
}

const cache = new WeakMap<DraftState, Model>();

/** The model of one draft state. States are never changed in place, so the model is cached per state. */
export function modelOf(s: DraftState): Model {
  let m = cache.get(s);
  if (!m) { m = makeModel(s.V, s.saved, s.ext, s.conflicts, s.effective, s.real, s.schemas); cache.set(s, m); }
  return m;
}

export const conflictsOf = (ids: string[]) => CONFLICTS.filter((c) => ids.includes(c.id));
