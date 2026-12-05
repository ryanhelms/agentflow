/**
 * The Settings screen's typed model (docs/design/ui/settings.md; ADR "Phase 4 Settings page").
 * Everything the daemon answers is read here, defensively, into the types below: the catalog
 * (GET api/settings/catalog), the "settings" stream state, and a preview or confirmation
 * (POST api/settings/preview, save, undo). The shapes follow internal/settings/types.go and
 * internal/config/field_meta.go. Nothing here touches the page.
 */
import type { ComponentType } from 'react';

type Json = unknown;
type Raw = Readonly<Record<string, unknown>>;

export const text = (value: unknown): string => (typeof value === 'string' ? value : '');
export const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const isRecord = (value: unknown): value is Raw => value !== null && typeof value === 'object' && !Array.isArray(value);
export const record = (value: unknown): Raw | null => (isRecord(value) ? value : null);
const present = <T>(value: T | null): value is T => value !== null;
export const plural = (count: number, one: string, many = one + 's'): string => count + ' ' + (count === 1 ? one : many);
const time = (value: unknown): number => { const at = Date.parse(text(value)); return Number.isFinite(at) ? at : 0; };
const whole = (value: unknown): number | null => (typeof value === 'number' && Number.isSafeInteger(value) ? value : null);
const finite = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export type Layer = 'personal' | 'repo';
export type Mode = 'draft' | 'worktree' | 'direct';
export type Severity = 'error' | 'warning' | 'info';
export type Source = 'default' | 'personal' | 'repo' | 'definition';
const isLayer = (value: unknown): value is Layer => value === 'personal' || value === 'repo';
const isMode = (value: unknown): value is Mode => value === 'draft' || value === 'worktree' || value === 'direct';
const isSeverity = (value: unknown): value is Severity => value === 'error' || value === 'warning' || value === 'info';
const isSource = (value: unknown): value is Source => value === 'default' || value === 'personal' || value === 'repo' || value === 'definition';
export const modeOf = (value: unknown, fallback: Mode = 'draft'): Mode => (isMode(value) ? value : fallback);

/** Compare two JSON values. Object keys are sorted, so a map that was only reordered does not count as changed. */
export function canon(value: Json): string {
  if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
  if (isRecord(value)) return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canon(value[key])).join(',') + '}';
  return JSON.stringify(value === undefined ? null : value);
}
export const same = (a: Json, b: Json): boolean => canon(a) === canon(b);

export const fieldKey = (id: string, provider = ''): string => id + '|' + provider;

/** The segments of a field path: "." separates, "\." is a dot in a key. */
export function segments(path: string): string[] {
  const out: string[] = [];
  let current = '';
  for (let at = 0; at < path.length; at++) {
    const next = path[at + 1];
    if (path[at] === '\\' && next !== undefined) { current += next; at++; }
    else if (path[at] === '.') { out.push(current); current = ''; }
    else current += path[at];
  }
  out.push(current);
  return out;
}
/** The keys a concrete path fills a pattern's "*" segments with, or null. */
export function matchPath(pattern: string, path: string): string[] | null {
  const want = segments(pattern), have = segments(path);
  if (want.length !== have.length) return null;
  const keys: string[] = [];
  for (let at = 0; at < want.length; at++) {
    const part = have[at] ?? '';
    if (want[at] === '*') keys.push(part);
    else if (want[at] !== part) return null;
  }
  return keys;
}

