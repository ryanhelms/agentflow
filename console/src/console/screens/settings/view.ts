/**
 * What the Settings page draws, in words (docs/design/ui/settings.md). Each function reads the
 * controller and returns a plain view model; the components only draw it. Nothing here touches
 * the page.
 */
import type { DraftEdit, FieldDiagnostic, SettingsController } from './controller';
import {
  APPLIES_TEXT, fieldKey, LAYER_FILES, LAYER_NAMES, matches, MODE_TEXT, plural, readValue, removal, same, show, showValue, SOURCE_NAMES, tally,
  type Change, type Confirm, type Field, type Group, type Mode, type Publication, type Source,
} from './model';

type Json = unknown;
const isSource = (source: string): source is Source => Object.hasOwn(SOURCE_NAMES, source);
const sourceName = (source: string): string => (isSource(source) ? SOURCE_NAMES[source] : '');

// ---- one setting -------------------------------------------------------------

export interface SwitchView {
  readonly title: string;
  readonly heading: string;
  readonly needs: readonly { readonly key: string; readonly label: string }[];
  readonly removes: readonly string[];
  readonly kept: readonly string[];
}
export interface ConflictView { readonly label: string; readonly text: string; readonly keep: string; readonly take: string }
export interface RowView {
  readonly label: string; readonly description: string; readonly id: string; readonly layer: string; readonly applies: string; readonly required: boolean;
  /** What the control shows, and what it shows as a placeholder while it holds nothing. */
  readonly value: Json; readonly ghost: Json; readonly inheritLabel: string;
  readonly held: boolean; readonly disabled: boolean; readonly invalid: boolean;
  readonly source: string; readonly cap: string;
  readonly edited: string; readonly edit: boolean;
  readonly revert: { readonly hidden: boolean; readonly label: string };
  readonly inherit: { readonly hidden: boolean; readonly text: string; readonly label: string };
  readonly conflict: ConflictView | null;
  readonly checks: readonly FieldDiagnostic[];
  readonly switching: SwitchView | null;
  readonly dropped: string;
  readonly picker: boolean;
  readonly state: '' | 'conflict' | 'error' | 'edited';
}

function sourceText(c: SettingsController, field: Field): string {
  const value = c.valueOf(field.key);
  if (value?.tooLarge) return 'This value is too large to show here. Edit it on the Configuration page.';
  if (!c.inUse(field)) return value?.layer.set ? 'Set in ' + LAYER_FILES[field.layer] + ', but no selected provider uses it.' : 'No selected provider uses this setting.';
  const fallback = field.schema['default'];
  if (!value) return fallback === undefined || fallback === null ? 'Not set.' : 'Not set. The default is ' + show(fallback) + '.';
  if (value.layer.set) {
    const differs = value.effective.set && !value.layer.redacted && !same(value.effective.json, value.layer.json);
    return 'Set in ' + LAYER_FILES[field.layer] + '.' + (differs && !value.cappedBy ? ' The effective value is ' + showValue(value.effective) + ', from ' + SOURCE_NAMES[value.source] + '.' : '');
  }
  return value.effective.set ? 'Not set here. Uses ' + SOURCE_NAMES[value.source] + ': ' + showValue(value.effective) + '.' : 'Not set.';
}

/** What a drafted provider switch does, under its picker: what the new provider needs, what saving removes and what it keeps. */
function switchView(c: SettingsController, field: Field): SwitchView | null {
  const role = c.isPicker(field) ? field.path.slice(0, -'.provider'.length) : '';
  const change = role && c.draft.has(field.key) ? c.preview?.switches.find((item) => item.role === role) : undefined;
  if (!change) return null;
  const facts = c.switchFacts(change);
  return {
    title: c.switchTitle(change) + '. Nothing is saved yet.', heading: change.to + ' needs', needs: facts.needs,
    removes: facts.removed.map((item) => c.nameOf(item.id, item.provider) + ': ' + showValue(item.before)), kept: facts.kept,
  };
}

