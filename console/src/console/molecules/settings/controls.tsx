import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  canon, durationText, list, record, seconds, split, text, UNIT_NAMES, UNITS,
  type DurationUnit, type WidgetProps,
} from '../../screens/settings/model';

/**
 * The controls of the Settings page (docs/design/ui/settings.md, "Controls"): one component per
 * widget kind, all with the same properties (`WidgetProps`). A control shows the value it is
 * given and reports every edit as JSON. Text from the catalog is drawn as text.
 *
 * The handlers listen to `input`, not `change`: an input event reaches them whoever set the
 * value, and React's `onChange` skips an event whose value it has already seen.
 */

type Json = unknown;
/** Controlled inputs here are driven by `onInput`; React asks for an `onChange` beside `value`. */
const handled = (): void => undefined;
const whole = (value: unknown): number | null => (typeof value === 'number' && Number.isSafeInteger(value) ? value : null);

/** Name a control: by its visible label when it has one, else by text. */
function named({ label, labelledBy }: Pick<WidgetProps, 'label' | 'labelledBy'>): { 'aria-labelledby'?: string; 'aria-label'?: string } {
  return labelledBy ? { 'aria-labelledby': labelledBy } : { 'aria-label': label || 'Value' };
}
/** What the page says about a control's main element. */
function described({ describedBy, invalid }: Pick<WidgetProps, 'describedBy' | 'invalid'>): { 'aria-describedby'?: string; 'aria-invalid'?: 'true' } {
  return { 'aria-describedby': describedBy || undefined, 'aria-invalid': invalid ? 'true' : undefined };
}

/**
 * The reader's input, which follows the value given from outside. It is replaced when that value
 * changes to one the input does not stand for, and when a held input is let go. While `hold` is
 * set the input stays as typed.
 */
export function useFollowed<S>(value: Json, hold: boolean, make: (value: Json) => S, agrees: (state: S, value: Json) => boolean): [S, (next: S) => void] {
  const [box, setBox] = useState(() => ({ state: make(value), basis: canon(value), hold }));
  let now = box;
  const basis = canon(value);
  if (!hold && (box.hold || box.basis !== basis)) now = { state: agrees(box.state, value) ? box.state : make(value), basis, hold };
  else if (hold !== box.hold) now = { ...box, hold };
  if (now !== box) setBox(now);
  return [now.state, (state) => setBox((last) => ({ ...last, state }))];
}

/** Names offered in a native list, without repeats. */
function Names({ id, names }: { id: string; names: readonly unknown[] }) {
  const unique = [...new Set(names.filter((item): item is string => typeof item === 'string' && item !== ''))].slice(0, 200);
  return <datalist id={id}>{unique.map((item) => <option key={item} value={item} />)}</datalist>;
}
/** Read the offered names again when the input gets focus: branches and files that load later still appear. */
function useRefresh(): () => void {
  const [, set] = useState(0);
  return () => set((n) => n + 1);
}

/** toggle: a switch for a boolean. */
export function ToggleControl(props: WidgetProps) {
  const on = props.value === true;
  return (
    <button type="button" role="switch" className="st-toggle" id={props.id} {...named(props)} {...described(props)} aria-checked={on} disabled={props.disabled} ref={props.focusRef}
      onClick={() => props.onChange({ value: !on })}>
      <span className="st-toggle-track" aria-hidden="true"><span className="st-toggle-knob" /></span>
      <span className="st-toggle-text" aria-hidden="true">{on ? 'On' : 'Off'}</span>
    </button>
  );
}

