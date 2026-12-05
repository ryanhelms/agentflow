// @ts-nocheck
// A local, demo-only settings backend. Nothing is sent to the daemon.
import { SETTINGS_CATALOG } from './settings-example';

export function createSettingsDemo(update) {
  const fields = new Map(SETTINGS_CATALOG.fields.map(field => [field.id, field]));
  const layer = new Map([
    ['repo:task_management.provider', 'github-issues'],
    ['repo:commit.subject_max', 72],
    ['repo:commit.require_key', false],
  ]);
  let revision = 1, lastSave = null, journal = null;
  const tokens = new Map();
  const value = json => json === undefined ? { set: false } : { set: true, json };
  const state = () => ({
    revisions: { personal: 'p' + revision, repo: 'r' + revision },
    catalog_revision: SETTINGS_CATALOG.catalog_revision,
    values: [...fields.values()].map(field => ({ id: field.id, layer: value(layer.get(field.id)), effective: value(layer.has(field.id) ? layer.get(field.id) : field.schema.default), source: layer.has(field.id) ? field.layer : 'default', active: true })),
    problems: [], last_save: lastSave, branch: 'develop', protected: false,
  });
  const preview = set => {
    const changes = (set.edits || []).map((edit, index) => ({ id: edit.id, edit: index, before: value(layer.get(edit.id)), after: edit.op === 'set' ? value(edit.value) : value(undefined), applies: fields.get(edit.id)?.meta.applies || 'live' }));
    return { status: 'ok', base: state().revisions, changes, diagnostics: [], confirm: [], effects: [], files: [], switches: [], repo: set.repo };
  };
  const apply = (set, undoOf) => {
    const edits = (set.edits || []).map(edit => ({ id: edit.id, before: layer.get(edit.id), after: edit.op === 'set' ? edit.value : undefined }));
    for (const edit of edits) { if (edit.after === undefined) layer.delete(edit.id); else layer.set(edit.id, edit.after); }
    journal = edits; revision++;
    const operation = 'op_demo' + revision;
    lastSave = { operation_id: operation, time: new Date().toISOString(), client: 'daemon', ids: edits.map(edit => edit.id), undoable: true, undo_of: undoOf || undefined };
    const result = { status: 'saved', operation_id: operation, changes: edits.map(edit => ({ id: edit.id, after: value(edit.after) })), revisions: state().revisions, undo: true };
    setTimeout(() => update(state()), 0);
    return result;
  };
  const request = (path, body) => {
    if (path === 'api/settings/catalog') return SETTINGS_CATALOG;
    if (path === 'api/readiness') return { ready: true, requirements: [] };
    if (path === 'api/settings/preview') return preview(body);
    if (path !== 'api/settings/save' && path !== 'api/settings/undo') return undefined;
    const undo = path.endsWith('/undo');
    const set = undo ? { edits: (journal || []).map(edit => edit.before === undefined ? { id: edit.id, op: 'unset' } : { id: edit.id, op: 'set', value: edit.before }), repo: body.undo?.repo } : body.change_set;
    if (!body.approval) {
      const token = 'example-' + revision;
      tokens.set(token, JSON.stringify(set));
      return { status: 'needs_confirmation', approval: token, reason: 'Example data: nothing is written.', summary: preview(set) };
    }
    if (tokens.get(body.approval) !== JSON.stringify(set)) throw new Error('The example request changed after review.');
    tokens.delete(body.approval);
    return apply(set, undo ? lastSave?.operation_id : '');
  };
  return { state, request };
}