/** A link is shown only for an absolute https address. */
export function outbound(target: string): string {
  try {
    const url = new URL(target);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

/** A provider selection that reads a field. */
export interface FieldUse { readonly role: string; readonly providers: readonly unknown[] }
/** FieldMeta, with the catalog's other keys kept for the widgets. */
export interface FieldMeta extends Raw {
  readonly label: string; readonly description: string; readonly group: string; readonly order: number; readonly widget: string;
  readonly applies: string; readonly sensitive: boolean; readonly loosens: string; readonly advanced: boolean;
}
/** One setting of the catalog. `instance` names the value of a "*" pattern this field stands for. */
export interface Field {
  readonly key: string; readonly id: string; readonly layer: Layer; readonly path: string; readonly provider: string;
  readonly pattern: boolean; readonly instance: string;
  readonly schema: Raw; readonly columns: Raw;
  /** The provider selections that read the field; none means every one. */
  readonly uses: readonly FieldUse[];
  readonly required: boolean;
  readonly meta: FieldMeta;
}

export function readField(value: unknown): Field | null {
  const raw = record(value);
  const id = text(raw?.['id']);
  const cut = id.indexOf(':');
  const layer = id.slice(0, cut);
  if (!raw || cut < 1 || !isLayer(layer)) return null;
  const meta = record(raw['meta']) ?? {};
  const path = text(raw['path']) || id.slice(cut + 1);
  const provider = text(raw['provider']);
  return {
    key: fieldKey(id, provider), id, layer, path, provider,
    pattern: segments(path).includes('*'), instance: '',
    schema: record(raw['schema']) ?? {}, columns: record(raw['columns']) ?? {},
    uses: list(raw['used_by']).map(record).filter(present).filter((use) => text(use['role'])).map((use) => ({ role: text(use['role']), providers: list(use['providers']) })),
    required: raw['required'] === true,
    meta: {
      ...meta, label: text(meta['label']) || path, description: text(meta['description']), group: text(meta['group']) || 'other',
      order: finite(meta['order']), widget: text(meta['widget']), applies: text(meta['applies']),
      sensitive: meta['sensitive'] === true, loosens: text(meta['loosens']), advanced: meta['advanced'] === true,
    },
  };
}

export interface Group { readonly id: string; readonly label: string; readonly order: number }
/** settings.View without values: the answer of GET api/settings/catalog. */
export interface Catalog { readonly revision: string; readonly groups: readonly Group[]; readonly fields: readonly Field[]; readonly byKey: ReadonlyMap<string, Field> }

export function readCatalog(value: unknown): Catalog | null {
  const raw = record(value);
  if (!raw) return null;
  const byKey = new Map<string, Field>();
  for (const field of list(raw['fields']).map(readField)) if (field && !byKey.has(field.key)) byKey.set(field.key, field);
  const groups: Group[] = [];
  const seen = new Set<string>();
  for (const group of list(raw['groups']).map(record)) {
    const id = text(group?.['id']);
    if (!group || !id || seen.has(id)) continue;
    seen.add(id);
    groups.push({ id, label: text(group['label']) || id, order: finite(group['order']) });
  }
  groups.sort((a, b) => a.order - b.order);
  // A group the fields name but the catalog does not list still gets a section.
  for (const field of byKey.values()) {
    if (seen.has(field.meta.group)) continue;
    seen.add(field.meta.group);
    groups.push({ id: field.meta.group, label: field.meta.group, order: Infinity });
  }
  return { revision: text(raw['catalog_revision']), groups, fields: [...byKey.values()], byKey };
}

/** settings.Value. `json` is absent for a value that is not set or is hidden. */
export interface Value { readonly set: boolean; readonly json: Json; readonly redacted: boolean; readonly digest: string }
const UNSET: Value = { set: false, json: undefined, redacted: false, digest: '' };

/** settings.Value, or a bare JSON value where null means "not set" (the journal's form). */
export function readValue(raw: unknown): Value {
  const value = record(raw);
  if (value && typeof value['set'] === 'boolean') {
    const redacted = value['redacted'] === true;
    return { set: value['set'], json: value['set'] && !redacted ? value['json'] : undefined, redacted, digest: text(value['digest']) };
  }
  if (raw === null || raw === undefined) return UNSET;
  return { set: true, json: raw, redacted: false, digest: '' };
}

export interface Diagnostic { readonly severity: Severity; readonly id: string; readonly edit: number; readonly code: string; readonly message: string }
export function readDiagnostic(value: unknown): Diagnostic | null {
  const raw = record(value);
  const message = text(raw?.['message']);
  if (!raw || !message) return null;
  const severity = raw['severity'];
  return { severity: isSeverity(severity) ? severity : 'error', id: text(raw['id']), edit: whole(raw['edit']) ?? -1, code: text(raw['code']), message };
}

export interface Publication { readonly mode: Mode | ''; readonly url: string; readonly number: number; readonly branch: string; readonly state: string }
export function readPublication(value: unknown): Publication | null {
  const raw = record(value);
  if (!raw) return null;
  const mode = raw['mode'], number = whole(raw['number']);
  return { mode: isMode(mode) ? mode : '', url: outbound(text(raw['url'])), number: number !== null && number > 0 ? number : 0, branch: text(raw['branch']), state: text(raw['state']) };
}

/** One field's values in the "settings" stream state. */
export interface FieldValue {
  readonly id: string; readonly provider: string; readonly layer: Value; readonly effective: Value;
  readonly source: Source; readonly active: boolean; readonly cappedBy: string; readonly tooLarge: boolean;
}
export interface LastSave {
  readonly id: string; readonly time: number; readonly client: string; readonly ids: readonly string[];
  readonly publication: Publication | null; readonly undoOf: string; readonly undoable: boolean; readonly removed: number;
}
export interface Revisions { readonly personal: string; readonly repo: string }
/** SettingsState (internal/webui/projection_settings_state.go). */
export interface SettingsState {
  readonly revisions: Revisions; readonly catalogRevision: string; readonly values: ReadonlyMap<string, FieldValue>;
  readonly problems: readonly Diagnostic[]; readonly lastSave: LastSave | null; readonly branch: string; readonly protected: boolean;
}

export function readState(value: unknown): SettingsState | null {
  const raw = record(value);
  if (!raw) return null;
  const values = new Map<string, FieldValue>();
  for (const item of list(raw['values']).map(record)) {
    const id = text(item?.['id']);
    if (!item || !id) continue;
    const provider = text(item['provider']), source = item['source'];
    values.set(fieldKey(id, provider), {
      id, provider, layer: readValue(record(item['layer']) ?? { set: false }), effective: readValue(record(item['effective']) ?? { set: false }),
      source: isSource(source) ? source : 'default', active: item['active'] !== false,
      cappedBy: text(item['capped_by']), tooLarge: item['too_large'] === true,
    });
  }
  const save = record(raw['last_save']);
  const revisions = record(raw['revisions']) ?? {};
  const saveID = text(save?.['operation_id']);
  const removed = whole(save?.['removed']);
  return {
    revisions: { personal: text(revisions['personal']), repo: text(revisions['repo']) }, catalogRevision: text(raw['catalog_revision']), values,
    problems: list(raw['problems']).map(readDiagnostic).filter(present),
    lastSave: save && saveID ? {
      id: saveID, time: time(save['time']), client: text(save['client']), ids: list(save['ids']).filter((id): id is string => typeof id === 'string'),
      publication: readPublication(save['publication']), undoOf: text(save['undo_of']), undoable: save['undoable'] === true,
      removed: removed !== null && removed > 0 ? removed : 0,
    } : null,
    branch: text(raw['branch']), protected: raw['protected'] === true,
  };
}

/** What a change does to a setting's effective value. */
export interface Effect { readonly id: string; readonly before: Value; readonly after: Value; readonly sourceBefore: string; readonly sourceAfter: string }
export function readEffect(value: unknown): Effect | null {
  const raw = record(value);
  const id = text(raw?.['id']);
  if (!raw || !id) return null;
  return { id, before: readValue(raw['before']), after: readValue(raw['after']), sourceBefore: text(raw['source_before']), sourceAfter: text(raw['source_after']) };
}

export interface Change {
  readonly id: string; readonly provider: string; readonly edit: number; readonly before: Value; readonly after: Value;
  readonly applies: string; readonly loosens: boolean; readonly implied: boolean; readonly effect: Effect | null;
}
export interface Switch { readonly role: string; readonly from: string; readonly to: string; readonly kept: readonly unknown[] }
export interface PreviewFile { readonly layer: Layer | ''; readonly path: string; readonly diff: string }
export interface Confirm { readonly id: string; readonly reason: string; readonly message: string }
export interface RepoPlan { readonly mode: Mode; readonly title: string; readonly branch: string; readonly destination: string; readonly ci: string; readonly warning: string }
/** settings.Preview. */
export interface Preview {
  readonly status: string; readonly base: Revisions; readonly changes: readonly Change[]; readonly switches: readonly Switch[];
  readonly effects: readonly Effect[]; readonly files: readonly PreviewFile[]; readonly diagnostics: readonly Diagnostic[];
  readonly confirm: readonly Confirm[]; readonly repo: RepoPlan | null; readonly restart: boolean;
}

/** settings.Preview. The same reader takes the summary of a confirmation. */
export function readPreview(value: unknown): Preview | null {
  const raw = record(value);
  if (!raw) return null;
  const plan = record(raw['repo']);
  const base = record(raw['base']) ?? {};
  // A confirmation's summary lists a provider switch's removals apart.
  const removes = list(raw['removes']).map(record).filter(present).map((item): Raw => ({ id: item['id'], before: item['before'], implied: true }));
  return {
    status: text(raw['status']), base: { personal: text(base['personal']), repo: text(base['repo']) },
    changes: [...list(raw['changes']).map(record), ...removes].filter(present).filter((change) => text(change['id'])).map((change) => ({
      id: text(change['id']), provider: text(change['provider']), edit: whole(change['edit']) ?? -1, before: readValue(change['before']),
      after: change['after'] === undefined ? UNSET : readValue(change['after']),
      applies: text(change['applies']), loosens: change['loosens'] === true, implied: change['implied'] === true, effect: readEffect(change['effective']),
    })),
    switches: list(raw['switches']).map(record).filter(present).filter((item) => text(item['role'])).map((item) => ({ role: text(item['role']), from: text(item['from']), to: text(item['to']), kept: list(item['kept']) })),
    effects: list(raw['effects']).map(readEffect).filter(present),
    files: list(raw['files']).map(record).filter(present).map((file) => {
      const layer = file['layer'];
      return { layer: isLayer(layer) ? layer : '', path: text(file['path']), diff: layer === 'repo' ? text(file['diff']) : '' };
    }),
    diagnostics: list(raw['diagnostics']).map(readDiagnostic).filter(present),
    confirm: list(raw['confirm']).map(record).filter(present).filter((item) => text(item['id'])).map((item) => ({ id: text(item['id']), reason: text(item['reason']), message: text(item['message']) || 'This change loosens the policy.' })),
    repo: plan ? { mode: modeOf(plan['mode']), title: text(plan['title']), branch: text(plan['branch']), destination: text(plan['destination']), ci: text(plan['ci']), warning: text(plan['warning']) } : null,
    restart: raw['restart'] === true,
  };
}

export const UNITS: Readonly<Record<string, number>> = { ns: 1e-9, us: 1e-6, 'µs': 1e-6, ms: 1e-3, s: 1, m: 60, h: 3600 };
/** A Go duration in seconds, or null when the text is not one. */
export function seconds(value: unknown): number | null {
  if (typeof value !== 'string' || !value) return null;
  let total = 0, rest = value;
  const part = /^(\d+(?:\.\d+)?)(ns|us|µs|ms|s|m|h)/;
  while (rest) {
    const found = part.exec(rest);
    if (!found) return null;
    total += Number(found[1]) * (UNITS[found[2] ?? ''] ?? 0);
    rest = rest.slice(found[0].length);
  }
  return total;
}
export type DurationUnit = 's' | 'm' | 'h';
/** The largest unit that shows a duration as a whole number. */
export function split(total: number): { count: number; unit: DurationUnit } {
  if (total >= 3600 && total % 3600 === 0) return { count: total / 3600, unit: 'h' };
  if (total >= 60 && total % 60 === 0) return { count: total / 60, unit: 'm' };
  return { count: total, unit: 's' };
}
export const UNIT_NAMES: Readonly<Record<DurationUnit, readonly [one: string, many: string]>> = { s: ['second', 'seconds'], m: ['minute', 'minutes'], h: ['hour', 'hours'] };
/** A duration in words: "10 minutes". */
export function durationText(value: unknown): string {
  const total = seconds(value);
  if (total === null) return text(value);
  const { count, unit } = split(total);
  return count + ' ' + UNIT_NAMES[unit][count === 1 ? 0 : 1];
}
/** A duration as the picker writes it: "10m0s" is "10m", "1h30m0s" is "90m". */
export function durationShort(value: unknown): string {
  const total = seconds(value);
  if (total === null || !Number.isInteger(total)) return text(value);
  const { count, unit } = split(total);
  return count + unit;
}

/** The kinds of control a field can have. A plugin may register more through the `console.settings.widget` seam. */
export type WidgetKind = 'toggle' | 'stepper' | 'select' | 'text' | 'chips' | 'list' | 'kv-table' | 'readonly';
/** The widget for a schema node that has no metadata of its own: a table cell, or a field of a provider definition. */
export function derive(value: unknown): WidgetKind {
  const schema = record(value) ?? {};
  const items = record(schema['items'])?.['type'];
  if (schema['type'] === 'boolean') return 'toggle';
  if (schema['type'] === 'integer') return 'stepper';
  if (schema['type'] === 'string') return list(schema['enum']).length ? 'select' : 'text';
  if (schema['type'] === 'array' && (items === 'string' || items === 'integer')) return 'chips';
  if (schema['type'] === 'array' && items === 'object') return 'list';
  if (schema['type'] === 'object' && record(schema['additional_properties'])) return 'kv-table';
  return 'readonly';
}

/** A value in words, short enough for one line. */
export function show(value: Json): string {
  let out: string;
  if (value === undefined || value === null) out = 'not set';
  // The console formats a duration as Go does ("10m0s"); show it as the picker does ("10m").
  else if (typeof value === 'string') out = value === '' ? 'empty text' : /^(?:\d+h)?(?:\d+m)?\d+s$/.test(value) && /[hm]/.test(value) ? durationShort(value) : value;
  else if (typeof value === 'boolean') out = value ? 'on' : 'off';
  else if (Array.isArray(value)) out = !value.length ? 'empty list' : value.every((item) => typeof item !== 'object') ? value.join(', ') : plural(value.length, 'item');
  else if (isRecord(value)) {
    const keys = Object.keys(value);
    out = !keys.length ? 'no entries' : keys.map((key) => { const item = value[key]; return key + ': ' + (typeof item === 'object' && item !== null ? JSON.stringify(item) : show(item)); }).join(', ');
  } else out = String(value);
  return out.length > 160 ? out.slice(0, 157) + '…' : out;
}
export const showValue = (value: Value): string => (!value.set ? 'not set' : value.redacted ? 'hidden value' : show(value.json));
/** A stored setting a provider switch takes away. */
export const removal = (change: Pick<Change, 'implied' | 'after'>): boolean => change.implied === true && !change.after.set;
/** A save's size, with removed settings counted apart. */
export const tally = (count: number, removed: number): string => plural(count, 'setting') + (removed ? ', ' + removed + ' removed' : '');

/** Does field match the search text? Every word must be in its label, description or ID. */
export function matches(field: Pick<Field, 'meta' | 'id' | 'provider'>, query: string): boolean {
  const hay = (field.meta.label + ' ' + field.meta.description + ' ' + field.id + ' ' + field.provider).toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}

/** One edit of the draft. `blind` marks an edit of a hidden value, which carries no expectation. */
export interface Edit {
  readonly key: string; readonly id: string; readonly provider?: string; readonly op: 'set' | 'unset';
  readonly value?: Json; readonly expect?: Json; readonly blind?: boolean;
}
/** How repository changes are saved. */
export interface RepoChoice { readonly mode: Mode; readonly title: string; readonly task: string }
interface WireEdit { id: string; op: 'set' | 'unset'; value?: Json; expect?: Json }
/** settings.ChangeSet as the daemon reads it. */
export interface ChangeSetBody { edits: WireEdit[]; base: Revisions; repo?: { mode: Mode; title?: string; task_ref?: string } }

/** settings.ChangeSet from the draft's edits. A provider selection goes before every other edit, so its settings are checked under it. */
export function changeSet(edits: readonly Edit[], revisions: Partial<Revisions> | null | undefined, repo: Partial<RepoChoice> | null | undefined, isPicker: (edit: Edit) => boolean = () => false): { body: ChangeSetBody; keys: string[] } {
  const ordered = [...edits.filter((edit) => isPicker(edit)), ...edits.filter((edit) => !isPicker(edit))];
  const body: ChangeSetBody = {
    edits: ordered.map((edit) => {
      const item: WireEdit = { id: edit.id, op: edit.op };
      if (edit.op === 'set') item.value = edit.value;
      if (!edit.blind) item.expect = edit.expect === undefined ? null : edit.expect;
      return item;
    }),
    base: { personal: revisions?.personal || '', repo: revisions?.repo || '' },
  };
  if (ordered.some((edit) => edit.id.startsWith('repo:'))) {
    const mode = modeOf(repo?.mode);
    body.repo = { mode };
    if (mode !== 'worktree' && repo?.title) body.repo.title = repo.title;
    if (mode !== 'worktree' && repo?.task) body.repo.task_ref = repo.task;
  }
  return { body, keys: ordered.map((edit) => edit.key) };
}

/** Strategy by table: one entry per source, layer, apply time, save mode and severity says how it reads. */
export const SOURCE_NAMES: Readonly<Record<Source, string>> = { default: 'the default', personal: 'your personal settings', repo: 'the repository file', definition: 'the provider definition' };
export const LAYER_NAMES: Readonly<Record<Layer, string>> = { personal: 'Personal', repo: 'Repository' };
export const LAYER_FILES: Readonly<Record<Layer, string>> = { personal: 'your personal settings', repo: 'the repository file' };
export const APPLIES_TEXT: Readonly<Record<string, string>> = { live: 'Applies at once', 'next-run': 'Applies to the next command', restart: 'Applies after AI sessions restart', 'new-worktrees': 'Applies to new worktrees' };
export const MODE_TEXT: Readonly<Record<Mode, { readonly short: string; readonly tag: string; readonly save: string }>> = {
  draft: { short: 'a draft pull request', tag: 'Draft pull request', save: 'Saves as a draft pull request' },
  worktree: { short: 'this worktree', tag: 'This worktree', save: 'Saves to this worktree' },
  direct: { short: 'the default branch', tag: 'Default branch', save: 'Saves to the default branch' },
};
export const SEVERITY_NAMES: Readonly<Record<Severity, string>> = { error: 'Error', warning: 'Warning', info: 'Note' };

// ---- controls -------------------------------------------------------------

/** What a control reports on every edit: a value, "remove it from the layer", or why the input is not a value yet. */
export type ControlChange = { readonly value: Json } | { readonly inherit: true } | { readonly incomplete: string };
/** The names a control may offer. */
export type SuggestKind = 'branches' | 'files' | 'variables';
/** What a control needs of a field: a catalog field, or one cell of a table. */
export interface WidgetField { readonly schema: Raw; readonly meta: Raw; readonly columns?: Raw }

/**
 * The properties of every control of the Settings page. A control shows `value` and reports each
 * edit; it never keeps a value the page did not give it, except the reader's own unfinished input.
 */
export interface WidgetProps {
  readonly field: WidgetField;
  /** The ID a `<label for>` points at. */
  readonly id?: string;
  readonly label: string;
  /** The ID of the visible label, when there is one. */
  readonly labelledBy?: string;
  readonly value: Json;
  /** The inherited value, shown as a placeholder while the control holds none. */
  readonly ghost?: Json;
  /** The words of the "inherit" choice. Without it the control cannot inherit. */
  readonly inherit?: string;
  /** The reader's input is not a value yet: the control keeps it as typed. */
  readonly hold?: boolean;
  readonly disabled?: boolean;
  readonly describedBy?: string;
  readonly invalid?: boolean;
  readonly required?: boolean;
  suggest(kind: SuggestKind): readonly string[];
  onChange(next: ControlChange): void;
  /** Receives the element that takes focus when the page moves focus to the control. */
  readonly focusRef?: (node: HTMLElement | null) => void;
  /** Draws the control of one table cell, chosen by the cell's own schema. */
  readonly Cell: ComponentType<WidgetProps>;
}

/** The kind of control a field gets: the one its metadata names, if `known`, else the one its schema implies. */
export function kindOf(field: WidgetField, known: (kind: string) => boolean): string {
  const wanted = text(field.meta['widget']);
  return known(wanted) ? wanted : derive(field.schema);
}

// ---- the connection check ---------------------------------------------------

/** One provider check of POST api/readiness. */
export interface Requirement { readonly role: string; readonly provider: string; readonly detail: string; readonly ready: boolean; readonly verifyInClient: boolean }
export interface Readiness { readonly ready: boolean; readonly requirements: readonly Requirement[] }
export function readReadiness(value: unknown): Readiness {
  const raw = record(value) ?? {};
  return {
    ready: raw['ready'] === true,
    requirements: list(raw['requirements']).map(record).filter(present).map((item) => ({
      role: text(item['role']), provider: text(item['provider']), detail: text(item['detail']), ready: item['ready'] === true, verifyInClient: item['verify_in_client'] === true,
    })),
  };
}
