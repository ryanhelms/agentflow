import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePart, useStore } from '../../sdk/core';
import { STRATS, clone, dot, eq, fieldErr, fileOf, fmt, schemaAt, type ConfigApi, type FieldDef } from '../../sdk/config';
import { ChipsInput, Field, Flag, NumberStepper, OptionSelect, SuggestInput, Toggle, type UiApi } from '../../sdk/ui';
import type { ConsoleApi } from '../part';
import { Button } from '@agentflow/design-components/atoms';

/** Where a value lives when it is not a plain key: inside a branch, a job, a list. */
export interface FieldAccess {
  get?: () => unknown;
  saved?: () => unknown;
  isSet?: () => boolean;
  apply?: (v: any) => void;
  revert?: () => void;
  path?: string;
  file?: string;
  extra?: ReactNode;
  disabled?: boolean;
}

function JsonControl({ value, label, disabled, apply }: { value: unknown; label: string; disabled: boolean; apply: (v: unknown) => void }) {
  const [text, setText] = useState(() => JSON.stringify(value ?? null, null, 2));
  const [error, setError] = useState('');
  return <div><textarea aria-label={label} value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} /><Button size="sm" disabled={disabled} onClick={() => { try { apply(JSON.parse(text)); setError(''); } catch { setError('Enter valid JSON.'); } }}>Stage value</Button>{error ? <p role="alert">{error}</p> : null}</div>;
}

/** Keep typing responsive while the daemon composes a file asynchronously. */
function RealTextControl({ value, label, disabled, placeholder, invalid, apply }: { value: string; label: string; disabled: boolean; placeholder?: string; invalid: boolean; apply: (v: string) => void }) {
  const [text, setText] = useState(value);
  const current = useRef(value), timer = useRef<ReturnType<typeof setTimeout> | null>(null), dirty = useRef(false), send = useRef(apply);
  send.current = apply;
  useEffect(() => { if (!dirty.current) { current.current = value; setText(value); } }, [value]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); if (dirty.current) send.current(current.current); }, []);
  const change = (next: string) => {
    current.current = next; dirty.current = true; setText(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; dirty.current = false; send.current(current.current); }, 250);
  };
  return <SuggestInput value={text} onChange={change} label={label} placeholder={placeholder} disabled={disabled} invalid={invalid} />;
}

/**
 * One setting bound to the draft. The same organism serves every panel and every file: it picks
 * the control from the field's type, shows how the value differs from the saved file, and says
 * at once when a save would refuse it. Edits go through config commands, never into state.
 */
export function ConfigField({ f, o }: { f: FieldDef; o?: FieldAccess }) {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console'), ui = usePart<UiApi>('ui');
  const st = useStore(cfg.store);
  const ro = useStore(con.store, (s) => s.ro) || !!o?.disabled || (!!cfg.real() && !o?.file && !schemaAt(st.schemas || {}, f.p));
  const flash = useStore(con.store, (s) => s.flash);
  const m = cfg.model();

  const read = o?.get ? o.get() : m.get(f.p);
  const sv = o?.saved ? o.saved() : f.p in st.saved ? st.saved[f.p] : undefined;
  const isSet = o?.isSet ? o.isSet() : f.p in st.V;
  const edited = !eq(sv, isSet ? read : undefined);
  const err = fieldErr(f, read);
  const apply = o?.apply || ((v: unknown) => { cfg.applyField(f, v); });
  const revert = o?.revert || (() => cfg.revert({ spec: { kind: 'value', p: f.p, value: clone(st.saved[f.p]) } }));
  const path = o?.path || dot(f.p), file = o?.file || fileOf(f.p).path;
  const before = sv === undefined ? f.def : sv;
  const loose = !!(f.loose && edited && f.loose(before, read));
  const label = f.label;

  let control: ReactNode = null, inline: ReactNode = null;
  switch (f.w) {
    case 'json':
      control = <JsonControl key={JSON.stringify(read)} value={read} label={label} disabled={ro} apply={apply} />;
      break;
    case 'toggle':
      inline = <Toggle checked={!!read} onChange={(v) => apply(v)} label={label} disabled={ro} />;
      break;
    case 'select':
    case 'branch':
    case 'strategy': {
      const opts = f.w === 'branch'
        ? m.branches().filter((b) => b.role === 'default' || b.role === 'integration').map((b) => ({ v: b.name, l: `${b.name}, ${b.role}` }))
        : f.w === 'strategy' ? Object.keys(STRATS).filter((k) => !cfg.real() || k === 'trunk' || k === 'gitflow').map((k) => ({ v: k, l: STRATS[k].name }))
          : (f.opts || []).map((x) => (typeof x === 'string' ? { v: x, l: x } : x as { v: string; l: string }));
      const v = read == null ? '' : String(read);
      const list = v !== '' && !opts.some((x) => x.v === v) ? [{ v, l: v + ' (not valid here)' }, ...opts] : opts;
      control = <OptionSelect value={v} options={list} onChange={(x) => apply(x)} label={label} disabled={ro} />;
      break;
    }
    case 'stepper':
      control = <NumberStepper value={read as number} onChange={(n) => apply(n)} label={label} min={f.min} max={f.max} disabled={ro} invalid={!!err} />;
      break;
    case 'chips':
      control = <ChipsInput value={(read as string[]) || []} onChange={(l) => apply(l)} label={label} disabled={ro} suggestions={f.sug ? () => f.sug as string[] : undefined} />;
      break;
    default:
      control = cfg.real() ? <RealTextControl value={read == null ? '' : String(read)} apply={(x) => apply(x === '' && !o?.file ? undefined : x)} label={label} placeholder={f.ph} disabled={ro} invalid={!!err} /> : (
        <SuggestInput value={read == null ? '' : String(read)} onChange={(x) => apply(x === '' && !o?.file ? undefined : x)} label={label} placeholder={f.ph} disabled={ro} invalid={!!err}
          suggestions={f.sug ? () => f.sug as string[] : undefined} />
      );
  }

  return (
    <Field
      path={f.p}
      label={label}
      flags={<>
        {f.req ? <Flag>Required</Flag> : null}
        {loose ? <Flag tone="warn">Loosens policy</Flag> : null}
        {f.plug ? <Flag tone="info" title={'From plugin ' + f.plug}>Plugin</Flag> : null}
      </>}
      edited={edited}
      onRevert={revert}
      inline={inline}
      extra={o?.extra}
      help={f.desc}
      error={err}
      pathText={path}
      file={file}
      state={edited ? 'was ' + fmt(before) : isSet ? 'saved' : 'default'}
      onCopyPath={() => ui.copy({ text: path, what: 'Path' })}
      flash={flash && flash.p === f.p ? flash.n : 0}
      readOnly={ro}
    >
      {control}
    </Field>
  );
}

/** Offers every optional property not shown yet. Anything a node can use can be added, and shows at once. */
export function AddProperty({ items, onPick, label }: { items: Array<{ label: string; path: string; desc?: string; key: string }>; onPick: (key: string) => void; label: string }) {
  const ro = useStore(usePart<ConsoleApi>('console').store, (s) => s.ro);
  const [q, setQ] = useState('');
  if (!items.length || ro) return null;
  return (
    <div className="addprop">
      <SuggestInput value={q} onChange={setQ} clearOnPick label={label} placeholder={label}
        suggestions={() => items.map((x) => ({ label: x.label, detail: x.path, note: x.desc }))}
        onPick={(l) => { const x = items.find((i) => i.label === l); if (x) onPick(x.key); }} />
    </div>
  );
}