/** One setting's row. `ghosts` says that its control shows an inherited value as a placeholder, not as its own. */
export function rowView(c: SettingsController, field: Field, ghosts: boolean): RowView {
  const item = c.draft.get(field.key);
  const value = c.valueOf(field.key);
  const needed = field.required && c.inUse(field);
  const inheriting = c.inherits(field);
  const next = c.shown(field);
  const inherited = c.inherited(field);
  const checks = c.diagnosticsOf(field.key);
  const bad = checks.some((check) => check.severity === 'error');
  const change = item ? c.previewChange(field.key) : null;
  let source = sourceText(c, field);
  if (change?.effect && item) source += ' After saving, the effective value is ' + showValue(change.effect.after) + '.';
  // A stored value nothing reads has only one use for this button, and an unsaved one that is not in a file has none.
  const stale = !c.inUse(field);
  const stored = value?.layer.set === true;
  const canInherit = item ? item.op === 'set' && (!stale || stored) : stored;
  const clash = item?.theirs;
  const where = field.layer === 'personal' ? 'Saves to your personal file' : MODE_TEXT[c.repo.mode].save;
  const picker = c.isPicker(field);
  return {
    label: field.meta.label, description: field.meta.description, id: field.id,
    layer: LAYER_NAMES[field.layer] + (field.provider ? ' · ' + field.provider : ''), applies: APPLIES_TEXT[field.meta.applies] ?? '', required: needed,
    value: inheriting && ghosts ? undefined : next, ghost: inheriting && ghosts ? next : undefined,
    inheritLabel: inherited === undefined ? 'Inherit' : 'Inherit (' + show(inherited) + ')',
    held: c.local.has(field.key), disabled: c.busy || value?.tooLarge === true || !c.current, invalid: bad,
    source, cap: value?.cappedBy ? 'The repository ceiling “' + c.labelOf(fieldKey(value.cappedBy)) + '” limits this to ' + showValue(value.effective) + '.' : '',
    edited: item ? (item.op === 'unset' ? 'Edited: inherit' : 'Edited') + ' · ' + where : '', edit: !!item,
    revert: { hidden: !item && !c.local.has(field.key), label: 'Revert ' + field.meta.label + ' to the saved value' },
    inherit: {
      hidden: !canInherit || c.busy, text: stale ? 'Remove' : 'Inherit',
      label: (stale ? 'Remove ' : 'Inherit ') + field.meta.label + (stale ? ' from ' : ': remove it from ') + LAYER_FILES[field.layer],
    },
    conflict: clash && item ? {
      label: field.meta.label + ' changed outside this page',
      text: 'Changed outside this page: ' + (clash.json === null ? 'it was removed from ' + LAYER_FILES[field.layer] : 'it is now ' + show(clash.json)) + '. Your edit ' + (item.op === 'unset' ? 'removes it' : 'sets ' + show(item.value)) + '.',
      keep: 'Keep my edit of ' + field.meta.label, take: 'Use the new value of ' + field.meta.label,
    } : null,
    checks, switching: switchView(c, field), dropped: picker ? c.dropped.get(field.key) ?? '' : '', picker,
    state: clash ? 'conflict' : bad ? 'error' : item ? 'edited' : '',
  };
}

// ---- the groups ----------------------------------------------------------------

export interface NavItem { readonly id: string; readonly label: string; readonly count: string; readonly countLabel: string; readonly edited: boolean; readonly current: boolean; readonly child: boolean }
export interface SectionView { readonly group: Group; readonly titleID: string; readonly edited: string; readonly fields: readonly Field[] }
export interface GroupsView {
  readonly nav: readonly NavItem[]; readonly sections: readonly SectionView[];
  readonly summary: string; readonly allShown: boolean; readonly clearShown: boolean;
  /** What an empty page says, and how many matches belong to providers that are not selected. */
  readonly empty: { readonly shown: boolean; readonly text: string; readonly hidden: string };
}

