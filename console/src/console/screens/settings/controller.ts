/**
 * The Settings screen's controller (docs/design/ui/settings.md): the draft of edits, its
 * storage, the live checks and the save. It holds no page element. Components read it through
 * `useSettings` and call its methods; every change bumps `version`, which redraws them.
 *
 * Patterns: the draft is a list of Command objects (`DraftEdit`) the daemon applies together;
 * `phase` is a State with fixed moves (idle, asking, confirm, saving); the checks are
 * Request-Reply with a sequence number, so a late answer is dropped.
 */
import {
  changeSet, fieldKey, list, matches, matchPath, modeOf, plural, readCatalog, readPreview, readPublication, readState, readValue, record, removal, same, showValue, tally, text,
  type Catalog, type Change, type ChangeSetBody, type ControlChange, type Diagnostic, type Field, type FieldValue, type Mode, type Preview, type Publication, type RepoChoice, type Severity,
  type SettingsState, type Switch,
} from './model';

type Json = unknown;

/** One edit of the draft: a command the daemon applies on save. `theirs` is set when the file changed under the edit. */
export interface DraftEdit {
  key: string; id: string; provider: string; op: 'set' | 'unset';
  value?: Json; expect: Json; blind?: boolean; theirs?: { json: Json };
}
/** A diagnostic of a field: the daemon's, or one the page makes for an input it cannot read. */
export interface FieldDiagnostic { readonly severity: Severity; readonly code: string; readonly message: string; readonly id?: string; readonly edit?: number }
export type Phase = 'idle' | 'asking' | 'confirm' | 'saving';
export interface Filters { query: string; modified: boolean; advanced: boolean; group: string }
export interface SwitchFacts { readonly needs: readonly { key: string; label: string }[]; readonly removed: readonly Change[]; readonly kept: readonly string[] }

/** What the controller needs from the page around it. */
export interface SettingsOptions {
  request(path: string, body?: unknown): Promise<unknown>;
  announce(message: string): void;
  storageKey: string;
  now?(): number;
  confirm?(message: string): boolean;
  /** Move keyboard focus to the page element with this ID. */
  focus(id: string): void;
  /** Open the page of a settings group. */
  go(group: string): void;
}

/** What a finished save reports until the stream reports it. */
export interface SaveResult { readonly status: string; readonly operation: string; readonly count: number; readonly removed: number; readonly publication: Publication | null; readonly error: string; readonly restart: boolean }
/** The body of an undo request. */
export interface UndoBody { skip_conflicts?: boolean; repo?: { mode: Mode } }
type SaveBody = ChangeSetBody | UndoBody;
const NO_PREVIEW: Preview = { status: 'ok', base: { personal: '', repo: '' }, changes: [], switches: [], effects: [], files: [], diagnostics: [], confirm: [], repo: null, restart: false };

