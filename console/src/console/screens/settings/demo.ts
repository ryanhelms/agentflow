/**
 * A settings backend for the example pages. It answers the catalog, the preview, the save and
 * the undo from memory and reports each new state to `update`, as the stream does. Nothing is
 * sent to a daemon and nothing is written.
 */
import { SETTINGS_CATALOG } from './example';
import { list, record, text } from './model';

type Json = unknown;
interface DemoEdit { readonly id: string; readonly op: string; readonly value: Json }
interface Applied { readonly id: string; readonly before: Json; readonly after: Json }

const wire = (json: Json): { set: boolean; json?: Json } => (json === undefined ? { set: false } : { set: true, json });
/** The edits of a change set, read as the daemon reads them. */
function editsOf(set: unknown): DemoEdit[] {
  return list(record(set)?.['edits']).map(record).flatMap((edit) => (edit && text(edit['id']) ? [{ id: text(edit['id']), op: text(edit['op']), value: edit['value'] }] : []));
}

export function createSettingsDemo(update: (state: unknown) => void) {
  const fields = new Map(SETTINGS_CATALOG.fields.map((field) => [field.id, field]));
  const layer = new Map<string, Json>([
    ['repo:task_management.provider', 'github-issues'],
    ['repo:commit.subject_max', 72],
    ['repo:commit.require_key', false],
  ]);
  let revision = 1;
  let lastSave: Record<string, unknown> | null = null;
  let journal: Applied[] = [];
  const tokens = new Map<string, string>();
  const state = () => ({
    revisions: { personal: 'p' + revision, repo: 'r' + revision },
    catalog_revision: SETTINGS_CATALOG.catalog_revision,
    values: [...fields.values()].map((field) => ({
      id: field.id, layer: wire(layer.get(field.id)), effective: wire(layer.has(field.id) ? layer.get(field.id) : record(field.schema)?.['default']),
      source: layer.has(field.id) ? field.layer : 'default', active: true,
    })),
    problems: [], last_save: lastSave, branch: 'develop', protected: false,
  });
  const preview = (set: unknown) => ({
    status: 'ok', base: state().revisions, diagnostics: [], confirm: [], effects: [], files: [], switches: [], repo: record(set)?.['repo'],
    changes: editsOf(set).map((edit, index) => ({
      id: edit.id, edit: index, before: wire(layer.get(edit.id)), after: edit.op === 'set' ? wire(edit.value) : wire(undefined),
      applies: text(record(fields.get(edit.id)?.meta)?.['applies']) || 'live',
    })),
  });
  const apply = (set: unknown, undoOf: string) => {
    const edits = editsOf(set).map((edit): Applied => ({ id: edit.id, before: layer.get(edit.id), after: edit.op === 'set' ? edit.value : undefined }));
    for (const edit of edits) { if (edit.after === undefined) layer.delete(edit.id); else layer.set(edit.id, edit.after); }
    journal = edits; revision++;
    const operation = 'op_demo' + revision;
    lastSave = { operation_id: operation, time: new Date().toISOString(), client: 'daemon', ids: edits.map((edit) => edit.id), undoable: true, undo_of: undoOf || undefined };
    setTimeout(() => update(state()), 0);
    return { status: 'saved', operation_id: operation, changes: edits.map((edit) => ({ id: edit.id, after: wire(edit.after) })), revisions: state().revisions, undo: true };
  };
  /** The answer to a settings request, or undefined for a path that is not one. */
  const request = (path: string, body: unknown): unknown => {
    if (path === 'api/settings/catalog') return SETTINGS_CATALOG;
    if (path === 'api/readiness') return { ready: true, requirements: [] };
    if (path === 'api/settings/preview') return preview(body);
    if (path !== 'api/settings/save' && path !== 'api/settings/undo') return undefined;
    const sent = record(body) ?? {};
    const undo = path.endsWith('/undo');
    const set: unknown = undo
      ? { edits: journal.map((edit) => (edit.before === undefined ? { id: edit.id, op: 'unset' } : { id: edit.id, op: 'set', value: edit.before })), repo: record(sent['undo'])?.['repo'] }
      : sent['change_set'];
    const approval = text(sent['approval']);
    if (!approval) {
      const token = 'example-' + revision;
      tokens.set(token, JSON.stringify(set));
      return { status: 'needs_confirmation', approval: token, reason: 'Example data: nothing is written.', summary: preview(set) };
    }
    if (tokens.get(approval) !== JSON.stringify(set)) throw new Error('The example request changed after review.');
    tokens.delete(approval);
    return apply(set, undo ? text(lastSave?.['operation_id']) : '');
  };
  return { state, request };
}