export function groupsView(c: SettingsController): GroupsView {
  const catalog = c.catalog;
  if (!catalog) return { nav: [], sections: [], summary: '', allShown: false, clearShown: false, empty: { shown: false, text: '', hidden: '' } };
  const { filters, fields } = c;
  const visible = fields.filter((field) => c.passes(field));
  const everywhere = fields.filter((field) => c.passes(field, ''));
  const drafted = [...c.draft.values()].map((item) => c.fieldOf(item.key)?.meta.group ?? '');
  // A group nothing applies in is not listed, unless it is the open one.
  const used = (group: Group) => group.id === filters.group || fields.some((field) => c.relevant(field) && c.inGroup(field, group.id));
  const within = (group: string, id: string) => !id || group === id || group.startsWith(id + '.');
  const nav = [{ id: '', label: 'All settings', order: 0 }, ...catalog.groups.filter(used)].map((group): NavItem => {
    const total = group.id ? everywhere.filter((field) => c.inGroup(field, group.id)).length : everywhere.length;
    const edits = drafted.filter((at) => within(at, group.id)).length;
    return {
      id: group.id, label: group.label, count: edits ? edits + ' edited' : String(total), countLabel: plural(total, 'setting') + (edits ? ', ' + edits + ' edited' : ''),
      edited: edits > 0, current: group.id === filters.group, child: group.id.includes('.'),
    };
  });
  const sections = catalog.groups.map((group): SectionView => {
    const own = visible.filter((field) => field.meta.group === group.id);
    const edits = own.filter((field) => c.draft.has(field.key)).length;
    return { group, titleID: 'st-group-' + group.id.replace(/[^a-z0-9_-]/gi, '-'), edited: edits ? edits + ' edited' : '', fields: own };
  }).filter((section) => section.fields.length);

  const total = fields.filter((field) => c.relevant(field)).length;
  const elsewhere = everywhere.length - visible.length;
  const filtered = filters.query !== '' || filters.modified;
  let summary = visible.length === total ? plural(total, 'setting') + '.' : 'Showing ' + visible.length + ' of ' + plural(total, 'setting') + '.';
  const more = filters.group !== '' && filtered && elsewhere > 0;
  if (more) summary += ' ' + plural(elsewhere, 'more match', 'more matches') + ' in other groups.';
  const nothing = filters.modified && !filters.query ? 'No setting is edited or set in a file' + (filters.group ? ' in this group.' : '.')
    : !filtered && filters.group && !fields.some((field) => c.relevant(field) && c.inGroup(field, filters.group)) ? 'The selected provider has no settings here. Switch it under Providers.' : 'No settings match.';
  // Matches that are hidden are counted, not shown.
  const hidden = filters.query && !visible.length ? new Set(fields.filter((field) => !c.relevant(field) && matches(field, filters.query)).map((field) => field.id)).size : 0;
  return {
    nav, sections, summary, allShown: more, clearShown: filtered,
    empty: { shown: !visible.length, text: nothing, hidden: hidden ? ' ' + plural(hidden, 'match belongs', 'matches belong') + ' to providers that are not selected. ' : '' },
  };
}

// ---- the bar ---------------------------------------------------------------------

export interface LinkView { readonly label: string; readonly url: string }
export function publicationLink(publication: Publication | null): LinkView | null {
  if (!publication) return null;
  const label = publication.number ? (publication.mode === 'draft' ? 'Draft pull request #' : 'Pull request #') + publication.number
    : publication.mode === 'worktree' ? 'Written to this worktree' : publication.branch ? 'Branch ' + publication.branch : '';
  return label ? { label, url: publication.url } : null;
}

function clock(c: SettingsController, at: number): string {
  if (!at) return '';
  const format: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };
  if (new Date(at).toDateString() !== new Date(c.now()).toDateString()) { format.month = 'short'; format.day = 'numeric'; }
  return new Date(at).toLocaleString([], format);
}
const clientName = (client: string): string => (client === 'cli' ? 'the command line' : ['daemon', 'repository-console', 'console'].includes(client) ? 'this console' : client || 'an unknown client');

export interface BarView {
  readonly hidden: boolean; readonly tone: '' | 'bad' | 'warn'; readonly storage: string;
  readonly draft: {
    readonly count: string; readonly removes: string; readonly checks: string; readonly checksTone: '' | 'bad' | 'warn' | 'good'; readonly where: string;
    readonly discardDisabled: boolean; readonly reviewDisabled: boolean;
  } | null;
  readonly last: {
    readonly text: string; readonly link: LinkView | null;
    readonly undo: { readonly text: string; readonly disabled: boolean; readonly label: string } | null;
    readonly why: string; readonly whyTone: '' | 'bad';
  } | null;
}