const SEVERITY_ORDER: readonly Severity[] = ['error', 'warning', 'info'];
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class SettingsController {
  /** Bumped on every change; components subscribe to it. */
  version = 0;
  private readonly listeners = new Set<(deferred: boolean) => void>();
  private deferred = false;

  readonly draft = new Map<string, DraftEdit>();   // field key -> edit, in the order the edits were made
  readonly local = new Map<string, string>();      // field key -> why its control holds no value yet
  readonly ticks = new Set<string>();              // loosening edits ticked in the review
  readonly dropped = new Map<string, string>();    // picker key -> the unsaved values its last change dropped
  readonly filters: Filters = { query: '', modified: false, advanced: false, group: '' };
  repo: RepoChoice = { mode: 'draft', title: '', task: '' };
  catalog: Catalog | null = null;
  current: SettingsState | null = null;
  /** The catalog's fields plus one per value of a "*" pattern. */
  fields: Field[] = [];
  stored = true;
  preview: Preview | null = null;
  previewError = '';
  checking = false;
  sentKeys: string[] = [];
  phase: Phase = 'idle';
  catalogState: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  catalogError = '';
  /** Once the console asked for a confirmation: its token and the body it stands for. */
  pending: { readonly approval: string; readonly body: SaveBody; readonly reason: string } | null = null;
  dialogMode: '' | 'save' | 'undo' = '';
  /** Whether the review dialog should be open, and a count that rises each time it is opened. */
  reviewOpen = false;
  reviewSerial = 0;
  reviewError = '';
  undoView: Preview | null = null;
  undoBusy = false;
  undoError = '';
  lastResult: SaveResult | null = null;
  /** Rises with every update from the stream that replaced values on screen: those are highlighted. */
  liveVersion = 0;
  private opened = false;
  private catalogSeq = 0;
  private askedRevision = '';
  private justSaved = new Set<string>();
  private wanted = '';
  private readonly focusers = new Map<string, () => void>();
  private previewSeq = 0;
  private previewTimer: ReturnType<typeof setTimeout> | undefined;
  private checkSignature = '';
  private unsaid = '';
  private switchSaid = '';

  constructor(readonly options: SettingsOptions) { this.restore(); }

  subscribe = (listener: (deferred: boolean) => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  /** Tell the components that something they draw changed. Inside `quiet` they draw with React's next pass, not at once. */
  render(): void { this.version++; for (const listener of this.listeners) listener(this.deferred); }
  /** Run a change that React itself started (an effect): the components must not be drawn again from inside it. */
  quiet(run: () => void): void {
    const before = this.deferred;
    this.deferred = true;
    try { run(); } finally { this.deferred = before; }
  }
  now(): number { return this.options.now ? this.options.now() : Date.now(); }

  // ---- the draft and its storage ---------------------------------------

  persist(): void {
    try {
      const edits = [...this.draft.values()].filter((edit) => !edit.blind).map(({ key, id, provider, op, value, expect }) => ({ key, id, provider, op, value, expect }));
      if (!edits.length && this.repo.mode === 'draft' && !this.repo.title && !this.repo.task) localStorage.removeItem(this.options.storageKey);
      else localStorage.setItem(this.options.storageKey, JSON.stringify({ version: 1, edits, repo: this.repo }));
      this.stored = true;
    } catch { this.stored = false; }
  }

  private restore(): void {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(this.options.storageKey) ?? 'null');
      const saved = record(parsed);
      if (!saved || saved['version'] !== 1) return;
      for (const edit of list(saved['edits']).map(record)) {
        const id = text(edit?.['id']), op = edit?.['op'];
        if (!edit || !id || (op !== 'set' && op !== 'unset') || this.draft.size >= 200) continue;
        const provider = text(edit['provider']);
        const key = fieldKey(id, provider);
        this.draft.set(key, { key, id, provider, op, value: op === 'set' ? edit['value'] : undefined, expect: edit['expect'] === undefined ? null : edit['expect'] });
      }
      const target = record(saved['repo']) ?? {};
      this.repo = { mode: modeOf(target['mode']), title: text(target['title']).slice(0, 64), task: text(target['task']).slice(0, 200) };
    } catch { /* A damaged draft is dropped: it cannot authorize a write. */ }
  }

  // ---- what a field holds ----------------------------------------------

  /** The value the console reports for exactly this field. */
  ownValue(key: string): FieldValue | null { return this.current?.values.get(key) ?? null; }
  /** Providers share paths, and the console reports the file's value under one of them: the one at this ID, if any. */
  heldAt(key: string): FieldValue | null {
    const own = this.ownValue(key);
    if (own?.layer.set) return own;
    const prefix = key.slice(0, key.lastIndexOf('|') + 1);
    return [...(this.current?.values.values() ?? [])].find((value) => fieldKey(value.id, '') === prefix && value.layer.set) ?? null;
  }
  /** The field's value: its own, or the one a drafted switch keeps for it. */
  valueOf(key: string): FieldValue | null {
    const own = this.ownValue(key);
    if (own?.layer.set) return own;
    const id = key.slice(0, key.lastIndexOf('|'));
    const field = this.fieldOf(key);
    const held = this.preview?.switches.some((item) => item.kept.includes(id)) && this.draft.size && field && this.inUse(field) ? this.heldAt(key) : null;
    return held && field ? { ...held, provider: field.provider, effective: held.layer, active: true, cappedBy: '' } : own;
  }
  /** What the layer file holds at the field's path, or null when it does not set it. An edit is made against this, whichever provider reads it. */
  layerJSON(key: string): Json { const value = this.heldAt(key); return value && value.layer.json !== undefined ? value.layer.json : null; }
  fieldOf(key: string): Field | null { return this.fields.find((field) => field.key === key) ?? this.catalog?.byKey.get(key) ?? null; }
  labelOf(key: string): string { return this.fieldOf(key)?.meta.label || (key.split('|')[0] ?? key); }
  isPicker(field: Field | null): boolean { return field?.meta.widget === 'provider-picker'; }
  groupLabel(id: string): string { return this.catalog?.groups.find((group) => group.id === id)?.label || id; }
  nameOf(id: string, provider: string): string {
    return this.fieldOf(fieldKey(id, provider))?.meta.label || this.fieldOf(fieldKey(id))?.meta.label || this.fields.find((field) => field.id === id)?.meta.label || id;
  }
  /** The removals of the preview that matches the draft. */
  removing(): readonly Change[] { return this.draft.size && !this.checking && this.preview ? this.preview.changes.filter(removal) : []; }
  /** The console names a required setting by its path; the page, by its label. */
  private named(view: Preview | null): Preview | null {
    if (!view) return view;
    const diagnostics = view.diagnostics.map((item): Diagnostic => {
      const field = item.code === 'required' ? this.fields.find((other) => other.id === item.id && other.required) : null;
      return field ? { ...item, message: item.message.replace(item.id.slice(item.id.indexOf(':') + 1), field.meta.label) } : item;
    });
    return { ...view, diagnostics };
  }
  /** An unsaved value that no selected provider would read. */
  orphaned(key: string): boolean {
    const field = this.fieldOf(key);
    return this.draft.get(key)?.op === 'set' && !!field && !this.isPicker(field) && !this.inUse(field);
  }

  /**
   * Changing a provider selection, by any control, drops the unsaved values only the abandoned
   * provider read: a save would store them unread. A drafted removal stays. It returns what to
   * tell the reader.
   */
  private repick(picker: string, change: () => void): string {
    const read = [...new Set([...this.draft.keys(), ...this.local.keys()])].filter((key) => { const field = this.fieldOf(key); return !!field && !this.isPicker(field) && this.inUse(field); });
    change();
    const gone: string[] = [];
    for (const key of read) {
      const field = this.fieldOf(key);
      if (!field || this.inUse(field) || this.draft.get(key)?.op === 'unset') continue;
      this.draft.delete(key);
      this.local.delete(key);
      gone.push(field.meta.label);
    }
    const note = gone.length ? 'Dropped your unsaved ' + gone.join(', ') + ': no selected provider uses ' + (gone.length === 1 ? 'it.' : 'them.') : '';
    if (note) this.dropped.set(picker, note); else this.dropped.delete(picker);
    return note;
  }
  /** Say what repick dropped: with the next check, or now if none will run. */
  private tell(note: string): void {
    if (!note) return;
    if (this.draft.size) this.unsaid = note; else this.options.announce(note);
  }

  previewChange(key: string): Change | null {
    const at = this.sentKeys.indexOf(key);
    return this.preview?.changes.find((change) => at >= 0 && change.edit === at) ?? this.preview?.changes.find((change) => fieldKey(change.id, change.provider) === key) ?? null;
  }

  /** What applies when the layer holds nothing: the other layer or the default. */
  inherited(field: Field): Json {
    const edit = this.draft.get(field.key);
    const effect = edit?.op === 'unset' ? this.previewChange(field.key)?.effect : null;
    if (effect?.after.set) return effect.after.json;
    const value = this.valueOf(field.key);
    if (value && !value.layer.set && value.effective.set) return value.effective.json;
    return field.schema['default'] === null ? undefined : field.schema['default'];
  }
  inherits(field: Field): boolean { const edit = this.draft.get(field.key); return edit ? edit.op === 'unset' : !this.valueOf(field.key)?.layer.set; }
  /** The value the control shows: the draft's, else the layer's, else the inherited one. */
  shown(field: Field): Json {
    const edit = this.draft.get(field.key);
    if (edit?.op === 'set') return edit.value;
    const value = this.valueOf(field.key);
    if (!edit && value?.layer.set) return value.layer.json;
    return this.inherited(field);
  }

  pickerOf(role: string): Field | null { return this.catalog?.byKey.get(fieldKey('repo:' + role + '.provider')) ?? null; }
  /** The provider a role selects: in the draft first. */
  selected(role: string): Json { const picker = this.pickerOf(role); return picker ? this.shown(picker) : undefined; }
  /** The provider the files select, whatever the draft says. */
  saved(role: string): Json { const picker = this.pickerOf(role); return picker ? this.ownValue(picker.key)?.layer.json ?? picker.schema['default'] : undefined; }
  /** A setting applies when a selection the draft makes reads it. */
  inUse(field: Field): boolean {
    if (!field.uses.length) return true;
    if (field.uses.some((use) => this.selected(use.role) === undefined)) return this.ownValue(field.key)?.active === true;
    return field.uses.some((use) => use.providers.includes(this.selected(use.role)));
  }
  /** The switch panel lists what a drafted switch takes away, so those fields leave the page. */
  leaving(field: Field): boolean {
    if (field.provider) return field.uses.some((use) => this.selected(use.role) !== this.saved(use.role));
    return this.preview?.changes.some((change) => change.implied && !change.after.set && change.id === field.id) === true;
  }
  /** A field shows when it applies, or when it holds an edit or a value nothing reads, so a stored value is never invisible. */
  relevant(field: Field): boolean {
    if (this.inUse(field) || this.draft.has(field.key)) return true;
    return this.ownValue(field.key)?.layer.set === true && !this.leaving(field);
  }
  modified(field: Field): boolean { return this.draft.has(field.key) || this.valueOf(field.key)?.layer.set === true; }

  /** The fields to draw: every catalog field, and for a "*" pattern one field per value the state or the draft holds. */
  resolveFields(): void {
    if (!this.catalog) { this.fields = []; return; }
    const out: Field[] = [];
    const patterns: Field[] = [];
    for (const field of this.catalog.fields) (field.pattern ? patterns : out).push(field);
    const concrete = new Map<string, { id: string; provider: string }>();
    for (const value of this.current?.values.values() ?? []) concrete.set(fieldKey(value.id, value.provider), value);
    for (const edit of this.draft.values()) if (!concrete.has(edit.key)) concrete.set(edit.key, edit);
    for (const [key, item] of concrete) {
      if (this.catalog.byKey.has(key)) continue;
      for (const pattern of patterns) {
        if (pattern.layer + ':' !== item.id.slice(0, pattern.layer.length + 1) || pattern.provider !== item.provider) continue;
        const keys = matchPath(pattern.path, item.id.slice(pattern.layer.length + 1));
        if (!keys) continue;
        out.push({ ...pattern, key, id: item.id, path: item.id.slice(pattern.layer.length + 1), pattern: false, instance: keys.join(' / '), meta: { ...pattern.meta, label: pattern.meta.label + ': ' + keys.join(' / ') } });
        break;
      }
    }
    this.fields = out.sort((a, b) => a.meta.order - b.meta.order || a.meta.label.localeCompare(b.meta.label));
  }

  /** A control reported an edit. */
  edit(field: Field, next: ControlChange): void {
    const key = field.key;
    if ('incomplete' in next) {
      this.local.set(key, next.incomplete);
      this.render();
      return;
    }
    this.local.delete(key);
    const before = this.draft.get(key);
    const first = !this.draft.size;
    const blind = field.meta.sensitive;
    const expect = before ? before.expect : this.layerJSON(key);
    const apply = () => {
      if ('inherit' in next) {
        if (expect === null && !blind) this.draft.delete(key);
        else this.draft.set(key, { key, id: field.id, provider: field.provider, op: 'unset', expect, blind, theirs: before?.theirs });
      } else if (!blind && expect !== null && same(next.value, expect)) this.draft.delete(key);
      else this.draft.set(key, { key, id: field.id, provider: field.provider, op: 'set', value: next.value, expect, blind, theirs: before?.theirs });
    };
    let note = '';
    if (this.isPicker(field)) note = this.repick(key, apply); else apply();
    if (first && this.draft.size) this.options.announce('1 unsaved change. Review and save is in the bar at the bottom of the page.');
    this.changed();
    this.tell(note);
  }

  /**
   * Compare each edit with the layer value it was made against. A field that changed outside
   * the page conflicts; an edit the files already hold is done.
   */
  reconcile(): string[] {
    const fresh: string[] = [];
    for (const [key, item] of this.draft) {
      const value = this.valueOf(key);
      if (item.blind || value?.tooLarge) continue;
      const theirs = this.layerJSON(key);
      if (same(theirs, item.expect)) { delete item.theirs; continue; }
      if (same(theirs, item.op === 'set' ? item.value : null)) { this.draft.delete(key); continue; }
      if (!item.theirs || !same(item.theirs.json, theirs)) fresh.push(key);
      item.theirs = { json: theirs };
    }
    return fresh;
  }
  conflicts(): DraftEdit[] { return [...this.draft.values()].filter((item) => item.theirs); }

  // ---- live checks -------------------------------------------------------

  schedulePreview(wait = 250): void {
    clearTimeout(this.previewTimer);
    this.previewSeq++;
    if (!this.draft.size || !this.current || !this.catalog) {
      this.preview = null; this.previewError = ''; this.checking = false; this.sentKeys = []; this.switchSaid = '';
      return;
    }
    this.checking = true;
    this.previewTimer = setTimeout(() => void this.runPreview(), wait);
  }

  private async runPreview(): Promise<void> {
    const seq = this.previewSeq;
    if (!this.current) return;
    const { body, keys } = changeSet([...this.draft.values()], this.current.revisions, this.repo, (item) => this.isPicker(this.fieldOf(item.key)));
    try {
      const raw = await this.options.request('api/settings/preview', body);
      if (seq !== this.previewSeq) return;
      const next = this.named(readPreview(raw));
      if (!next) throw new Error('The console returned no preview.');
      this.preview = next; this.previewError = ''; this.sentKeys = keys;
    } catch (error) {
      if (seq !== this.previewSeq) return;
      this.preview = null; this.previewError = message(error); this.sentKeys = keys;
    }
    this.checking = false;
    for (const id of [...this.ticks]) if (!this.preview?.confirm.some((item) => item.id === id)) this.ticks.delete(id);
    this.render();
    // One message: the live region keeps only the last one.
    const { errors, warnings } = this.counts();
    const signature = errors + '/' + warnings + '/' + this.previewError;
    const switched = (this.preview?.switches ?? []).map((change) => this.switchSentence(change)).join(' ');
    const said = [this.unsaid, switched !== this.switchSaid ? switched : ''].filter(Boolean);
    if (signature !== this.checkSignature || said.length) {
      said.push(this.previewError ? 'The changes could not be checked.'
        : errors || warnings ? 'Checked: ' + [errors ? plural(errors, 'error') : '', warnings ? plural(warnings, 'warning') : ''].filter(Boolean).join(', ') + '.' : 'Checked: no problems.');
    }
    this.checkSignature = signature; this.switchSaid = switched; this.unsaid = '';
    if (said.length) this.options.announce(said.join(' '));
  }

  /** What a drafted switch needs, removes and keeps. */
  switchFacts(change: Switch): SwitchFacts {
    const role = change.role;
    const touches = (id: string) => this.fields.some((field) => field.id === id && field.uses.some((use) => use.role === role));
    return {
      needs: (this.preview?.diagnostics ?? []).filter((item) => item.code === 'required' && touches(item.id)).map((item) => ({ key: this.fields.find((field) => field.id === item.id && field.required)?.key || fieldKey(item.id, change.to), label: this.nameOf(item.id, change.to) })),
      removed: (this.preview?.changes ?? []).filter((item) => removal(item) && touches(item.id)),
      kept: change.kept.map((id) => { const name = text(id); const held = this.heldAt(fieldKey(name, change.to)); return this.nameOf(name, change.to) + (held ? ': ' + showValue(held.layer) : ''); }),
    };
  }
  switchTitle(change: Switch): string { return 'Switching ' + this.groupLabel('providers.' + change.role) + ' from ' + change.from + ' to ' + change.to; }
  switchSentence(change: Switch): string {
    const { needs, removed } = this.switchFacts(change);
    return this.switchTitle(change) + '.' + (removed.length ? ' Saving removes ' + plural(removed.length, 'stored setting') + '.' : '') + (needs.length ? ' ' + change.to + ' needs ' + needs.map((item) => item.label).join(', ') + '.' : '');
  }

  /** The diagnostics of one field: its edit's, and the stream's own for the files on disk. */
  diagnosticsOf(key: string): FieldDiagnostic[] {
    const out: FieldDiagnostic[] = [];
    const input = this.local.get(key);
    if (input !== undefined) out.push({ severity: 'error', code: 'input', message: input });
    const at = this.sentKeys.indexOf(key);
    const id = key.split('|')[0] ?? '';
    const field = this.fieldOf(key);
    for (const item of this.preview?.diagnostics ?? []) {
      if (item.code === 'conflict' && this.draft.get(key)?.theirs) continue;
      // A missing required setting shows at its own field too.
      const missing = item.code === 'required' && item.id === id && !this.draft.has(key) && !!field && this.inUse(field);
      if (missing || (item.edit >= 0 && item.edit === at) || (item.edit < 0 && item.id && (item.id === id || id.startsWith(item.id + '.')) && this.draft.has(key))) out.push(item);
    }
    if (!this.draft.has(key)) for (const item of this.current?.problems ?? []) if (item.id === id) out.push(item);
    if (this.orphaned(key) && !out.some((item) => item.code === 'inactive')) out.push({ severity: 'warning', code: 'orphan', message: 'No selected provider uses this setting. Revert it, or select its provider.' });
    return out.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  }
  general(): Diagnostic[] { return (this.preview?.diagnostics ?? []).filter((item) => (item.edit < 0 && !item.id) || item.edit >= this.sentKeys.length); }

  counts(): { errors: number; warnings: number; conflicts: number } {
    let errors = this.local.size, warnings = 0;
    for (const item of this.preview?.diagnostics ?? []) {
      if (item.code === 'conflict' && item.edit >= 0 && this.draft.get(this.sentKeys[item.edit] ?? '')?.theirs) continue;
      if (item.severity === 'error') errors++;
      else if (item.severity === 'warning') warnings++;
    }
    warnings += [...this.draft.keys()].filter((key) => this.orphaned(key) && !this.preview?.diagnostics.some((item) => item.code === 'inactive' && item.id === this.draft.get(key)?.id)).length;
    return { errors, warnings, conflicts: this.conflicts().length };
  }

  /** A token stands for the changes it was given for: a different draft needs a new one. */
  private dropToken(): void {
    if (this.pending && this.dialogMode === 'save') this.reviewError = 'The changes are different now. Check them and save again.';
    if (this.dialogMode !== 'undo') { this.pending = null; if (this.phase === 'confirm') this.phase = 'idle'; }
  }

  /** Called after every change to the draft or its repository target. */
  changed({ check = true }: { check?: boolean } = {}): void {
    this.persist();
    this.dropToken();
    this.resolveFields();
    if (check) this.schedulePreview();
    this.render();
  }

  // ---- what the reader does on a row -------------------------------------

  /** Take an edit back. For a provider selection this also drops what only the abandoned provider read. */
  revert(field: Field): void {
    const forget = () => { this.draft.delete(field.key); this.local.delete(field.key); };
    let note = '';
    if (this.isPicker(field)) note = this.repick(field.key, forget); else forget();
    this.changed();
    this.tell(note);
  }
  /** Keep an edit whose field changed outside the page: it now rests on the new value. */
  keep(field: Field): void {
    const item = this.draft.get(field.key);
    if (!item?.theirs) return;
    item.expect = item.theirs.json;
    delete item.theirs;
    this.options.announce('Kept your edit of ' + this.labelOf(field.key) + '.');
    this.changed();
  }
  /** Drop an edit whose field changed outside the page. */
  take(field: Field): void {
    this.options.announce('Dropped your edit of ' + this.labelOf(field.key) + '.');
    this.revert(field);
  }
  /** A control whose input was never a value goes back to the saved one when focus leaves its row. */
  release(key: string): void {
    if (!this.local.has(key)) return;
    this.local.delete(key);
    this.render();
  }

  /** A row says how to move focus to its control. The answer takes it back. */
  attach(key: string, focus: () => void): () => void {
    this.focusers.set(key, focus);
    return () => { if (this.focusers.get(key) === focus) this.focusers.delete(key); };
  }
  /** Bring a setting into view and focus its control. */
  jump(key: string): void {
    this.filters.query = ''; this.filters.modified = false;
    this.render();
    const focus = this.focusers.get(key);
    if (focus) { focus(); return; }
    this.wanted = key;
    this.options.go(this.fieldOf(key)?.meta.group ?? '');
  }
  /** Called once the rows are drawn: focus the setting `jump` asked for, if it is there now. */
  arrived(): void {
    const focus = this.wanted ? this.focusers.get(this.wanted) : undefined;
    if (!focus) return;
    this.wanted = '';
    focus();
  }

  // ---- filters -------------------------------------------------------------

  inGroup(field: Pick<Field, 'meta'>, group: string): boolean { return !group || field.meta.group === group || field.meta.group.startsWith(group + '.'); }
  passes(field: Field, group = this.filters.group): boolean {
    if (!this.relevant(field)) return false;
    if (field.meta.advanced && !this.filters.advanced && !this.filters.query && !this.modified(field)) return false;
    if (this.filters.modified && !this.modified(field)) return false;
    return matches(field, this.filters.query) && this.inGroup(field, group);
  }
  /** Change a filter and say how many settings show. */
  filter(next: Partial<Pick<Filters, 'query' | 'modified' | 'advanced'>>): void {
    Object.assign(this.filters, next);
    this.render();
    if (!this.catalog || !this.current) return;
    const shown = this.fields.filter((field) => this.passes(field)).length, total = this.fields.filter((field) => this.relevant(field)).length;
    this.options.announce(shown === total ? plural(total, 'setting') + '.' : 'Showing ' + shown + ' of ' + plural(total, 'setting') + '.');
  }

  // ---- the review, the save and the undo -----------------------------------

  get busy(): boolean { return this.phase === 'asking' || this.phase === 'saving' || this.undoBusy; }
  /** What the review shows: the undo's summary, or the checked draft. */
  reviewed(): Preview | null { return this.dialogMode === 'undo' ? this.undoView : this.preview; }
  canConfirm(): boolean {
    const view = this.reviewed();
    if (!view || view.confirm.some((item) => !this.ticks.has(item.id))) return false;
    if (this.dialogMode === 'undo') return this.phase === 'confirm';
    return view.status === 'ok' && !this.checking && !this.local.size && !this.conflicts().length && (this.phase === 'idle' || this.phase === 'confirm');
  }
  tick(id: string, on: boolean): void {
    if (on) this.ticks.add(id); else this.ticks.delete(id);
    this.render();
  }
  /** Where the repository half goes, and under which title. */
  target(next: Partial<RepoChoice>): void {
    this.repo = { ...this.repo, ...next };
    this.reviewError = '';
    this.changed();
  }

  discard(): void {
    if (!this.draft.size || !(this.options.confirm ?? ((text_: string) => globalThis.confirm(text_)))('Discard ' + plural(this.draft.size, 'unsaved settings change') + '?')) return;
    const count = this.draft.size;
    this.draft.clear(); this.local.clear(); this.ticks.clear(); this.dropped.clear(); this.unsaid = '';
    this.repo = { mode: 'draft', title: '', task: '' };
    this.changed();
    this.options.announce('Discarded ' + plural(count, 'change') + '.');
    this.options.focus('settings-title');
  }

  private openReview(mode: 'save' | 'undo'): void {
    this.dialogMode = mode;
    this.reviewError = '';
    this.reviewOpen = true;
    this.reviewSerial++;
    this.render();
  }
  /** "Review and save" in the bar. */
  review(): void {
    if (!this.draft.size) return;
    if (this.current?.protected && this.repo.mode === 'worktree') this.repo = { ...this.repo, mode: 'draft' };
    this.schedulePreview(0);
    this.openReview('save');
  }
  closeReview(): void {
    this.reviewOpen = false;
    this.render();
  }
  /** The dialog closed, by its button, by Escape or after a save. */
  reviewClosed(): void {
    this.reviewOpen = false;
    if (this.phase === 'confirm') { this.pending = null; this.phase = 'idle'; }
    const undone = this.dialogMode === 'undo';
    if (undone) this.undoView = null;
    this.dialogMode = ''; this.reviewError = '';
    this.render();
    if (undone) this.options.focus(this.undoOffered() ? 'settings-undo' : 'settings-title');
  }

  /** The save the bar reports: this page's own result until the stream reports it. */
  shownResult(): SaveResult | null {
    const save = this.current?.lastSave ?? null;
    return this.lastResult && (!save || save.id !== this.lastResult.operation) ? this.lastResult : null;
  }
  /** Whether the bar offers Undo (or Redo) now. */
  undoOffered(): boolean {
    const save = this.current?.lastSave ?? null;
    return !!save && !this.shownResult() && save.undoable && !this.busy;
  }

  private finish(raw: Readonly<Record<string, unknown>>, undo: boolean): void {
    const publication = readPublication(raw['publication']);
    const partial = raw['status'] === 'partial';
    const done = list(raw['changes']).map(record).filter((change): change is Readonly<Record<string, unknown>> => change !== null);
    const removed = done.filter((change) => change['implied'] === true && !readValue(change['after'] ?? { set: false }).set).length;
    const count = done.length ? done.length - removed : undo ? this.current?.lastSave?.ids.length ?? 0 : this.draft.size;
    const result: SaveResult = { status: text(raw['status']), operation: text(raw['operation_id']), count, removed, publication, error: text(raw['error']), restart: raw['restart'] === true };
    this.lastResult = result;
    // What this save wrote is not an outside change, under any provider.
    this.justSaved = new Set(done.map((change) => text(change['id'])));
    if (!undo) {
      for (const item of this.draft.values()) this.justSaved.add(item.id);
      this.dropped.clear();
      // A partial save published the repository half and kept the personal one.
      for (const [key, item] of [...this.draft]) if (!partial || item.id.startsWith('repo:')) this.draft.delete(key);
      this.ticks.clear();
      // The next save starts from the default again: a draft pull request.
      this.repo = { mode: 'draft', title: '', task: '' };
    }
    this.pending = null; this.phase = 'idle'; this.undoBusy = false; this.undoError = ''; this.undoView = null; this.reviewError = '';
    this.persist();
    this.resolveFields();
    this.schedulePreview();
    this.reviewOpen = false;
    this.render();
    this.options.announce((partial ? 'Partly saved. ' + result.error : (undo ? 'Undone: ' : 'Saved ') + tally(count, removed) + '.') + (publication?.number ? ' Pull request #' + publication.number + ' is open.' : ''));
    this.options.focus(this.undoOffered() ? 'settings-undo' : 'settings-title');
  }

  /**
   * The answer of api/settings/save and api/settings/undo: a request to confirm with its token,
   * the applied result, or a preview that says why nothing was saved.
   */
  private answer(value: unknown, body: SaveBody, undo: boolean): void {
    const raw = record(value) ?? {};
    const status = text(raw['status']);
    if (status === 'needs_confirmation') {
      const approval = text(raw['approval']) || text(raw['confirm_token']);
      if (!approval) throw new Error('The console asked for a confirmation without a token.');
      // The reason is written for an agent session; the rule says it in one sentence.
      const rule = record(raw['policy']);
      const reason = rule && text(rule['action']) && text(rule['level']) ? text(rule['action']) + ' requires ' + text(rule['level']) + (text(rule['source']) ? ' under ' + text(rule['source']) : '') + '.' : text(raw['reason']);
      this.pending = { approval, body, reason };
      this.phase = 'confirm';
      if (undo) this.undoView = readPreview(raw['summary']) ?? NO_PREVIEW;
      return;
    }
    if (status === 'saved' || status === 'partial') { this.finish(raw, undo); return; }
    this.pending = null; this.phase = 'idle';
    if (status === 'ok' || status === 'invalid' || status === 'conflict' || status === 'unchanged') {
      if (undo) this.undoView = readPreview(raw);
      else { this.preview = this.named(readPreview(raw)); this.previewError = ''; }
      if (status === 'ok') this.reviewError = 'The console did not save the changes. Try again.';
      return;
    }
    // The policy does not let the console save: a suggestion, or an approval someone else owns.
    const commands = list(raw['commands']).filter((item): item is string => typeof item === 'string');
    const reason = text(raw['reason']);
    this.reviewError = status === 'suggest' ? 'Nothing was saved: your autonomy level only suggests this change.' + (reason ? ' ' + reason + '.' : '')
      : reason ? reason + '.' : 'The console did not save the changes' + (status ? ' (' + status.replaceAll('_', ' ') + ').' : '.');
    if (commands.length && status !== 'suggest') this.reviewError += ' Run: ' + commands.join('; ');
  }

  /** The review's main button: ask to save, or confirm with the token held. */
  async submit(): Promise<void> {
    if (!this.canConfirm() || !this.current) return;
    const undo = this.dialogMode === 'undo';
    const held = this.phase === 'confirm' ? this.pending : null;
    const body: SaveBody = held ? held.body : changeSet([...this.draft.values()], this.current.revisions, this.repo, (item) => this.isPicker(this.fieldOf(item.key))).body;
    const payload: Record<string, unknown> = undo ? { undo: body } : { change_set: body };
    if (held) payload['approval'] = held.approval;
    this.phase = held ? 'saving' : 'asking';
    this.reviewError = '';
    this.render();
    try {
      this.answer(await this.options.request(undo ? 'api/settings/undo' : 'api/settings/save', payload), body, undo);
    } catch (error) {
      this.pending = null; this.phase = 'idle';
      this.reviewError = message(error) + (held ? ' Check the changes and save again.' : '');
      if (!undo) this.schedulePreview(0);
    }
    this.render();
    if (this.pending) this.options.focus('settings-save');
  }

  /** Undo (or redo) the last save. `skip` leaves out the settings that changed since. */
  async undo(skip = false): Promise<void> {
    const save = this.current?.lastSave;
    if (!save || this.undoBusy) return;
    const body: UndoBody = {};
    if (skip) body.skip_conflicts = true;
    if (save.publication?.mode) body.repo = { mode: save.publication.mode };
    this.undoBusy = true; this.undoError = ''; this.undoView = null; this.pending = null; this.phase = 'idle'; this.dialogMode = 'undo'; this.ticks.clear();
    this.render();
    try {
      this.answer(await this.options.request('api/settings/undo', { undo: body }), body, true);
      this.undoBusy = false;
      if (this.dialogMode === 'undo' && (this.pending || this.undoView)) {
        const why = this.reviewError;
        this.openReview('undo');
        this.reviewError = why;
      } else if (this.reviewError) {
        // Refused without anything to review: say why next to the button.
        this.undoError = this.reviewError; this.reviewError = ''; this.dialogMode = '';
        this.options.announce('The save was not undone. ' + this.undoError);
      }
    } catch (error) {
      this.undoBusy = false; this.dialogMode = '';
      this.undoError = message(error);
      this.options.announce('The save was not undone. ' + this.undoError);
    }
    this.render();
    if (this.pending) this.options.focus('settings-save');
  }

  // ---- the catalog and the stream -------------------------------------------

  async loadCatalog(): Promise<void> {
    if (this.catalogState === 'loading') return;
    const seq = ++this.catalogSeq;
    this.catalogState = 'loading';
    this.render();
    try {
      const next = readCatalog(await this.options.request('api/settings/catalog'));
      if (seq !== this.catalogSeq) return;
      if (!next) throw new Error('The console returned no catalog.');
      this.catalog = next; this.catalogState = 'ready'; this.catalogError = '';
      this.filters.group = this.knownGroup(this.filters.group);
      this.resolveFields();
      // An edit of a field the catalog no longer has cannot be drawn or saved.
      const gone = [...this.draft.keys()].filter((key) => !this.fieldOf(key));
      for (const key of gone) this.draft.delete(key);
      if (gone.length) { this.persist(); this.options.announce(plural(gone.length, 'unsaved change was', 'unsaved changes were') + ' dropped: the setting no longer exists.'); }
      if (this.current) this.reconcile();
      this.schedulePreview(0);
    } catch (error) {
      if (seq !== this.catalogSeq) return;
      this.catalogState = 'error'; this.catalogError = message(error);
    }
    this.render();
  }
  /** The group to show for an address: the group, its parent when the catalog has only that, else every group. */
  private knownGroup(group: string): string {
    if (!this.catalog || !group || this.catalog.groups.some((item) => item.id === group)) return group;
    const parent = group.split('.')[0] ?? '';
    return group.includes('.') && this.catalog.groups.some((item) => item.id === parent) ? parent : '';
  }

  /**
   * Show the settings state of the stream. With `live`, values that differ from the ones on
   * screen are highlighted and announced. A state that cannot be read keeps the last values.
   */
  show(raw: unknown, live = false): void {
    const next = readState(raw);
    if (!next) return;
    const previous = this.current;
    this.current = next;
    if (this.lastResult && next.lastSave?.id === this.lastResult.operation) this.lastResult = null;
    if (this.opened && this.catalog && next.catalogRevision && next.catalogRevision !== this.catalog.revision && next.catalogRevision !== this.askedRevision) {
      this.askedRevision = next.catalogRevision;
      void this.loadCatalog();
    }
    const said: string[] = [];
    if (this.catalog) {
      const size = this.draft.size;
      const fresh = this.reconcile();
      this.resolveFields();
      for (const key of fresh) said.push(this.labelOf(key) + ' changed outside this page. Choose which value to keep');
      if (live && previous) {
        let others = 0;
        for (const [key, value] of next.values) {
          if (this.draft.has(key) || this.justSaved.has(value.id) || !this.fieldOf(key)) continue;
          const before = previous.values.get(key);
          if (before && same(before.layer, value.layer) && same(before.effective, value.effective)) continue;
          // A field a provider switch brought into view did not change: it is unset, or holds what the file held under another provider.
          if (!before && (!value.layer.set || [...previous.values.values()].some((old) => old.id === value.id && same(old.layer, value.layer)))) continue;
          if (said.length < 3) said.push(this.labelOf(key) + ' changed to ' + showValue(value.layer.set ? value.layer : value.effective));
          else others++;
        }
        if (others) said.push('and ' + plural(others, 'more setting') + ' changed');
      }
      if (!same(previous?.revisions, next.revisions) || this.draft.size !== size) { this.persist(); this.dropToken(); this.schedulePreview(); }
    }
    this.justSaved = new Set();
    if (live && previous) this.liveVersion++;
    this.render();
    if (live && said.length) this.options.announce(said.join('. ') + '.');
  }

  /** Open the page at a group ("" shows every group). */
  open(group = ''): void {
    this.opened = true;
    this.filters.group = this.knownGroup(group);
    if (this.catalogState === 'idle') void this.loadCatalog();
    else this.render();
  }

  /** The draft as it would be sent, for the page's own checks. */
  get edits(): DraftEdit[] { return [...this.draft.values()].map((item) => ({ ...item })); }
}
