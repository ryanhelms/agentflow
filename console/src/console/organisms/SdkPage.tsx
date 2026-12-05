import { useState, type ReactNode } from 'react';
import { shapeSchema, useCatalog, useParts, usePart, useSdk, useStore, describeType, type CatalogEvent, type FieldSpec } from '../../sdk/core';
import { TEMPLATES, typeOf, type CreatorApi, type Draft } from '../../sdk/creator';
import type { StoreApi } from '../../sdk/store';
import type { StreamApi } from '../../sdk/stream';
import { Code, Flag, Glyph, IconButton, ListRow, OptionSelect, SegSwitch, Section, Toggle, type UiApi } from '../../sdk/ui';
import { Button, Input } from '@agentflow/design-components/atoms';
import { Note } from '../molecules';
import type { ConsoleApi } from '../part';
import { ConnectionsTab, PackagesTab, ScreenEventsTab } from './SdkReach';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

const fieldsLine = (fs: Record<string, FieldSpec> | undefined) => Object.entries(fs || {}).map(([k, f]) => `${k}${f.required ? '' : '?'}: ${describeType(f)}`).join(', ') || 'no fields';

/* ── parts: what is loaded, what needs what, on and off ── */
function PartsTab() {
  const sdk = useSdk(), ui = usePart<UiApi>('ui');
  const parts = useParts();
  const ro = useStore(usePart<ConsoleApi>('console').store, (s) => s.ro);
  return (
    <div className="rows">
      <Note>The console is the SDK core plus these parts. Each part announces its events, commands and seams. Turn one off and what it added leaves at once; parts that need it stop too.</Note>
      <table className="tbl sdkparts">
        <thead><tr><th>Part</th><th>Needs</th><th className="opt">Needed by</th><th className="opt">Contract</th><th /></tr></thead>
        <tbody>
          {parts.map((p) => (
            <tr key={p.id} data-part={p.id}>
              <td><div className="nm mono">{p.id}</div><div className="su">{p.desc}</div></td>
              <td className="mono">{p.requires.join(', ') || 'nothing'}</td>
              <td className="mono opt">{p.neededBy.join(', ') || 'nothing'}</td>
              <td className="opt su">{plural(p.events,'event')}, {plural(p.commands,'command')}, {plural(p.seams,'seam')}</td>
              <td className="act">
                <Flag tone={p.state === 'started' ? 'ok' : p.state === 'stopped' ? 'neutral' : 'bad'} title={p.reason}>{p.state}</Flag>
                {p.fixed ? <span className="su" data-tip="The console cannot run without it">fixed</span> : (
                  <Toggle label={`Turn ${p.id} on or off`} checked={p.state === 'started'} disabled={ro}
                    onChange={(on) => { const out = on ? sdk.startPart(p.id) : sdk.stopPart(p.id); if (!out.ok) ui.toast({ text: out.reason || 'Not possible.' }); }} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── contracts: the catalog, "get types", JSON Schema ── */
function ContractsTab() {
  const cat = useCatalog(), sdk = useSdk(), ui = usePart<UiApi>('ui');
  const [kind, setKind] = useState<'events' | 'commands' | 'seams'>('events');
  const [owner, setOwner] = useState('all');
  const [open, setOpen] = useState<string | null>(null);
  const owners = cat.allOwners().map((o) => o.owner).sort();
  const pick = <T extends { owner: string }>(l: T[]) => (owner === 'all' ? l : l.filter((x) => x.owner === owner));
  const types = owner === 'all' ? null : sdk.types(owner);
  const row = (key: string, name: string, own: string, title: string, tags: ReactNode, fields: Record<string, FieldSpec> | undefined, extra?: ReactNode) => (
    <div key={key} className="crow" data-entry={name}>
      <ListRow lead={<span className="mono nm">{name}</span>} actions={<>{tags}<IconButton small icon={open === key ? 'minus' : 'code'} label={'JSON Schema of ' + name} onClick={() => setOpen(open === key ? null : key)} /></>}>
        <span>{title}</span><span className="su">  {own}. {fieldsLine(fields)}</span>{extra}
      </ListRow>
      {open === key ? (
        <div className="schema">
          <Code block>{JSON.stringify(shapeSchema(fields || {}), null, 2)}</Code>
          <IconButton small icon="copy" label="Copy the schema" onClick={() => ui.copy({ text: JSON.stringify(shapeSchema(fields || {}), null, 2), what: 'Schema' })} />
        </div>
      ) : null}
    </div>
  );
  const evTags = (e: CatalogEvent) => <>
    <Flag tone={e.visibility === 'public' ? 'info' : 'neutral'}>{e.visibility}</Flag>
    <Flag>{e.delivery}</Flag>
    {cat.lastSeen(e.type) ? <span className="su mono">{cat.lastSeen(e.type)!.count} seen</span> : null}
  </>;
  return (
    <div className="contracts">
      <div className="bar">
        <SegSwitch label="Contract entries" value={kind} onChange={setKind} options={[
          { value: 'events', label: `Events ${cat.events().length}` }, { value: 'commands', label: `Commands ${cat.commands().length}` }, { value: 'seams', label: `Seams ${cat.seams().length}` }]} />
        <OptionSelect small fit label="Owner" value={owner} onChange={setOwner} options={[{ v: 'all', l: 'Every owner' }, ...owners.map((o) => ({ v: o, l: o }))]} />
        <span className="grow" />
        {types ? <Button size="sm" onClick={() => ui.copy({ text: JSON.stringify(types, null, 2), what: 'Types' })}><Glyph name="copy" size={12} />Copy GetTypes() of {owner}</Button> : <span className="su">Pick an owner to read its GetTypes().</span>}
      </div>
      <div className="clist">
        {kind === 'events' ? pick(cat.events()).map((e) => row('e' + e.type, e.type, e.owner, e.title, evTags(e), e.fields,
          cat.subscribersOf(e.type).length ? <span className="su">  Heard by {cat.subscribersOf(e.type).join(', ')}.</span> : null)) : null}
        {kind === 'commands' ? pick(cat.commands()).map((c) => row('c' + c.name, c.name, c.owner, c.title,
          <>{c.write ? <Flag tone="warn">writes</Flag> : <Flag>reads</Flag>}{c.cli ? <span className="su mono" data-tip={'MCP: ' + (c.mcp || 'none')}>{c.cli}</span> : null}</>, c.fields)) : null}
        {kind === 'seams' ? pick(cat.seams()).map((s) => row('s' + s.id, s.id, s.owner, s.title,
          <><Flag>{s.seam}</Flag><Flag tone={s.stability === 'stable' ? 'ok' : 'warn'}>{s.stability}</Flag></>, s.fields,
          <span className="su">  Filled by {cat.implementersOf(s.id).join(', ') || 'nobody yet'}.</span>)) : null}
      </div>
    </div>
  );
}

/* ── queues, dead letters, consumers and their place in the store ── */
function QueuesTab() {
  const sdk = useSdk();
  useStore(usePart<StreamApi>('stream').store, (s) => s.last);
  const st = sdk.has('store') ? sdk.use<StoreApi>('store') : null;
  const qs = st ? st.queues() : [];
  const cursors = st ? st.log.cursors_() : [];
  return (
    <div className="qgrid">
      <Section title="Job queues" right={<span className="su">Point-to-point. Retried 3 times, then dead.</span>}>
        {qs.length ? qs.map((q) => (
          <div key={q.name} className="qbox" data-queue={q.name}>
            <ListRow lead={<span className="mono nm">{q.name}</span>} actions={<>{q.worker ? <Flag tone="ok">worker</Flag> : <Flag tone="warn">no worker</Flag>}<span className="su">{q.waiting} waiting, {q.dead} dead</span></>}>
              <span className="su">{q.jobs.length} job{q.jobs.length === 1 ? '' : 's'}</span>
            </ListRow>
            {q.jobs.slice().reverse().slice(0, 8).map((j) => (
              <ListRow key={j.id} lead={<Flag tone={j.state === 'done' ? 'ok' : j.state === 'dead' ? 'bad' : 'info'}>{j.state}</Flag>}
                actions={j.state === 'dead' ? <Button size="sm" onClick={() => st!.retry(q.name, j.id)}>Retry</Button> : null}>
                <span className="mono">{JSON.stringify(j.body).slice(0, 60)}</span><span className="su">  attempt {j.attempts}{j.note ? `, ${j.note}` : ''}</span>
              </ListRow>
            ))}
          </div>
        )) : <div className="empty-line">No queue yet. Report an unknown CI step to fill the learning queue.</div>}
      </Section>
      <Section title="Message store" right={<span className="su">{st ? `${st.log.size()} stored, newest ${st.log.head()}` : 'off: live delivery only'}</span>}>
        {cursors.length ? cursors.map((c) => (
          <ListRow key={c.consumer} lead={<span className="mono nm">{c.consumer}</span>}><span className="su">at {c.seq}, {c.behind} behind</span></ListRow>
        )) : <div className="empty-line">No durable consumer has a cursor yet.</div>}
        <ListHeadless />
        {sdk.bus.consumers().map((c) => (
          <ListRow key={c.consumer + c.owner} lead={<Flag tone={c.paused ? 'warn' : 'ok'}>{c.paused ? 'paused' : 'live'}</Flag>}>
            <span className="mono">{c.consumer}</span><span className="su">  {c.owner}, {c.patterns.join(' ')}{c.durable ? ', durable' : ''}</span>
          </ListRow>
        ))}
      </Section>
      <Section title="Dead letters and refusals">
        {[...sdk.bus.letters().map((l) => ({ k: 'l' + l.event.id + l.consumer, tone: 'bad' as const, a: l.event.type, b: `${l.consumer}: ${l.reason}` })),
          ...sdk.bus.refused().map((r, i) => ({ k: 'r' + i, tone: 'warn' as const, a: r.event.type, b: `refused for ${r.owner}: ${r.reason}` }))].slice(-12).map((x) => (
          <ListRow key={x.k} lead={<Flag tone={x.tone}>{x.tone === 'bad' ? 'dead letter' : 'refused'}</Flag>}><span className="mono">{x.a}</span><span className="su">  {x.b}</span></ListRow>
        ))}
        {!sdk.bus.letters().length && !sdk.bus.refused().length ? <div className="empty-line">Nothing was refused and no handler failed.</div> : null}
      </Section>
    </div>
  );
}

function ListHeadless() { return <div className="sub-eyebrow">Subscribers</div>; }

/* ── the sdk-plugin-creator ── */
function CreatorTab() {
  const cr = usePart<CreatorApi>('creator'), ui = usePart<UiApi>('ui');
  const s = useStore(cr.store);
  const d = s.draft;
  const ps = cr.problems();
  const rt = cr.runtime();
  const run = rt ? rt.get() : null;
  useStore(usePart<StreamApi>('stream').store, (x) => x.last);
  const set = (p: Partial<Draft>) => cr.edit({ draft: p });
  const bad = (w: string) => ps.find((p) => p.where === w || p.where.startsWith(w + '.'));
  const [view, setView] = useState<'source' | 'manifest'>('source');
  const text = view === 'source' ? cr.source() : JSON.stringify(cr.manifest(), null, 2);
  return (
    <div className="creator">
      <div className="cform">
        <div className="bar">
          <span className="su">Start from</span>
          {TEMPLATES.map((tp) => <Button key={tp.id} size="sm" data-tip={tp.desc} onClick={() => cr.template({ id: tp.id })}>{tp.name}</Button>)}
        </div>
        <Section title="Plugin">
          <label className="cf"><span>Name</span><Input value={d.id} aria-label="Plugin name" aria-invalid={!!bad('id')} onChange={(e) => set({ id: e.target.value })} /></label>
          {bad('id') ? <p className="ferr">{bad('id')!.msg}</p> : <p className="fh">Its events are announced under <span className="mono">plugin.{d.id}.</span></p>}
          <label className="cf"><span>Title</span><Input value={d.title} aria-label="Title" onChange={(e) => set({ title: e.target.value })} /></label>
          <label className="cf"><span>Description</span><Input value={d.desc} aria-label="Description" onChange={(e) => set({ desc: e.target.value })} /></label>
          <div className="cf"><span>Kind</span><SegSwitch label="Kind" value={d.kind} onChange={(v) => set({ kind: v })} options={[{ value: 'code', label: 'Code' }, { value: 'process', label: 'Process' }, { value: 'declarative', label: 'Declarative' }]} /></div>
          {bad('kind') ? <p className="ferr">{bad('kind')!.msg}</p> : null}
        </Section>
        <Section title="Events it announces" right={<IconButton small icon="plus" label="Add an event" onClick={() => set({ events: [...d.events, { name: 'thing.happened', fields: 'text:string' }] })} />}>
          {d.events.map((e, i) => (
            <div key={i} className="crow2">
              <span className="mono su">plugin.{d.id}.</span>
              <Input value={e.name} aria-label={`Event ${i + 1} name`} onChange={(x) => set({ events: d.events.map((y, j) => (j === i ? { ...y, name: x.target.value } : y)) })} />
              <Input value={e.fields} aria-label={`Event ${i + 1} fields`} placeholder="name:type, other:number?" onChange={(x) => set({ events: d.events.map((y, j) => (j === i ? { ...y, fields: x.target.value } : y)) })} />
              <IconButton small icon="x" label={`Remove event ${e.name}`} onClick={() => set({ events: d.events.filter((_, j) => j !== i) })} />
              {bad(`events.${i}`) ? <p className="ferr">{bad(`events.${i}`)!.msg}</p> : null}
            </div>
          ))}
          {!d.events.length ? <p className="fh">None. A plugin may only listen and add to seams.</p> : null}
          {bad('events') && !bad('events.0') ? <p className="ferr">{bad('events')!.msg}</p> : null}
        </Section>
        <Section title="Events it listens to" right={<IconButton small icon="plus" label="Add a pattern" onClick={() => set({ listens: [...d.listens, 'gh.pr.*'] })} />}>
          {d.listens.map((p, i) => (
            <div key={i} className="crow2">
              <Input value={p} aria-label={`Pattern ${i + 1}`} onChange={(x) => set({ listens: d.listens.map((y, j) => (j === i ? x.target.value : y)) })} />
              <IconButton small icon="x" label={`Remove pattern ${p}`} onClick={() => set({ listens: d.listens.filter((_, j) => j !== i) })} />
              {bad(`listens.${i}`) ? <p className="ferr">{bad(`listens.${i}`)!.msg}</p> : null}
            </div>
          ))}
          <p className="fh">The catalog lets it listen only to what is listed here, and only to public events.</p>
        </Section>
        <Section title="Seams it plugs into">
          <label className="cf"><span>Diagram lens</span><Input value={d.lens} placeholder="none" aria-label="Lens name" onChange={(e) => set({ lens: e.target.value })} /></label>
          <div className="cf"><span>Bottom panel</span><Toggle label="Add a bottom panel" checked={d.panel} onChange={(on) => set({ panel: on })} /></div>
        </Section>
      </div>
      <div className="cout">
        <div className="bar">
          <SegSwitch label="Generated file" value={view} onChange={setView} options={[{ value: 'source', label: 'plugin.ts' }, { value: 'manifest', label: 'manifest.json' }]} />
          <IconButton small icon="copy" label="Copy" onClick={() => ui.copy({ text, what: view === 'source' ? 'Source' : 'Manifest' })} />
          <span className="grow" />
          {ps.length ? <Flag tone="bad">{ps.length} problem{ps.length > 1 ? 's' : ''}</Flag> : <Flag tone="ok">Contract checks pass</Flag>}
        </div>
        <Code block>{text}</Code>
        <div className="bar">
          {s.tried ? <Button size="sm" onClick={() => cr.stopTrying()}><Glyph name="stop" size={12} />Stop trying</Button>
            : <Button size="sm" disabled={!!ps.length} onClick={() => cr.try()}><Glyph name="play" size={12} />Try it here</Button>}
          <Button size="sm" variant="primary" disabled={!!ps.length} onClick={() => cr.publish()}><Glyph name="up2" size={12} />Publish to the listing</Button>
          <span className="su">{s.published.length ? `Published: ${s.published.join(', ')}.` : 'In the product, publishing opens a pull request on the marketplace repository.'}</span>
        </div>
        {s.tried && run ? (
          <div className="trybox">
            <div className="sub-eyebrow">Running as plugin:{s.tried}. Sent {run.sent}, received {run.received.length}.</div>
            {d.events.map((e) => <Button key={e.name} size="sm" onClick={() => cr.send({ name: e.name })}>Send {typeOf(d, e.name)}</Button>)}
            {run.received.slice(0, 4).map((r, i) => <ListRow key={i} lead={<Flag>{r.source}</Flag>}><span className="mono">{r.type}</span></ListRow>)}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The SDK, seen from inside: parts, contracts, queues, connections, screen events, packages and the plugin creator. */
export function SdkPage() {
  const con = usePart<ConsoleApi>('console');
  const tab = useStore(con.store, (s) => s.sdkTab);
  const sdk = useSdk();
  useParts();
  const tabs = [{ value: 'parts', label: 'Parts' }, { value: 'contracts', label: 'Contracts' }, { value: 'queues', label: 'Queues and store' }, ...(sdk.has('gateway') ? [{ value: 'connections', label: 'Connections' }, { value: 'screen', label: 'Screen events' }] : []), { value: 'packages', label: 'Packages' }, ...(sdk.has('creator') ? [{ value: 'creator', label: 'Plugin creator' }] : [])];
  const cur = tabs.some((x) => x.value === tab) ? tab : 'parts';
  return (
    <div className="pg">
      <div className="ph">
        <h1 tabIndex={-1}>SDK</h1>
        <SegSwitch label="SDK section" value={cur} onChange={(v) => con.put({ sdkTab: v })} options={tabs} />
        <span className="su">@agentflow/sdk {sdk.parts().length} parts. Eventing, typed contracts, replay and queues are in the core.</span>
      </div>
      <div className="pb">
        {cur === 'parts' ? <PartsTab /> : cur === 'contracts' ? <ContractsTab /> : cur === 'queues' ? <QueuesTab /> : cur === 'connections' ? <ConnectionsTab /> : cur === 'screen' ? <ScreenEventsTab /> : cur === 'packages' ? <PackagesTab /> : <CreatorTab />}
      </div>
    </div>
  );
}