export function barView(c: SettingsController): BarView {
  const size = c.draft.size;
  const save = c.current?.lastSave ?? null;
  const result = c.shownResult();
  const { errors, warnings, conflicts } = c.counts();
  let draft: BarView['draft'] = null;
  if (size) {
    const removes = c.removing().length;
    const missing = c.preview?.diagnostics.filter((item) => item.code === 'required').length ?? 0;
    const others = errors - missing;
    const parts = [conflicts ? plural(conflicts, 'conflict') : '', missing ? plural(missing, 'required setting') + ' missing' : '', others ? plural(others, 'error') : '', warnings ? plural(warnings, 'warning') : ''].filter(Boolean);
    const personal = [...c.draft.values()].filter((item) => item.id.startsWith('personal:')).length;
    const shared = size - personal;
    draft = {
      count: plural(size, 'unsaved change'), removes: removes ? 'removes ' + plural(removes, 'stored setting') : '',
      checks: c.checking ? 'Checking…' : c.previewError ? 'Could not check the changes: ' + c.previewError : parts.length ? parts.join(' · ') : 'No problems found',
      checksTone: c.previewError || errors || conflicts ? 'bad' : warnings ? 'warn' : c.checking ? '' : 'good',
      where: [personal ? personal + ' to your personal file' : '', shared ? shared + ' to ' + MODE_TEXT[c.repo.mode].short : ''].filter(Boolean).join(' · '),
      discardDisabled: c.busy, reviewDisabled: c.busy || missing > 0,
    };
  }
  // The last save: from this page's own result until the stream reports it.
  let last: BarView['last'] = null;
  if (result) {
    last = {
      text: (result.status === 'partial' ? 'Partly saved: ' : 'Saved ') + tally(result.count, result.removed) + '.' + (result.error ? ' ' + result.error : '') + (result.restart ? ' Restart running AI sessions to use the new provider selection.' : ''),
      link: publicationLink(result.publication), undo: null, why: '', whyTone: '',
    };
  } else if (save) {
    last = {
      text: (save.undoOf ? 'Last undo: ' : 'Last save: ') + tally(save.ids.length - save.removed, save.removed) + (save.time ? ', ' + clock(c, save.time) : '') + ', from ' + clientName(save.client) + '.',
      link: publicationLink(save.publication),
      undo: { text: save.undoOf ? 'Redo' : 'Undo', disabled: !save.undoable || c.busy, label: (save.undoOf ? 'Redo the save that was undone: ' : 'Undo the last save: ') + plural(save.ids.length, 'setting') },
      why: c.undoError || (save.undoable ? '' : save.publication?.number ? 'The repository change waits in pull request #' + save.publication.number + '. Close it to discard the change.' : 'Every setting of this save has changed since.'),
      whyTone: c.undoError ? 'bad' : '',
    };
  }
  return {
    hidden: !size && !last, tone: !size ? '' : errors || conflicts || c.previewError ? 'bad' : warnings ? 'warn' : '',
    storage: c.stored ? '' : 'The browser could not store this draft. Keep this tab open until you save.', draft, last,
  };
}

// ---- the review --------------------------------------------------------------------

export interface ChangeView {
  readonly key: string; readonly name: string; readonly id: string; readonly tag: string;
  readonly before: string; readonly after: string; readonly taken: boolean; readonly note: string;
  readonly loosens: boolean; readonly ticks: readonly Confirm[];
}
export interface ReviewView {
  readonly title: string; readonly status: string; readonly bad: boolean; readonly count: string;
  readonly changes: readonly ChangeView[];
  readonly removals: readonly ChangeView[]; readonly removalsTitle: string; readonly removalsWhy: string;
  readonly effects: readonly { readonly id: string; readonly name: string; readonly note: string }[];
  readonly repo: {
    readonly shown: boolean; readonly modesShown: boolean; readonly publicationShown: boolean; readonly mode: Mode; readonly locked: boolean; readonly worktreeLocked: boolean;
    readonly protectedNote: string; readonly titleHint: string; readonly destination: string; readonly diff: string;
  };
  readonly personal: boolean;
  readonly diagnostics: readonly FieldDiagnostic[];
  readonly save: { readonly text: string; readonly disabled: boolean; readonly hidden: boolean };
  readonly removes: string; readonly skipShown: boolean; readonly why: string; readonly confirm: string;
}

function changeView(c: SettingsController, change: Pick<Change, 'id' | 'provider' | 'before' | 'after' | 'applies' | 'implied' | 'effect' | 'loosens'>, ticks: readonly Confirm[], current = false): ChangeView {
  const taken = removal(change);
  const notes: string[] = [];
  if (!taken && change.effect) {
    notes.push(same(change.effect.before.json, change.effect.after.json) && change.effect.before.set === change.effect.after.set
      ? 'The effective value stays ' + showValue(change.effect.after) + '.'
      : 'Effective value: ' + showValue(change.effect.before) + ' → ' + showValue(change.effect.after) + (sourceName(change.effect.sourceAfter) ? ', from ' + sourceName(change.effect.sourceAfter) : '') + '.');
  }
  if (!taken && APPLIES_TEXT[change.applies]) notes.push(APPLIES_TEXT[change.applies] + '.');
  return {
    key: change.id + '|' + change.provider, name: c.nameOf(change.id, change.provider), id: change.id,
    tag: change.id.startsWith('personal:') ? 'Personal file' : c.dialogMode === 'undo' ? 'Repository' : MODE_TEXT[c.repo.mode].tag,
    before: current ? 'current value' : showValue(change.before), after: taken ? 'removed' : showValue(change.after), taken, note: notes.join(' '),
    loosens: change.loosens || ticks.length > 0, ticks,
  };
}

