import { useEffect, useRef, useState } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { FieldDef } from '../../sdk/config';
import type { RealConfig, Schema } from '../../sdk/config/real';
import { ConfigField } from './ConfigField';
import type { ConsoleApi } from '../part';
import { Button } from '@agentflow/design-components/atoms';
import { unstaged } from '../screens/flow/unstaged';

const get = (value: unknown, keys: string[]): unknown => keys.reduce<unknown>((v, k) => v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined, value);
const infer = (value: unknown): Schema => ({ type: Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value });

function Values({ real, path, keys, schema, value, original, disabled }: { real: RealConfig; path: string; keys: string[]; schema: Schema; value: unknown; original: unknown; disabled: boolean }) {
  // The name of a property that is not added yet is kept like any other unstaged text.
  const naming = path + ':' + keys.join('/') + '#new';
  const [newKey, setNewKeyText] = useState(() => unstaged.read(naming) ?? '');
  const setNewKey = (text: string) => { setNewKeyText(text); if (text) unstaged.write(naming, text); else unstaged.clear(naming); };
  const record = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const object = schema.type === 'object' || (!!value && typeof value === 'object' && !Array.isArray(value));
  const label = keys[keys.length - 1] || 'Document';
  // The configuration policy of the repository: a locked value cannot change, and an allow list
  // replaces the schema's choices. The daemon refuses a draft that breaks a rule; this says so first.
  const rule = schema.constraint;
  const locked = rule?.lock === true;
  const choices = rule?.allow?.length ? rule.allow : schema.enum;
  const widget: FieldDef['w'] = Array.isArray(value) || object || value === null || schema.nullable || schema.type === 'number' || (typeof value === 'string' && /[\r\n]/.test(value)) ? 'json' : schema.type === 'boolean' ? 'toggle' : schema.type === 'integer' ? 'stepper' : schema.type !== 'array' && choices?.every((v) => typeof v === 'string') ? 'select' : 'text';
  const f: FieldDef = { p: path + ':' + keys.join('/'), label, w: widget, opts: choices?.filter((x): x is string => typeof x === 'string') };
  const rules = [
    locked ? 'This value is locked by its configuration policy.' : '',
    rule?.lock === 'append' ? 'Entries can be added to this list, not removed.' : '',
    rule?.allow?.length && widget !== 'select' ? 'Allowed values: ' + rule.allow.map((v) => typeof v === 'string' ? v : JSON.stringify(v)).join(', ') + '.' : '',
    rule?.pattern ? 'The value must match ' + rule.pattern : '',
  ].filter(Boolean);
  const apply = (next: unknown) => { void real.edit(path, keys, next).catch(() => {}); };
  const children = object ? [...new Set([...Object.keys(schema.properties || {}), ...Object.keys(record)])] : [];
  return <section className="real-file-field">
    <ConfigField f={f} o={{ path: keys.join('.') || '(document)', file: path, disabled: disabled || locked, get: () => value, saved: () => original, isSet: () => value !== undefined, apply, revert: () => apply(original) }} />
    {rules.length ? <p className="fh" data-rule={keys.join('.')}>{rules.join(' ')}</p> : null}
    {keys.length && value !== undefined && !schema.required ? <Button size="sm" disabled={disabled || locked} aria-label={'Remove ' + keys.join('.')} onClick={() => apply(undefined)}>Remove</Button> : null}
    {children.map((key) => <Values key={key} real={real} path={path} keys={[...keys, key]} schema={schema.properties?.[key] || (typeof schema.additional_properties === 'object' ? schema.additional_properties : infer(record[key]))} value={record[key]} original={get(original, [key])} disabled={disabled} />)}
    {object && schema.additional_properties ? <div className="real-file-add"><label>Property name<input value={newKey} disabled={disabled} onChange={(e) => setNewKey(e.target.value)} /></label><Button size="sm" disabled={disabled || !newKey || Object.hasOwn(record, newKey)} onClick={() => { void real.edit(path, [...keys, newKey], '').catch(() => {}); setNewKey(''); }}>Add property</Button></div> : null}
  </section>;
}

/** Every registered file, described and edited by the same server as the classic editor. */
export function RealFilesPage({ real }: { real: RealConfig }) {
  const state = useStore(real.store);
  const open = useStore(usePart<ConsoleApi>('console').store, (s) => s.view === 'files');
  useEffect(() => { if (open) real.activate(); }, [open, real]);
  const [selected, setSelected] = useState('');
  const file = state.files.find((f) => f.path === selected) || state.files[0];
  const heading = useRef<HTMLHeadingElement>(null), focused = useRef(false);
  useEffect(() => { if (!open) focused.current = false; else if (heading.current && !focused.current) { focused.current = true; heading.current.focus({ preventScroll: true }); } }, [open]);
  const document = file && state.documents[file.path], original = file && state.originals[file.path];
  const draft = file && state.drafts[file.path];
  return <div className="split"><h1 className="sr-only" tabIndex={-1} ref={heading}>Configuration files</h1><nav className="flist" aria-label="Configuration files">{state.files.map((f) => <button type="button" key={f.path} data-file={f.path} aria-current={file?.path === f.path} onClick={() => setSelected(f.path)}><span className="fn">{f.path}</span><span className="fd">{f.kind}{state.drafts[f.path] ? ' · edited' : ''}</span></button>)}</nav>
    <div className="fed">{state.status === 'loading' || state.status === 'idle' ? <p role="status" aria-live="polite">Loading configuration files…</p> : !file ? <p role="status" aria-live="polite">{state.error || 'No configuration files are available.'}</p> : <><div className="fform" tabIndex={-1}><header className="ih"><h2>{file.path}</h2><p>{file.reason || file.kind}</p></header>{state.error ? <p role="status" aria-live="polite">{state.error}</p> : null}{draft ? <Button size="sm" disabled={state.busy} onClick={() => { if (window.confirm('Discard your staged edits to ' + file.path + '?')) { unstaged.clearFile(file.path); void real.discard(file.path); } }}>Discard edits</Button> : null}{document ? <Values key={file.path} real={real} path={file.path} keys={[]} schema={document.schema || {}} value={document.value} original={original?.value} disabled={state.busy || draft?.base_digest !== undefined && draft.base_digest !== file.digest} /> : <p role="status" aria-live="polite">{file.editable ? 'Fields are unavailable for this file.' : 'This file is read-only.'}</p>}</div><div className="fyaml"><div className="ybar">{file.path}{draft ? ' · edited' : ''}</div><pre>{draft?.content ?? file.content ?? file.reason ?? ''}</pre></div></>}</div></div>;
}
