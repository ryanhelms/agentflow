import { useCallback, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { usePart } from '../../../sdk/core';
import { mark, useMarked, useUpdate } from '../../molecules/LiveRows';
import { canon, type Field, type SuggestKind } from '../../screens/settings/model';
import { groupRoute, type SettingsApi } from '../../screens/settings/part';
import { groupsView, rowView, type GroupsView, type SwitchView } from '../../screens/settings/view';
import { Diagnostics, Said, useKeptFocus } from './use';

type Suggest = (kind: SuggestKind) => readonly string[];

/** What a drafted provider switch does, under its picker. It is labelled by its title, so as a description of the picker its whole text is read. */
function SwitchPanel({ id, view, onJump }: { id: string; view: SwitchView | null; onJump(key: string): void }) {
  return (
    <div className="st-switch" role="group" id={id} hidden={!view} aria-labelledby={view ? id + '-title' : undefined}>
      {view ? <>
        <p className="st-switch-title" id={id + '-title'}>{view.title}</p>
        {view.needs.length ? <>
          <p className="st-switch-heading">{view.heading}</p>
          <ul className="st-switch-needs">{view.needs.map((item) => <li key={item.key}><button type="button" className="st-link" onClick={() => onJump(item.key)}>{item.label}</button></li>)}</ul>
        </> : null}
        {view.removes.length ? <>
          <p className="st-switch-heading"><span className="state-mark" aria-hidden="true" />Saving removes</p>
          <ul className="st-switch-removes">{view.removes.map((item) => <li key={item}>{item}</li>)}</ul>
          <p className="st-switch-note">From the repository file, .agentflow/config.yml. Personal settings stay.</p>
        </> : null}
        {view.kept.length ? <>
          <p className="st-switch-heading">Kept</p>
          <ul className="st-switch-kept">{view.kept.map((item) => <li key={item}>{item}</li>)}</ul>
        </> : null}
      </> : null}
    </div>
  );
}

/** One setting: its description, its control, where its value comes from and what an edit does. */
function SettingsRow({ field, suggest }: { field: Field; suggest: Suggest }) {
  const settings = usePart<SettingsApi>('settings');
  const c = settings.controller;
  const widget = settings.widgetFor(field);
  const view = rowView(c, field, widget.placeholder?.(field) === true);
  const uid = useId();
  const ids = { control: uid + 'c', label: uid + 'l', about: uid + 'd', source: uid + 's', checks: uid + 'g', conflict: uid + 'x', switching: uid + 'w' };

  // The element that takes focus when the page moves focus to this setting.
  const target = useRef<HTMLElement | null>(null);
  const focusRef = useCallback((node: HTMLElement | null) => { target.current = node; }, []);
  const focus = () => target.current?.focus();
  useLayoutEffect(() => c.attach(field.key, () => target.current?.focus()), [c, field.key]);

  // A value that changed with an update from the stream is highlighted, unless the reader is editing it.
  const quiet = view.edit || view.held;
  const holder = useMarked<HTMLDivElement>(canon(view.value), () => !quiet);
  const update = useUpdate();
  // A setting that an update brought into view with a value is news as well.
  useLayoutEffect(() => { if (update.flash && !update.drawn.done && view.value !== undefined && !quiet && holder.current) mark(holder.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const described = [ids.about, ids.source, ids.checks, ...(view.picker && view.switching ? [ids.switching] : [])].join(' ');
  const { Control } = widget;
  return (
    <div className={'st-field' + (widget.wide ? ' st-wide' : '')} data-key={field.key} data-state={view.state}
      // A control whose input was never a value goes back to the saved one.
      onBlur={(event) => { if (view.held && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) c.release(field.key); }}>
      <div className="st-about">
        <label className="st-label" id={ids.label} htmlFor={ids.control}>{view.label}</label>
        <Said as="p" className="st-description" id={ids.about} text={view.description} />
        <p className="st-facts">
          <span className="tag">{view.layer}</span><span className="tag" hidden={!view.required}>Required</span><Said className="st-applies" text={view.applies} />
          <code className="st-id" title="Setting ID, as agentflow config set uses it">{view.id}</code>
        </p>
      </div>
      <div className="st-edit">
        <div className="st-control" ref={holder}>
          <Control field={field} id={ids.control} label={field.meta.label} labelledBy={ids.label} value={view.value} ghost={view.ghost} inherit={view.inheritLabel} hold={view.held}
            disabled={view.disabled} describedBy={described} invalid={view.invalid} required={view.required} suggest={suggest} focusRef={focusRef} Cell={settings.Cell}
            onChange={(next) => c.edit(c.fieldOf(field.key) ?? field, next)} />
        </div>
        <Said as="p" className="st-source" id={ids.source} text={view.source} />
        <Said as="p" className="st-cap" text={view.cap} />
        <div className="st-row-state">
          <Said className="tag st-edited" text={view.edited} />
          <button type="button" className="st-link" hidden={view.revert.hidden} aria-label={view.revert.label} onClick={() => { c.revert(field); focus(); }}>Revert</button>
          <button type="button" className="st-link" hidden={view.inherit.hidden} aria-label={view.inherit.label} onClick={() => { c.edit(c.fieldOf(field.key) ?? field, { inherit: true }); focus(); }}>{view.inherit.text}</button>
        </div>
        <div className="st-conflict" id={ids.conflict} role="group" hidden={!view.conflict} aria-label={view.conflict?.label}>
          <p>{view.conflict?.text}</p>
          <div className="st-conflict-actions">
            <button type="button" className="button secondary small" aria-label={view.conflict?.keep} onClick={() => { c.keep(field); focus(); }}>Keep my edit</button>
            <button type="button" className="button secondary small" aria-label={view.conflict?.take} onClick={() => { c.take(field); focus(); }}>Use the new value</button>
          </div>
        </div>
        <Diagnostics id={ids.checks} items={view.checks} />
        <Said as="p" className="st-dropped" text={view.dropped} />
        <SwitchPanel id={ids.switching} view={view.picker ? view.switching : null} onJump={(key) => c.jump(key)} />
      </div>
    </div>
  );
}

/** The search field and the two filters. The field keeps what the reader typed; the filter uses it without the spaces around it. */
function Tools({ view }: { view: GroupsView }) {
  const c = usePart<SettingsApi>('settings').controller;
  const { filters } = c;
  const [typed, setTyped] = useState(filters.query);
  if (typed.trim() !== filters.query) setTyped(filters.query);
  const search = useRef<HTMLInputElement>(null);
  return <>
    <form id="settings-tools" className="st-tools" role="search" aria-label="Find settings" onSubmit={(event) => event.preventDefault()}>
      <label className="st-search">Search settings<input type="search" id="settings-search" placeholder="Name, description or ID" autoComplete="off" ref={search} value={typed} onChange={() => undefined}
        onInput={(event: FormEvent<HTMLInputElement>) => { const next = event.currentTarget.value; setTyped(next); c.filter({ query: next.trim() }); }} /></label>
      <label className="st-check"><input type="checkbox" id="settings-modified" checked={filters.modified} onChange={(event) => c.filter({ modified: event.currentTarget.checked })} />Modified only</label>
      <label className="st-check"><input type="checkbox" id="settings-advanced" checked={filters.advanced} onChange={(event) => c.filter({ advanced: event.currentTarget.checked })} />Show advanced</label>
      <button id="settings-clear" className="button secondary small" type="button" hidden={!view.clearShown} onClick={() => { search.current?.focus(); c.filter({ query: '', modified: false }); }}>Clear filters</button>
    </form>
    <p className="st-summary muted"><span id="settings-summary" hidden={!view.summary}>{view.summary}</span> <button id="settings-all" className="st-link" type="button" hidden={!view.allShown} onClick={() => { location.hash = groupRoute(''); }}>Show all groups</button></p>
  </>;
}

/** The groups of the catalog: their list at the side, and one section of settings each. */
export function SettingsFields({ suggest, children }: { suggest: Suggest; children?: ReactNode }) {
  const c = usePart<SettingsApi>('settings').controller;
  const view = groupsView(c);
  const area = useRef<HTMLDivElement>(null);
  useKeptFocus(area, 'settings-title');
  // A setting another group holds was asked for: focus it once its group is drawn.
  useLayoutEffect(() => { c.arrived(); });
  return <>
    <Tools view={view} />
    <div className="st-layout" ref={area}>
      <nav id="settings-groups" className="st-nav" aria-label="Settings groups">
        {view.nav.map((item) => (
          <a key={item.id} href={groupRoute(item.id)} className={item.child ? 'st-nav-child' : undefined} aria-current={item.current ? 'true' : undefined}>
            <span className="st-nav-label">{item.label}</span><span className="st-nav-count" data-state={item.edited ? 'edited' : ''} aria-label={item.countLabel}>{item.count}</span>
          </a>
        ))}
      </nav>
      <div className="st-main">
        <div id="settings-fields" className="st-groups">
          {view.sections.map((section) => (
            <section className="panel st-group" key={section.group.id} aria-labelledby={section.titleID}>
              <div className="section-heading"><h2 id={section.titleID}>{section.group.label}</h2><Said className="tag" text={section.edited} /></div>
              <div className="st-fields">{section.fields.map((field) => <SettingsRow key={field.key} field={field} suggest={suggest} />)}</div>
            </section>
          ))}
        </div>
        <p id="settings-empty" className="muted" hidden={!view.empty.shown}>{view.empty.text}{view.empty.hidden ? <>{view.empty.hidden}<a href={groupRoute('providers')}>Choose a provider</a></> : null}</p>
        {children}
      </div>
    </div>
  </>;
}