/** What a save's removals mean, and whether Undo can bring them back: it cannot while the pull request that makes them is open. */
function removalNote(c: SettingsController, undo: boolean, count: number): string {
  const them = count === 1 ? 'it' : 'them';
  const what = ' also removes ' + plural(count, 'stored setting') + ' from the repository file, .agentflow/config.yml. Personal settings stay.';
  if (undo) return 'This undo' + what;
  if (c.repo.mode === 'worktree') return 'This save' + what + ' Undo can restore ' + them + ' until your next save.';
  return 'This save' + what + ' While the pull request is open, Undo cannot restore ' + them + ': close the pull request to discard the whole change. Once this worktree has the merged change, Undo can restore ' + them + ' until your next save.';
}

const UNSET = readValue(undefined);
const draftChange = (item: DraftEdit): Pick<Change, 'id' | 'provider' | 'before' | 'after' | 'applies' | 'implied' | 'effect' | 'loosens'> =>
  ({ id: item.id, provider: item.provider, before: readValue(item.expect), after: readValue(item.op === 'set' ? item.value : null), applies: '', implied: false, effect: null, loosens: false });

export function reviewView(c: SettingsController): ReviewView {
  const undo = c.dialogMode === 'undo';
  const view = c.reviewed();
  const save = c.current?.lastSave ?? null;
  const redo = undo && !!save?.undoOf;
  const drafts = [...c.draft.values()];
  const clashes = c.conflicts().length;

  // What blocks the save, in one sentence.
  let status = '', bad = false;
  if (c.reviewError) { status = c.reviewError; bad = true; }
  else if (undo && !view) status = '';
  else if (!undo && c.checking) status = 'Checking the changes…';
  else if (!undo && c.previewError) { status = 'The changes could not be checked: ' + c.previewError; bad = true; }
  else if (!undo && clashes) { status = plural(clashes, 'setting') + ' changed outside this page. Go back and choose which value to keep.'; bad = true; }
  else if (view?.status === 'invalid' || (!undo && c.local.size)) { status = 'Fix the errors before you save.'; bad = true; }
  else if (view?.status === 'conflict') { status = undo ? 'Some settings changed since the save, so they cannot be put back.' : 'Some settings changed outside this page. Go back and check them.'; bad = true; }
  else if (view?.status === 'unchanged') status = 'Nothing would change: the files already hold these values.';
  else if (view?.restart) status = 'After saving, restart running AI sessions: a provider selection changes their tools.';

  // The changes, each with its loosening tick; removals in their own list.
  const entry = (change: Change): ChangeView => changeView(c, change, view ? view.confirm.filter((item) => item.id === change.id) : []);
  const removals = view ? view.changes.filter(removal).map(entry) : [];
  const changes: ChangeView[] = view?.changes.length ? view.changes.filter((change) => !removal(change)).map(entry)
    : undo ? (save?.ids ?? []).map((id) => changeView(c, { id, provider: '', before: UNSET, after: UNSET, applies: '', implied: false, effect: null, loosens: false }, [], true))
    : drafts.map((item) => changeView(c, draftChange(item), []));
  // A loosening the preview names without a change of its own.
  for (const item of view ? view.confirm.filter((tick) => !view.changes.some((change) => change.id === tick.id)) : []) {
    changes.push({ key: 'tick:' + item.id, name: c.labelOf(fieldKey(item.id)), id: '', tag: '', before: '', after: '', taken: false, note: '', loosens: true, ticks: [item] });
  }

  const shared = undo ? !!view?.repo : drafts.some((item) => item.id.startsWith('repo:'));
  const personal = undo ? view?.changes.some((change) => change.id.startsWith('personal:')) === true : drafts.some((item) => item.id.startsWith('personal:'));
  // The plan of an older preview does not describe the mode just chosen.
  const plan = view?.repo && (undo || view.repo.mode === c.repo.mode) ? view.repo : null;
  const mode = undo ? plan?.mode ?? 'draft' : c.repo.mode;
  const branch = plan?.branch || c.current?.branch || '';
  const goes = mode === 'worktree' ? 'Writes .agentflow/config.yml in this worktree' + (branch ? ', on ' + branch : '') + '. Commit it with your task.'
    : (mode === 'draft' ? 'Opens a draft pull request' : 'Applies to the default branch') + (plan?.destination ? ' in ' + plan.destination : '') + ". This worktree's file stays as it is.";
  const diagnostics: FieldDiagnostic[] = undo ? [...(view?.diagnostics ?? [])]
    : [...c.general(), ...[...c.draft.keys()].flatMap((key) => c.diagnosticsOf(key).filter((item) => item.severity !== 'info').map((item) => ({ ...item, message: c.labelOf(key) + ': ' + item.message })))];

  const taken = view && (undo || !c.checking) ? view.changes.filter(removal).length : 0;
  const also = taken ? ', remove ' + taken : '';
  const unticked = view ? view.confirm.filter((item) => !c.ticks.has(item.id)).length : 0;
  return {
    title: undo ? (redo ? 'Redo the last save' : 'Undo the last save') : 'Review and save', status, bad,
    count: plural(changes.length, 'change') + (removals.length ? ', ' + removals.length + ' removed' : ''),
    changes, removals,
    removalsTitle: (undo ? 'Removed by this undo (' : 'Removed with this save (') + removals.length + ')',
    removalsWhy: 'The ' + (undo ? 'restored' : 'new') + ' provider does not use ' + (removals.length === 1 ? 'it.' : 'them.'),
    effects: (view?.effects ?? []).map((effect) => ({
      id: effect.id, name: c.labelOf(fieldKey(effect.id)),
      note: 'Effective value: ' + showValue(effect.before) + ' → ' + showValue(effect.after) + (sourceName(effect.sourceAfter) ? ', from ' + sourceName(effect.sourceAfter) : '') + '.',
    })),
    repo: {
      shown: shared, modesShown: !undo, publicationShown: !undo && c.repo.mode !== 'worktree', mode: c.repo.mode,
      locked: c.phase === 'asking' || c.phase === 'saving', worktreeLocked: c.current?.protected === true,
      protectedNote: c.current?.protected ? 'The branch ' + (c.current.branch || 'of this worktree') + ' is protected, so the file cannot be written here.' : '',
      titleHint: view?.repo?.title || 'chore: update agentflow settings',
      destination: [goes, plan?.ci, plan?.warning].filter(Boolean).join(' '),
      diff: view?.files.find((file) => file.layer === 'repo')?.diff ?? '',
    },
    personal, diagnostics,
    save: {
      text: c.phase === 'asking' ? 'Asking…' : c.phase === 'saving' ? 'Saving…'
        : (undo ? (redo ? 'Confirm and redo' : 'Confirm and undo') : c.phase === 'confirm' ? 'Confirm and save' : 'Save ' + plural(c.draft.size, 'change')) + also,
      disabled: !c.canConfirm(), hidden: undo && c.phase === 'idle',
    },
    removes: taken ? removalNote(c, undo, taken) : '',
    // A conflict of no single edit: leaving some out was tried and refused.
    skipShown: undo && c.phase === 'idle' && c.undoView?.status === 'conflict' && !c.undoView.diagnostics.some((item) => item.code === 'conflict' && item.edit < 0),
    why: unticked ? 'Tick ' + plural(unticked, 'confirmation') + ' above to continue.' : '',
    confirm: c.phase === 'confirm' && c.pending ? 'Agentflow asks you to confirm. ' + c.pending.reason : '',
  };
}

// ---- the notes above the page -------------------------------------------------------

/** The stream as the page sees it. `offline` is a reason's own sentence, or "". */
export interface StreamView { readonly state: string; readonly offline: string; readonly ready: boolean; readonly present: boolean }
export function statusView(c: SettingsController, live: StreamView): { readonly note: string; readonly wait: string; readonly error: string; readonly ready: boolean } {
  const has = !!c.current;
  let note = '';
  if (live.state === 'offline') note = live.offline || 'Live updates are offline. ' + (has ? 'Settings show the last values received; a save still checks the files on disk.' : 'Settings appear when they return.') + ' The console keeps retrying.';
  else if (live.state === 'live' && live.ready && !live.present) note = 'The live stream has no settings for this worktree yet.';
  const failed = c.catalogState === 'error';
  const waiting = !has || c.catalogState === 'loading' || c.catalogState === 'idle';
  return {
    note, error: failed ? 'The settings catalog did not load. ' + c.catalogError : '',
    wait: note || failed || !waiting ? '' : !has ? 'Waiting for live updates…' : 'Loading the settings catalog…',
    ready: !!c.catalog && has,
  };
}
