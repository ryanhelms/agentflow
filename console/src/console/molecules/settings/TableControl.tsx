import { useId, useLayoutEffect, useRef, type FormEvent } from 'react';
import { derive, list, record, same, text, type ControlChange, type WidgetProps } from '../../screens/settings/model';
import { ReadonlyControl, useFollowed } from './controls';

/**
 * kv-table and list (docs/design/ui/settings.md, "Controls"): rows of cell controls with their
 * row actions. A map has a key per row; a list keeps its order. Each cell is drawn by the
 * control its own schema implies, through `Cell`.
 */

type Json = unknown;
type Raw = Readonly<Record<string, unknown>>;
const handled = (): void => undefined;

/** A property path: "." separates, "\." is a dot inside a key (the FieldPath grammar of internal/config/field_path.go). */
function pathOf(key: string): string[] {
  const out: string[] = [];
  let current = '';
  for (let at = 0; at < key.length; at++) {
    if (key[at] === '\\' && at + 1 < key.length) current += key[++at];
    else if (key[at] === '.') { out.push(current); current = ''; }
    else current += key[at];
  }
  out.push(current);
  return out;
}
function readPath(value: Json, path: readonly string[]): Json {
  let at = value;
  for (const key of path) at = record(at)?.[key];
  return at === null ? undefined : at;
}
/** The row with `value` at `path`, as a new object. */
function withPath(row: Raw, path: readonly string[], value: Json): Raw {
  const [head, ...rest] = path;
  if (head === undefined) return row;
  return { ...row, [head]: rest.length ? withPath(record(row[head]) ?? {}, rest, value) : value };
}

interface Column { readonly key: string; readonly path: readonly string[] | null; readonly schema: Raw; readonly meta: Raw; readonly label: string; readonly order: number }
/**
 * The columns of a row object, in metadata order. Column keys are property paths, so a nested
 * property ("native.channel_id") is a column of its own. Without column metadata every property
 * is a column.
 */
