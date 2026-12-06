/** Types of the configuration model: fields, providers, steps, branches, jobs and the draft. */
export interface Schema { type?: string; nullable?: boolean; enum?: unknown[]; default?: unknown; suggestions?: string[]; properties?: Record<string, Schema>; additional_properties?: Schema | boolean; items?: Schema; required?: boolean; constraint?: Constraint }
/** A rule of the repository's configuration policy on one value. The daemon enforces it; the editor shows it. */
export interface Constraint { lock?: boolean | 'append'; allow?: unknown[]; pattern?: string }

/** Look up a diagram path in the schema supplied for its actual source file. */
export function schemaAt(schemas: Record<string, Schema>, path: string): Schema | undefined {
  let file = '.agentflow/config.yml', relative = path;
  if (path.startsWith('@releases/')) { file = '.agentflow/releases.yml'; relative = path.slice(10); }
  else if (path.startsWith('@flow-map/')) { file = 'flow-map.yml'; relative = path.slice(10); }
  else if (path.startsWith('@')) return undefined;
  let schema: Schema | undefined = schemas[file];
  for (const key of relative.split('/')) {
    if (!schema) return undefined;
    schema = schema.properties?.[key] || (typeof schema.additional_properties === 'object' ? schema.additional_properties : undefined);
  }
  return schema;
}

export type Level = 'suggest' | 'confirm' | 'auto';
export type Widget = 'text' | 'chips' | 'toggle' | 'stepper' | 'select' | 'cred' | 'branch' | 'strategy' | 'json';
export type SelKind = 'step' | 'role' | 'branch' | 'job' | 'file';

/** What the inspector shows: a step, a provider role, a branch, a CI job or a file. */
export interface Sel {
  kind: SelKind;
  id: string;
}

export interface FieldDef {
  /** Path of the value in the draft. Files other than config.yml use a prefix such as `@releases/`. */
  p: string;
  label: string;
  w: Widget;
  desc?: string;
  def?: unknown;
  sug?: string[];
  opts?: string[];
  ph?: string;
  min?: number;
  max?: number;
  /** Advanced: hidden until it has a value or the person adds it. */
  adv?: boolean;
  req?: boolean;
  pat?: string;
  patMsg?: string;
  /** True when going from a to b loosens policy. Save asks for an explicit acknowledgement. */
  loose?: (a: any, b: any) => boolean;
  /** Id of the plugin that added the field. */
  plug?: string;
  own?: Sel;
  ownName?: string;
}

export interface ProviderDef {
  name: string;
  /** Short name for narrow places. */
  sn?: string;
  f: FieldDef[];
  plug?: string;
  /** The draft names a provider that no running part or plugin defines. */
  missing?: boolean;
}

export interface RoleDef {
  id: string;
  name: string;
  desc: string;
  def: string;
  steps: string[];
  prov: Record<string, ProviderDef>;
}

export interface StepDef {
  id: string;
  /** The event or hook this step stands for. */
  ev: string;
  /** True when `ev` is a real event that can move a task. */
  real?: boolean;
  name: string;
  /** The gated action behind the step, for autonomy. */
  act: string | null;
  verbs?: boolean;
  drag?: boolean;
  desc: string;
  f: FieldDef[];
}

export interface Rules {
  required_checks?: string[];
  approvals?: number;
  merge_method?: string;
  agent_merge?: string;
  commit_types?: string[];
  [k: string]: unknown;
}

export interface Branch {
  name: string;
  role: string;
  pre: string;
  from: string | null;
  target: string | null;
  rules: Rules;
}

export interface Job {
  name: string;
  stage: number;
  on: string;
  run: string;
  timeout: number;
  check: string;
  src: string;
  opaque?: boolean;
  why?: string;
  [k: string]: unknown;
}

export interface RuleDef {
  k: string;
  label: string;
  w: Widget;
  desc: string;
  gh?: string;
  min?: number;
  max?: number;
  def?: unknown;
  opts?: string[];
  sug?: string[];
  loose?: (a: any, b: any) => boolean;
}

export interface StrategyDef {
  name: string;
  desc: string;
  base: string | null;
  lanes: Array<[name: string, role: string, pre: string, protect: 0 | 1]> | null;
}

export interface FileDef {
  id: string;
  path: string;
  pre: string;
  desc: string;
  dest: 'pr' | 'local';
  example?: boolean;
}

export interface Conflict {
  id: string;
  job: string;
  key: string;
  title: string;
  ours: string | number;
  theirs: string | number;
  merged: string | number;
  unit: string;
  why: string;
  pick: 'ours' | 'theirs' | 'merged';
}

export type Values = Record<string, any>;

export interface Snap {
  v: string;
  c: string[];
  label: string;
  key?: string | null;
  t?: number;
}

export interface SwitchNote {
  from: string;
  to: string;
  kept: string[];
  removed: string[];
}

export interface HistoryRow {
  id: string;
  when: string;
  who: string;
  sum: string;
  pr: string;
  /** Values that differed in that version, to restore it into the draft. */
  patch?: Values;
  strategy?: string;
  vals?: Values;
}

export interface DryResult {
  level: 'static' | 'local' | 'branch';
  /** Job name to its result line, or `run` while it is running. */
  jobs: Record<string, { state: 'run' | 'ok' | 'skip' | 'warn'; text: string }>;
  done: boolean;
}

/** Extra providers, fields and pipeline readers that plugins plugged into the config part's seams. */
export interface Extensions {
  providers: Array<{ role: string; id: string; def: ProviderDef; plug: string }>;
  fields: Array<{ role: string; provider: string; field: FieldDef; plug: string }>;
  recognizers: Array<{ name: string; plug: string }>;
}

export interface DraftState {
  V: Values;
  saved: Values;
  /** Effective daemon values used for defaults when the real file omits a field. */
  effective?: Values;
  real?: boolean;
  schemas?: Record<string, Schema>;
  undo: Snap[];
  redo: Snap[];
  /** Ids of CI settings that changed both on GitHub and here. */
  conflicts: string[];
  notes: Record<string, SwitchNote>;
  /** Advanced properties the person chose to show. */
  added: Record<string, true>;
  saves: number;
  history: HistoryRow[];
  reported: Record<string, true>;
  dry: DryResult | null;
  dryLevel: 'static' | 'local' | 'branch';
  ext: Extensions;
}

export type RevertSpec =
  | { kind: 'value'; p: string; value: unknown }
  | { kind: 'remove'; p: string; name: string }
  | { kind: 'restore'; p: string; name: string; item: unknown }
  | { kind: 'sub'; p: string; name: string; key: string; value: unknown };

export interface Change {
  p: string;
  file: FileDef;
  label: string;
  from: unknown;
  to: unknown;
  loose: boolean;
  sel?: Sel;
  revert: RevertSpec;
}

/** A fix is a command, so it runs through the bus like every other change. */
export interface Fix {
  label: string;
  command: string;
  input?: unknown;
}

export interface Diag {
  lvl: 'bad' | 'warn' | 'info';
  msg: string;
  sel?: Sel;
  p?: string;
  view?: string;
  fix?: Fix;
}

export interface Outcome {
  ok: boolean;
  reason?: string;
}
