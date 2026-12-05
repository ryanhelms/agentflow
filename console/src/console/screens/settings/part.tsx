/**
 * Console part "settings": the Settings screen's controller, its commands and its controls. A
 * control is chosen by the kind a field's metadata names from the `console.settings.widget`
 * seam, so a plugin adds a kind of control by registering it; the page has no list to edit.
 */
import type { ComponentType } from 'react';
import { command, definePart, seam, t, type PartContext } from '../../../sdk/core';
import type { HostApi } from '../../host';
import { announce } from '../../live/announce';
import { BranchControl, ChipsControl, CredentialControl, DurationControl, FileControl, manyBranches, ProviderControl, ReadonlyControl, SelectControl, StepperControl, TextControl, ToggleControl } from '../../molecules/settings/controls';
import { ListControl, MapControl } from '../../molecules/settings/TableControl';
import { addNavigationGuard, settingsGuard } from '../../navigation/guard';
import { createBench, readWidgetField } from './bench';
import { SettingsController } from './controller';
import {
  canon, changeSet, derive, durationShort, durationText, kindOf, matches, matchPath, readCatalog, readPreview, readState, readValue, seconds, segments, show,
  type WidgetField, type WidgetProps,
} from './model';

/** One kind of control. */
export interface SettingsWidget {
  /** The kind, as FieldMeta.widget names it (internal/config/field_meta.go). */
  kind: string;
  Control: ComponentType<WidgetProps>;
  /** The control needs the full width of the page: it goes below the description. */
  wide?: boolean;
  /** Whether the control shows an inherited value as a placeholder, not as its own value. */
  placeholder?(field: WidgetField): boolean;
}

export const settingsWidgetSeam = seam<SettingsWidget>('console.settings.widget', {
  title: 'Settings control', seam: 'contribution', desc: 'Add a kind of control to the Settings page. A catalog field asks for it by its widget kind.',
  fields: { kind: t.string, wide: t.opt(t.boolean) }, example: { kind: 'colour' },
});

const always = () => true;
const BUILT_IN: SettingsWidget[] = [
  { kind: 'toggle', Control: ToggleControl },
  { kind: 'select', Control: SelectControl, placeholder: always },
  { kind: 'provider-picker', Control: ProviderControl, placeholder: always },
  { kind: 'stepper', Control: StepperControl, placeholder: always },
  { kind: 'duration', Control: DurationControl, placeholder: always },
  { kind: 'text', Control: TextControl, placeholder: always },
  { kind: 'file-picker', Control: FileControl, placeholder: always },
  { kind: 'credential-ref', Control: CredentialControl, placeholder: always },
  { kind: 'chips', Control: ChipsControl },
  { kind: 'branch-picker', Control: BranchControl, placeholder: (field) => !manyBranches(field) },
  { kind: 'kv-table', Control: MapControl, wide: true },
  { kind: 'list', Control: ListControl, wide: true },
  { kind: 'readonly', Control: ReadonlyControl },
];
const READONLY: SettingsWidget = { kind: 'readonly', Control: ReadonlyControl };

/** The address of a settings group: Providers and Autonomy keep their own. */
export const groupRoute = (group: string): string => (group === 'providers' || group === 'autonomy' ? '#' + group
  : group.startsWith('providers.') ? '#providers?role=' + encodeURIComponent(group.slice(10)) : '#settings' + (group ? '?group=' + encodeURIComponent(group) : ''));

function setup(ctx: PartContext) {
  const { port } = ctx;
  const host = ctx.use<HostApi>('daemon');
  BUILT_IN.forEach((widget) => port.contribute(settingsWidgetSeam, widget.kind, widget));
  const widgets = (): Map<string, SettingsWidget> => new Map(port.contributions(settingsWidgetSeam).map((c) => [c.item.kind, c.item]));
  /** The control of a field: the kind its metadata names when one is registered, else the kind its schema implies. */
  const widgetFor = (field: WidgetField): SettingsWidget => {
    const known = widgets();
    return known.get(kindOf(field, (kind) => known.has(kind))) ?? READONLY;
  };
  /** A table cell's control, chosen by the cell's own schema. */
  const Cell = (props: WidgetProps) => { const { Control } = widgetFor(props.field); return <Control {...props} />; };

  const controller = new SettingsController({
    request: (path, body) => host.request(path, body),
    announce,
    storageKey: 'agentflow.settings:' + new URL('../', location.href).pathname,
    focus: (id) => document.getElementById(id)?.focus({ preventScroll: true }),
    go: (group) => { location.hash = groupRoute(group); },
  });
  // A navigation sent to this tab waits for a save, and does not leave the worktree with a draft the browser could not store.
  addNavigationGuard(settingsGuard(() => ({ saveInProgress: controller.busy, hasUnsavedDrafts: !controller.stored })));

  // The browser fixture reads the model's readers and drives single controls through these.
  Object.assign(globalThis, {
    AgentflowSettings: { readCatalog, readState, readPreview, readValue, changeSet, matches, show, segments, matchPath, canon },
    AgentflowSettingsWidgets: {
      create: createBench(widgetFor, Cell), derive, seconds, durationText, durationShort,
      kindOf: (field: unknown) => widgetFor(readWidgetField(field)).kind,
      get kinds() { return [...widgets().keys()]; },
    },
  });

  const api = ctx.commands({
    review: command<Record<string, never>, void>({
      title: 'Review the settings draft', desc: 'Check the unsaved changes once more and open the review.', fields: {},
      run() { controller.review(); },
    }),
    save: command<Record<string, never>, void>({
      title: 'Save the reviewed settings', desc: 'Ask the daemon to save the draft, or confirm the save it asked about. An undo under review is confirmed the same way.', fields: {},
      async run() { await controller.submit(); },
    }),
    undo: command<{ skipConflicts?: boolean }, void>({
      title: 'Undo the last settings save', desc: 'Put back what the last save changed, or redo a save that was undone. With skipConflicts, leave out the settings that changed since.',
      fields: { skipConflicts: t.opt(t.boolean) },
      async run({ skipConflicts }) { await controller.undo(skipConflicts === true); },
    }),
    discard: command<Record<string, never>, void>({
      title: 'Discard the settings draft', desc: 'Drop every unsaved change, after the reader confirms.', fields: {},
      run() { controller.discard(); },
    }),
  });
  return { controller, widgets, widgetFor, Cell, ...api };
}

export type SettingsApi = ReturnType<typeof setup>;

export const settingsPart = definePart<SettingsApi>({
  id: 'settings',
  title: 'Settings',
  version: '0.1.0',
  desc: 'The Settings page: one draft of edits, checked as they are made and saved together after a review. Its controls are a seam.',
  requires: ['daemon'],
  seams: [settingsWidgetSeam],
  setup,
});