function columnsOf(schema: Raw | null, columns: Raw | undefined): Column[] {
  const named = Object.keys(columns ?? {});
  const keys = named.length ? named : Object.keys(record(schema?.['properties']) ?? {});
  return keys.map((key): Column => {
    const path = pathOf(key);
    let node: Raw | null = schema;
    for (const part of path) node = record(record(node?.['properties'])?.[part]);
    const meta = record(columns?.[key]) ?? {};
    const order = meta['order'];
    return { key, path, schema: node ?? { type: 'string' }, meta, label: text(meta['label']) || key, order: typeof order === 'number' && Number.isFinite(order) ? order : 0 };
  }).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

/** One row as the reader edits it. A held cell's input is not a value yet. */
interface Row { readonly uid: number; readonly key: string; readonly cells: readonly Json[]; readonly held: readonly boolean[] }
let serial = 0;

interface Shape {
  readonly keyed: boolean;
  /** The parts of a row: the columns, or the one value of a map of plain values. */
  readonly parts: readonly Column[];
  readonly single: boolean;
  readonly addLabel: string;
  rowName(key: string, index: number): string;
}

function Table(props: WidgetProps & { shape: Shape }) {
  const { shape, field, Cell } = props;
  const { keyed, parts, single } = shape;
  const build = (value: Json): Row[] => {
    const row = (key: string, item: Json): Row => ({ uid: ++serial, key, cells: parts.map((part) => (part.path === null ? item : readPath(item, part.path))), held: parts.map(() => false) });
    return keyed ? Object.entries(record(value) ?? {}).map(([key, item]) => row(key, item)) : list(value).map((item) => row('', item));
  };
  const problem = (rows: readonly Row[]): string => {
    if (!keyed) return '';
    const keys = rows.map((row) => row.key.trim());
    if (keys.some((key) => !key)) return 'Give every row a key.';
    const twice = keys.find((key, index) => keys.indexOf(key) !== index);
    return twice ? 'The key ' + twice + ' is used twice.' : '';
  };
  const read = (rows: readonly Row[]): Json => {
    if (problem(rows)) return undefined;
    const values = rows.map((row): Json => {
      if (single) return row.cells[0];
      let item: Raw = {};
      parts.forEach((part, index) => {
        const value = row.cells[index];
        // An empty optional property is left out of the row, not saved as empty.
        const blank = value === undefined || value === '' || (typeof value === 'object' && value !== null && !Object.keys(value).length);
        if (!blank && part.path) item = withPath(item, part.path, value);
      });
      return item;
    });
    return keyed ? Object.fromEntries(rows.map((row, index) => [row.key.trim(), values[index]])) : values;
  };
  const wanted = (value: Json): Json => (keyed ? record(value) ?? {} : list(value));
  const [rows, setRows] = useFollowed(props.value, props.hold === true, build, (state, value) => !problem(state) && same(read(state), wanted(value)));
  // The rows as the last handler left them: two edits can arrive before the first is drawn.
  const latest = useRef(rows);
  latest.current = rows;

  const report = (next: Row[]) => {
    latest.current = next;
    setRows(next);
    const why = problem(next);
    let change: ControlChange;
    if (why) change = { incomplete: why };
    else if (single && keyed && next.some((row) => row.cells[0] === undefined)) change = { incomplete: 'Give every row a value.' };
    else change = { value: read(next) };
    props.onChange(change);
  };
  const patch = (uid: number, change: (row: Row) => Row) => report(latest.current.map((row) => (row.uid === uid ? change(row) : row)));

  // Where focus goes once a row action is drawn.
  const nodes = useRef(new Map<number, HTMLTableRowElement>());
  const firsts = useRef(new Map<number, HTMLElement>());
  const more = useRef<HTMLButtonElement | null>(null);
  const focus = useRef<{ uid: number; to: 'first' | 'up' | 'down' | 'remove' } | 'more' | null>(null);
  useLayoutEffect(() => {
    const to = focus.current;
    if (to === null) return;
    focus.current = null;
    if (to === 'more') { more.current?.focus(); return; }
    const node = nodes.current.get(to.uid);
    if (to.to === 'first') { (node?.querySelector<HTMLElement>('.st-key input') ?? firsts.current.get(to.uid))?.focus(); return; }
    const buttons = [...(node?.querySelectorAll<HTMLButtonElement>('.st-row-tools button') ?? [])];
    const wantedButton = keyed ? buttons[0] : buttons[to.to === 'up' ? 0 : to.to === 'down' ? 1 : 2];
    (wantedButton && !wantedButton.disabled ? wantedButton : buttons[buttons.length - 1])?.focus();
  });

  const add = () => {
    const row: Row = { uid: ++serial, key: '', cells: parts.map(() => undefined), held: parts.map(() => false) };
    focus.current = { uid: row.uid, to: 'first' };
    report([...latest.current, row]);
  };
  const remove = (uid: number) => {
    const at = latest.current.findIndex((row) => row.uid === uid);
    const next = latest.current.filter((row) => row.uid !== uid);
    const after = next[Math.min(at, next.length - 1)];
    focus.current = after ? { uid: after.uid, to: 'remove' } : 'more';
    report(next);
  };
  const swap = (uid: number, by: -1 | 1) => {
    const next = [...latest.current];
    const at = next.findIndex((row) => row.uid === uid), to = at + by;
    const a = next[at], b = next[to];
    if (!a || !b) return;
    next[at] = b; next[to] = a;
    focus.current = { uid, to: by < 0 ? 'up' : 'down' };
    report(next);
  };

  const keyNames = list(field.schema['key_suggestions']).filter((item): item is string => typeof item === 'string');
  const namesID = useId();
  return (
    <div className={'st-table-wrap' + (!single && parts.length > 3 ? ' st-stacked' : '')} role="group" aria-labelledby={props.labelledBy} aria-label={props.labelledBy ? undefined : props.label || 'Value'}
      aria-describedby={props.describedBy || undefined} aria-invalid={props.invalid ? 'true' : undefined}>
      <table className="st-table" hidden={!rows.length}>
        <thead>
          <tr>
            {keyed ? <th scope="col">Key</th> : null}
            {parts.map((part) => <th scope="col" key={part.key} title={text(part.meta['description']) || undefined}>{part.label}</th>)}
            <th scope="col"><span className="sr-only">Row actions</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const title = shape.rowName(keyed ? row.key.trim() : '', index);
            return (
              <tr key={row.uid} ref={(node) => { if (node) nodes.current.set(row.uid, node); else nodes.current.delete(row.uid); }}>
                {keyed ? (
                  <td className="st-key" data-label="Key">
                    <input type="text" autoComplete="off" spellCheck={false} aria-label="Key" list={keyNames.length ? namesID + row.uid : undefined} disabled={props.disabled} value={row.key} onChange={handled}
                      onInput={(event: FormEvent<HTMLInputElement>) => { const key = event.currentTarget.value; patch(row.uid, (old) => ({ ...old, key })); }} />
                    {keyNames.length ? <datalist id={namesID + row.uid}>{keyNames.filter((item) => !rows.some((other) => other !== row && other.key === item)).map((item) => <option key={item} value={item} />)}</datalist> : null}
                  </td>
                ) : null}
                {parts.map((part, at) => (
                  <td key={part.key} data-label={part.label}>
                    <Cell field={{ schema: part.schema, meta: part.meta }} label={part.label + ', ' + title} value={row.cells[at]} hold={row.held[at] === true} disabled={props.disabled}
                      suggest={props.suggest} Cell={Cell} focusRef={at === 0 ? (node) => { if (node) firsts.current.set(row.uid, node); else firsts.current.delete(row.uid); } : undefined}
                      onChange={(next) => patch(row.uid, (old) => ({
                        ...old,
                        cells: old.cells.map((cell, i) => (i === at ? ('value' in next ? next.value : undefined) : cell)),
                        held: old.held.map((held, i) => (i === at ? 'incomplete' in next : held)),
                      }))} />
                  </td>
                ))}
                <td className="st-row-tools">
                  {keyed ? null : <button type="button" className="st-step" aria-label={'Move ' + title + ' up'} disabled={props.disabled || index === 0} onClick={() => swap(row.uid, -1)}>↑</button>}
                  {keyed ? null : <button type="button" className="st-step" aria-label={'Move ' + title + ' down'} disabled={props.disabled || index === rows.length - 1} onClick={() => swap(row.uid, 1)}>↓</button>}
                  <button type="button" className="button secondary small" aria-label={'Remove ' + title} disabled={props.disabled} onClick={() => remove(row.uid)}>Remove</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="st-hint" hidden={rows.length > 0}>{keyed ? 'No entries.' : 'No items.'}</p>
      <button type="button" className="button secondary small" disabled={props.disabled} ref={(node) => { more.current = node; props.focusRef?.(node); }} onClick={add}>{shape.addLabel}</button>
    </div>
  );
}

/** kv-table: a map from a key to a value or a small object. */
export function MapControl(props: WidgetProps) {
  const value = record(props.field.schema['additional_properties']) ?? { type: 'string' };
  const columns = value['type'] === 'object' && record(value['properties']) ? columnsOf(value, props.field.columns) : [];
  if (derive(value) === 'readonly' && !columns.length) return <ReadonlyControl {...props} />;
  const parts: Column[] = columns.length ? columns : [{ key: '', path: null, schema: value, meta: {}, label: 'Value', order: 0 }];
  return <Table {...props} shape={{ keyed: true, parts, single: !columns.length, addLabel: 'Add entry', rowName: (key, index) => key || 'row ' + (index + 1) }} />;
}

/** list: an ordered list of objects, one row each. */
export function ListControl(props: WidgetProps) {
  const columns = columnsOf(record(props.field.schema['items']), props.field.columns);
  if (!columns.length) return <ReadonlyControl {...props} />;
  return <Table {...props} shape={{ keyed: false, parts: columns, single: false, addLabel: 'Add item', rowName: (_, index) => 'item ' + (index + 1) }} />;
}
