/**
 * The widget bench of the browser fixture (`window.AgentflowSettingsWidgets.create`): one
 * control outside the page, driven by `set` and read by `get`, as the page drives it by
 * properties. The controls are drawn as portals into the document, so the fixture may move a
 * control's element and its events still reach React.
 */
import type { ComponentType } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { list, record, text, type ControlChange, type SuggestKind, type WidgetField, type WidgetProps } from './model';

type Json = unknown;
interface Entry { readonly key: number; readonly field: WidgetField; readonly Control: ComponentType<WidgetProps>; readonly options: BenchOptions; value: Json; hold: boolean }
interface BenchOptions {
  readonly id?: string; readonly label: string; readonly labelledBy?: string;
  inherit?(): string;
  suggest(kind: SuggestKind): readonly string[];
  change(next: ControlChange): void;
}
/** What the fixture holds for one control. */
export interface BenchControl { readonly node: Node; readonly main: Node; readonly kind: string; set(value: Json): void; get(): Json; focus(): void }

const call = (value: unknown): ((...args: unknown[]) => unknown) | null => (typeof value === 'function' ? (...args) => Reflect.apply(value, undefined, args) : null);
function readOptions(value: unknown): BenchOptions {
  const raw = record(value) ?? {};
  const inherit = call(raw['inherit']), suggest = call(raw['suggest']), change = call(raw['change']);
  return {
    id: text(raw['id']) || undefined, label: text(raw['label']), labelledBy: text(raw['labelledBy']) || undefined,
    inherit: inherit ? () => text(inherit()) : undefined,
    suggest: (kind) => list(suggest?.(kind)).filter((item): item is string => typeof item === 'string'),
    change: (next) => { change?.(next); },
  };
}

/** A field as the fixture gives it. */
export function readWidgetField(value: unknown): WidgetField {
  const raw = record(value) ?? {};
  return { schema: record(raw['schema']) ?? {}, meta: record(raw['meta']) ?? {}, columns: record(raw['columns']) ?? undefined };
}

export function createBench(widgetFor: (field: WidgetField) => { readonly kind: string; readonly Control: ComponentType<WidgetProps> }, Cell: ComponentType<WidgetProps>) {
  let root: Root | null = null;
  const entries: Entry[] = [];
  const draw = () => {
    root ??= createRoot(document.createElement('div'));
    const made = root;
    flushSync(() => made.render(entries.map((entry) => createPortal(
      <entry.Control field={entry.field} id={entry.options.id} label={entry.options.label} labelledBy={entry.options.labelledBy} value={entry.value} hold={entry.hold}
        inherit={entry.options.inherit?.()} suggest={entry.options.suggest} Cell={Cell}
        onChange={(next) => {
          if ('incomplete' in next) entry.hold = true;
          else { entry.hold = false; entry.value = 'value' in next ? next.value : undefined; }
          entry.options.change(next);
          draw();
        }} />, document.body, String(entry.key)))));
  };
  return function create(field: unknown, options: unknown): BenchControl {
    const shaped = readWidgetField(field);
    const { kind, Control } = widgetFor(shaped);
    const entry: Entry = { key: entries.length, field: shaped, Control, options: readOptions(options), value: undefined, hold: false };
    entries.push(entry);
    draw();
    // What the control drew last: an element, or text for a control that draws only that.
    const node = document.body.lastChild;
    if (!node) throw new Error('the control was not drawn');
    const main = () => (entry.options.id ? document.getElementById(entry.options.id) : null) ?? node;
    return {
      node, kind, get main() { return main(); },
      set(value) { entry.value = value; entry.hold = false; draw(); },
      get: () => (entry.hold ? undefined : entry.value),
      focus() { const target = main(); if (target instanceof HTMLElement) target.focus(); },
    };
  };
}