function Choice(props: WidgetProps & { describe?: (value: string) => string; className?: string }) {
  const { value, inherit, describe = (item: string) => item } = props;
  const allowed = list(props.field.schema['enum']).filter((item): item is string => typeof item === 'string');
  const choices: [key: string, label: string][] = [];
  if (inherit !== undefined) choices.push(['', inherit]);
  else if (typeof value !== 'string') choices.push(['', 'Choose a value']);
  for (const item of allowed) choices.push(['v:' + item, describe(item)]);
  if (typeof value === 'string' && !allowed.includes(value)) choices.push(['v:' + value, value + ' (not an allowed value)']);
  const change = (picked: string) => {
    if (picked !== '') props.onChange({ value: picked.slice(2) });
    else props.onChange(inherit !== undefined ? { inherit: true } : { incomplete: 'Choose a value.' });
  };
  return (
    <select className={props.className ?? 'st-select'} id={props.id} {...named(props)} {...described(props)} aria-required={props.required ? 'true' : undefined} disabled={props.disabled} ref={props.focusRef}
      value={typeof value === 'string' ? 'v:' + value : ''} onChange={(event) => change(event.currentTarget.value)}>
      {choices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  );
}
/** select: one of the schema's allowed values. */
export function SelectControl(props: WidgetProps) { return <Choice {...props} />; }
/** provider-picker: the provider of a role, with the default and "none" named. */
export function ProviderControl(props: WidgetProps) {
  const fallback = props.field.schema['default'];
  return <Choice {...props} className="st-select st-provider" describe={(value) => (value === 'none' ? 'none (role switched off)' : value + (value === fallback ? ' (default)' : ''))} />;
}

/** stepper: a whole number with its limits. */
export function StepperControl(props: WidgetProps) {
  const { field, value, inherit } = props;
  const min = whole(field.meta['min']) ?? (field.schema['nonnegative'] ? 0 : null);
  const max = whole(field.meta['max']);
  const size = whole(field.meta['step']);
  const step = size !== null && size > 0 ? size : 1;
  const limits = min !== null && max !== null ? 'Enter a whole number from ' + min + ' to ' + max + '.' : min !== null ? 'Enter a whole number, ' + min + ' or more.' : max !== null ? 'Enter a whole number, ' + max + ' or less.' : 'Enter a whole number.';
  const read = (typed: string): number | undefined => {
    const amount = typed.trim() === '' ? NaN : Number(typed);
    return Number.isSafeInteger(amount) && (min === null || amount >= min) && (max === null || amount <= max) ? amount : undefined;
  };
  const [typed, setTyped] = useFollowed(value, props.hold === true, (next) => String(whole(next) ?? ''), (state, next) => read(state) === (whole(next) ?? undefined));
  const report = (next: string) => {
    setTyped(next);
    const amount = read(next);
    if (amount !== undefined) props.onChange({ value: amount });
    else props.onChange(next.trim() === '' && inherit !== undefined ? { inherit: true } : { incomplete: limits });
  };
  const input = useRef<HTMLInputElement | null>(null);
  const move = (by: number) => {
    // The field's own text: an edit just before the click may not be drawn yet.
    const from = read(input.current?.value ?? typed) ?? (by > 0 ? (min ?? 0) - step : (max ?? 0) + step);
    let next = from + by;
    if (min !== null) next = Math.max(min, next);
    if (max !== null) next = Math.min(max, next);
    report(String(next));
  };
  const ghost = whole(props.ghost);
  return (
    <div className="st-stepper">
      <button type="button" className="st-step" aria-label={'Decrease ' + (props.label || 'value')} disabled={props.disabled} onClick={() => move(-step)}>−</button>
      <input type="number" inputMode="numeric" step={step} min={min ?? undefined} max={max ?? undefined} id={props.id} {...named(props)} {...described(props)} aria-required={props.required ? 'true' : undefined}
        placeholder={ghost === null ? '' : String(ghost)} disabled={props.disabled} value={typed} onChange={handled}
        ref={(node) => { input.current = node; props.focusRef?.(node); }} onInput={(event: FormEvent<HTMLInputElement>) => report(event.currentTarget.value)} />
      <button type="button" className="st-step" aria-label={'Increase ' + (props.label || 'value')} disabled={props.disabled} onClick={() => move(step)}>+</button>
    </div>
  );
}

const DURATION_UNITS: readonly DurationUnit[] = ['s', 'm', 'h'];
const unitOf = (value: string): DurationUnit => DURATION_UNITS.find((unit) => unit === value) ?? 'm';
interface Span { readonly count: string; readonly unit: DurationUnit }

/** duration: a count and a unit, saved as a Go duration ("5m"). */
export function DurationControl(props: WidgetProps) {
  const { field, value, inherit } = props;
  const least = seconds(field.meta['min_duration']), most = seconds(field.meta['max_duration']);
  const range = least !== null && most !== null ? 'Choose a duration from ' + durationText(field.meta['min_duration']) + ' to ' + durationText(field.meta['max_duration']) + '.'
    : least !== null ? 'Choose a duration of ' + durationText(field.meta['min_duration']) + ' or more.' : most !== null ? 'Choose a duration of ' + durationText(field.meta['max_duration']) + ' or less.' : 'Enter a whole number.';
  const read = (span: Span): string | undefined => {
    const amount = span.count.trim() === '' ? NaN : Number(span.count);
    if (!Number.isSafeInteger(amount) || amount < 0) return undefined;
    const total = amount * (UNITS[span.unit] ?? 0);
    return (least === null || total >= least) && (most === null || total <= most) ? amount + span.unit : undefined;
  };
  const make = (next: Json): Span => {
    const total = seconds(next);
    if (total === null || !Number.isInteger(total)) return { count: '', unit: 'm' };
    const shown = split(total);
    return { count: String(shown.count), unit: shown.unit };
  };
  // A value such as "1h30m" and the input "90 minutes" are the same duration.
  const [span, setSpan] = useFollowed(value, props.hold === true, make, (state, next) => seconds(read(state)) === seconds(next));
  const report = (next: Span) => {
    setSpan(next);
    const duration = read(next);
    if (duration !== undefined) props.onChange({ value: duration });
    else props.onChange(next.count.trim() === '' && inherit !== undefined ? { inherit: true } : { incomplete: range });
  };
  // The inherited duration shows as a placeholder, in its own unit.
  const inherited = seconds(props.ghost);
  const ghost = inherited !== null && Number.isInteger(inherited) ? split(inherited) : null;
  const unit = ghost && span.count === '' ? ghost.unit : span.unit;
  const name = props.label || 'Duration';
  return (
    <div className="st-duration" role="group" {...named(props)}>
      <input type="number" inputMode="numeric" min={0} step={1} id={props.id} aria-label={name + ': amount'} {...described(props)} aria-required={props.required ? 'true' : undefined}
        placeholder={ghost ? String(ghost.count) : ''} disabled={props.disabled} value={span.count} onChange={handled} ref={props.focusRef}
        onInput={(event: FormEvent<HTMLInputElement>) => report({ count: event.currentTarget.value, unit })} />
      <select aria-label={name + ': unit'} disabled={props.disabled} value={unit} onChange={(event) => report({ count: span.count, unit: unitOf(event.currentTarget.value) })}>
        {DURATION_UNITS.map((key) => <option key={key} value={key}>{UNIT_NAMES[key][1]}</option>)}
      </select>
      {least !== null || most !== null ? <span className="st-hint">{range.replace('Choose a duration ', '').replace(/^./, (first) => first.toUpperCase())}</span> : null}
    </div>
  );
}

interface LineOptions {
  readonly className?: string;
  /** The names to offer, read again on focus. */
  readonly names?: () => readonly unknown[];
  /** A message for a value that cannot be saved, or "". */
  readonly check?: (value: string) => string;
  readonly placeholder?: string;
  readonly hint?: string;
}
/** A one-line value with names to pick from. */
function Line(props: WidgetProps & { options: LineOptions }) {
  const { value, inherit, options } = props;
  const read = (typed: string): string | undefined => (typed === '' || options.check?.(typed) ? undefined : typed);
  const [typed, setTyped] = useFollowed(value, props.hold === true, text, (state, next) => read(state) === (typeof next === 'string' ? next : undefined));
  const names = useId();
  const refresh = useRefresh();
  const change = (next: string) => {
    setTyped(next);
    if (next === '') { props.onChange(inherit !== undefined ? { inherit: true } : { value: '' }); return; }
    const problem = options.check?.(next) ?? '';
    props.onChange(problem ? { incomplete: problem } : { value: next });
  };
  return (
    <div className={'st-line ' + (options.className ?? '')}>
      <input type="text" autoComplete="off" spellCheck={false} autoCapitalize="off" id={props.id} {...named(props)} {...described(props)} aria-required={props.required ? 'true' : undefined}
        placeholder={props.ghost === undefined ? options.placeholder ?? '' : String(props.ghost)} list={options.names ? names : undefined} disabled={props.disabled}
        value={typed} onChange={handled} ref={props.focusRef} onFocus={refresh} onInput={(event: FormEvent<HTMLInputElement>) => change(event.currentTarget.value)} />
      {options.names ? <Names id={names} names={options.names()} /> : null}
      {options.hint ? <span className="st-hint">{options.hint}</span> : null}
    </div>
  );
}

/** text: one line of text, with the schema's suggestions. */
export function TextControl(props: WidgetProps) {
  const known = list(props.field.schema['suggestions']);
  return <Line {...props} options={{ placeholder: text(props.field.meta['placeholder']), names: known.length ? () => known : undefined }} />;
}

function matchesGlob(path: string, glob: string): boolean {
  if (!glob) return true;
  const pattern = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('**', '\u0000').replaceAll('*', '[^/]*').replaceAll('\u0000', '.*').replaceAll('?', '[^/]');
  try {
    const whole_ = new RegExp('^' + pattern + '$');
    return whole_.test(path) || whole_.test(path.split('/').pop() ?? '');
  } catch { return true; }
}

/** file-picker: a path in the repository, or on this computer. */
export function FileControl(props: WidgetProps) {
  const { field } = props;
  const picker = record(field.meta['picker']) ?? {};
  const home = picker['base'] === 'home';
  const what = picker['kind'] === 'dir' ? 'folder' : 'file';
  return <Line {...props} options={{
    className: 'st-path',
    placeholder: text(field.meta['placeholder']) || (home ? '~/path/to/' + what : 'path/to/' + what),
    hint: home ? 'A ' + what + ' on this computer. ~/ is your home folder.' : 'A ' + what + ' in this repository, from its root.',
    names: () => [...list(field.schema['suggestions']), ...(home || picker['kind'] === 'dir' ? [] : props.suggest('files').filter((path) => matchesGlob(path, text(picker['glob']))))],
    check: (value) => (!home && (value.startsWith('/') || value.startsWith('~') || value.split('/').includes('..')) ? 'Enter a path inside this repository, from its root.' : ''),
  }} />;
}

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** credential-ref: the name of an environment variable, never the secret. */
export function CredentialControl(props: WidgetProps) {
  const { field } = props;
  return <Line {...props} options={{
    className: 'st-variable',
    placeholder: text(field.meta['placeholder']) || 'VARIABLE_NAME',
    hint: 'The name of an environment variable. Agentflow reads the secret from it and never stores it.',
    names: () => [...list(field.schema['suggestions']), ...props.suggest('variables')],
    check: (value) => (VARIABLE.test(value) ? '' : 'Enter the name of an environment variable, such as GITHUB_TOKEN. Do not paste the secret itself.'),
  }} />;
}

/** A list of short strings or whole numbers. `names` replaces the schema's suggestions. */
function Chips(props: WidgetProps & { names?: () => readonly unknown[] }) {
  const { field } = props;
  const kind = record(field.schema['items']) ?? {};
  const numeric = kind['type'] === 'integer';
  const allowed = list(kind['enum']).filter((item): item is string => typeof item === 'string');
  const known = [...list(kind['suggestions']), ...list(field.schema['suggestions'])];
  const values: readonly (string | number)[] = list(props.value).filter((item): item is string | number => (numeric ? whole(item) !== null : typeof item === 'string'));
  const [typed, setTyped] = useState('');
  const entry = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const items = useRef<HTMLUListElement>(null);
  // Where focus goes once the change is drawn: a remove button by its place, or the entry field.
  const focus = useRef<number | 'entry' | null>(null);
  useLayoutEffect(() => {
    const to = focus.current;
    if (to === null) return;
    focus.current = null;
    const buttons = items.current?.querySelectorAll<HTMLButtonElement>('.st-chip-remove');
    ((to === 'entry' ? null : buttons?.[Math.min(to, values.length - 1)]) ?? entry.current)?.focus();
  });
  const listID = useId();
  const refresh = useRefresh();
  const commit = (raw: string) => {
    const wanted = raw.trim();
    const value: string | number | null = numeric ? (wanted !== '' && Number.isSafeInteger(Number(wanted)) ? Number(wanted) : null) : wanted;
    setTyped('');
    if (value === null || value === '' || values.includes(value)) return;
    focus.current = 'entry';
    props.onChange({ value: [...values, value] });
  };
  const remove = (index: number) => {
    focus.current = index;
    props.onChange({ value: values.filter((_, at) => at !== index) });
  };
  const offered = allowed.filter((item) => !values.includes(item));
  const read = props.names ?? (known.length ? () => known : null);
  const suggests = !allowed.length && !numeric && read !== null;
  const addLabel = 'Add to ' + (props.label || 'the list');
  return (
    <div className="st-chips" role="group" {...named(props)} {...described(props)}>
      <ul className="st-chip-list" ref={items} hidden={!values.length}>
        {values.map((item, index) => (
          <li className="st-chip" key={index + ":" + item}><span>{String(item)}</span><button type="button" className="st-chip-remove" aria-label={'Remove ' + item} disabled={props.disabled} onClick={() => remove(index)}>×</button></li>
        ))}
      </ul>
      <p className="st-hint" hidden={values.length > 0}>No entries.</p>
      <div className="st-chip-add">
        {allowed.length ? (
          <select id={props.id} aria-label={addLabel} disabled={props.disabled} value="" ref={(node) => { entry.current = node; props.focusRef?.(node); }} onChange={(event) => commit(event.currentTarget.value)}>
            <option value="">{offered.length ? 'Choose a value to add' : 'Every value is in the list'}</option>
            {offered.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        ) : (
          <input type={numeric ? 'number' : 'text'} step={numeric ? 1 : undefined} autoComplete="off" spellCheck={false} placeholder={text(field.meta['placeholder']) || undefined} id={props.id} aria-label={addLabel}
            list={suggests ? listID : undefined} disabled={props.disabled} value={typed} onChange={handled} ref={(node) => { entry.current = node; props.focusRef?.(node); }} onFocus={refresh}
            onInput={(event: FormEvent<HTMLInputElement>) => setTyped(event.currentTarget.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit(event.currentTarget.value); } }} />
        )}
        <button type="button" className="button secondary small" hidden={allowed.length > 0} disabled={props.disabled} onClick={() => commit(entry.current?.value ?? '')}>Add</button>
        {/* The names offered leave out the ones in the list, also right after an add or a remove. */}
        {suggests && read ? <Names id={listID} names={read().filter((item) => !values.some((value) => value === item))} /> : null}
      </div>
    </div>
  );
}
/** chips: a list of short strings. */
export function ChipsControl(props: WidgetProps) { return <Chips {...props} />; }

/** Whether a branch picker holds a list of branches, not one. */
export const manyBranches = (field: WidgetProps['field']): boolean => record(field.meta['picker'])?.['multiple'] === true || field.schema['type'] === 'array';
/** branch-picker: one branch, or a list of branches. */
export function BranchControl(props: WidgetProps) {
  const { field } = props;
  const branches = () => [...list(field.schema['suggestions']), ...props.suggest('branches')];
  if (manyBranches(field)) return <Chips {...props} names={branches} />;
  return <Line {...props} options={{ className: 'st-branch', placeholder: text(field.meta['placeholder']) || 'Branch name', names: branches, check: (value) => (/\s/.test(value) ? 'A branch name has no spaces.' : '') }} />;
}

/** A value no control can edit. It is shown, never typed: the document editor on the Configuration page edits it. */
export function ReadonlyControl(props: WidgetProps) {
  return (
    <div className="st-readonly">
      <code id={props.id} {...described(props)}>{props.value === undefined ? 'Not set' : JSON.stringify(props.value)}</code>
      <span className="st-hint">Edit this value on the Configuration page.</span>
    </div>
  );
}
