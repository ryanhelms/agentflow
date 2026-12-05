import { usePart, useStore, type Sdk } from '../../sdk/core';
import { FILES, yamlLines, type Change, type ConfigApi, type Diag } from '../../sdk/config';
import type { StreamApi } from '../../sdk/stream';
import { Flag, IconButton, ListHead, ListRow, OptionSelect, SegSwitch, type UiApi } from '../../sdk/ui';
import { Button } from '@agentflow/design-components/atoms';
import { ChangeRow, CliRow, EventRow, YamlView } from '../molecules';
import type { ConsoleApi, PanelItem } from '../part';

function Empty({ children }: { children: string }) {
  return <div className="empty-line">{children}</div>;
}

/** Jump from a change or a finding to where it is edited. */
function useShow() {
  const con = usePart<ConsoleApi>('console');
  return (sel: Change['sel'] | Diag['sel'], p?: string, fileId?: string, view?: string) => {
    if (view) con.go({ view });
    if (!sel) { if (fileId && fileId !== 'config') { con.put({ file: fileId }); con.go({ view: 'files' }); } if (p) con.flash({ path: p }); return; }
    if (sel.kind === 'file') { con.put({ file: sel.id }); con.go({ view: 'files' }); if (p) con.flash({ path: p }); return; }
    if (!view) con.go({ view: sel.kind === 'job' ? 'pipeline' : 'flow' });
    con.select({ kind: sel.kind, id: sel.id });
    if (p) con.flash({ path: p });
  };
}

export function ChangesPanel() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  useStore(cfg.store);
  const ro = useStore(con.store, (s) => s.ro);
  const show = useShow();
  const ch = cfg.model().changes();
  if (!ch.length) return <Empty>No changes yet. Every edit lands here first. Nothing reaches the repository until you review and save.</Empty>;
  return (
    <div className="rows">
      {FILES.filter((f) => ch.some((c) => c.file === f)).map((f) => (
        <div key={f.id} className="grp">
          <ListHead right={f.dest === 'local' ? 'saved on this machine' : 'goes into a draft pull request'}><span className="mono">{f.path}</span></ListHead>
          {ch.filter((c) => c.file === f).map((c, i) => (
            <ChangeRow key={c.p + c.label + i} c={c} onShow={() => show(c.sel, c.p, c.file.id)} onRevert={ro ? undefined : () => cfg.revert({ spec: c.revert })} />
          ))}
        </div>
      ))}
      <ListRow actions={<Button size="sm" variant="primary" onClick={() => con.open({ dialog: 'save' })}>Review and save</Button>}>
        <span className="su">{ch.length} change{ch.length > 1 ? 's' : ''} in the draft.</span>
      </ListRow>
    </div>
  );
}

export function YamlPanel() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console'), ui = usePart<UiApi>('ui');
  const st = useStore(cfg.store);
  const yfile = useStore(con.store, (s) => s.yfile), ydiff = useStore(con.store, (s) => s.ydiff);
  const ch = cfg.model().changes();
  const fs = FILES.filter((f) => !f.example);
  const f = fs.find((x) => x.id === yfile) || fs[0];
  if (!f) return null;
  const cnt = (id: string) => ch.filter((c) => c.file.id === id).length;
  const draft = yamlLines(f.id, st.V, st.saved);
  return (
    <div className="ypanel">
      <div className="bar">
        <OptionSelect small fit value={f.id} label="File" onChange={(v) => con.put({ yfile: v })} options={fs.map((x) => ({ v: x.id, l: x.path + (cnt(x.id) ? `  (${cnt(x.id)} changed)` : '') }))} />
        <SegSwitch label="YAML view" value={ydiff ? 'diff' : 'draft'} onChange={(v) => con.put({ ydiff: v === 'diff' })} options={[{ value: 'draft', label: 'Draft' }, { value: 'diff', label: 'Saved and draft' }]} />
        <span className="grow" />
        <IconButton small icon="copy" label="Copy the draft YAML" onClick={() => ui.copy({ text: draft.map((l) => l.t).join('\n'), what: 'YAML' })} />
      </div>
      {ydiff ? (
        <div className="ycols">
          <div><div className="ycap">Saved</div><YamlView label="Saved" lines={yamlLines(f.id, st.saved, st.V)} /></div>
          <div><div className="ycap">Draft</div><YamlView label="Draft" lines={draft} /></div>
        </div>
      ) : <YamlView label={f.path} lines={draft} />}
    </div>
  );
}

const ORD = { bad: 0, warn: 1, info: 2 } as const;
export function ChecksPanel() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  useStore(cfg.store);
  const ro = useStore(con.store, (s) => s.ro);
  const show = useShow();
  const dg = cfg.diags();
  if (!dg.length) return <Empty>All checks pass. Save would accept this draft.</Empty>;
  return (
    <div className="rows">
      {dg.slice().sort((a, b) => ORD[a.lvl] - ORD[b.lvl]).map((d, i) => (
        <ListRow key={i}
          lead={<Flag tone={d.lvl === 'info' ? 'info' : d.lvl}>{d.lvl === 'bad' ? 'Blocks save' : d.lvl === 'warn' ? 'Warning' : 'Note'}</Flag>}
          actions={<>
            {d.fix && !ro ? <Button size="sm" onClick={() => con.run(d.fix!.command, d.fix!.input)}>{d.fix.label}</Button> : null}
            {d.sel || d.view ? <IconButton small icon="right" label="Show in the editor" onClick={() => show(d.sel, d.p, undefined, d.view)} /> : null}
          </>}>
          {d.msg}
        </ListRow>
      ))}
    </div>
  );
}

export function EventsPanel() {
  const stream = usePart<StreamApi>('stream'), con = usePart<ConsoleApi>('console');
  const ss = useStore(stream.store);
  const evf = useStore(con.store, (s) => s.evf);
  const pick = (src: string) => evf === 'all' || (evf === 'daemon' ? src === 'daemon' : evf === 'config' ? src === 'sdk.config' : src !== 'daemon' && src !== 'sdk.config');
  const list = ss.events.filter((e) => pick(e.source));
  return (
    <div className="evpanel">
      <div className="bar">
        <SegSwitch label="Event filter" value={evf} onChange={(v) => con.put({ evf: v })}
          options={[{ value: 'all', label: 'All' }, { value: 'daemon', label: 'Delivery', title: 'From the daemon: git, GitHub, releases, deploys' }, { value: 'config', label: 'Configuration' }, { value: 'sdk', label: 'SDK' }]} />
        <span className="su">{ss.on ? 'Server-sent events. Resumes from the last stored position.' : `Paused. ${ss.waiting} stored event${ss.waiting === 1 ? '' : 's'} waiting${ss.lost ? `, ${ss.lost} live-only missed` : ''}.`}</span>
        <span className="grow" />
        <Button size="sm" onClick={() => stream.toggle()}>{ss.on ? 'Pause' : 'Resume'}</Button>
      </div>
      <div className="evlist">
        {list.length ? list.map((e, i) => <EventRow key={e.id} e={e} fresh={i === 0} onOpen={() => con.open({ dialog: 'envelope', arg: e })} />) : <Empty>No events yet.</Empty>}
      </div>
    </div>
  );
}

export function HistoryPanel() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  const st = useStore(cfg.store);
  const ro = useStore(con.store, (s) => s.ro);
  const n = cfg.model().changes().length;
  return (
    <div className="rows">
      <ListRow lead={<Flag tone={n ? 'info' : 'neutral'}>draft</Flag>} actions={n ? <Button size="sm" onClick={() => con.open({ dialog: 'save' })}>Review</Button> : null}>
        {n ? `${n} unsaved change${n > 1 ? 's' : ''}` : 'Same as the saved version'}
      </ListRow>
      {st.history.map((v, i) => (
        <ListRow key={v.id} lead={<Flag tone={i === 0 ? 'ok' : 'neutral'}>{v.id}</Flag>}
          actions={i > 0 && !ro ? <Button size="sm" data-tip="Load this version into the draft" onClick={() => cfg.restoreVersion({ id: v.id })}>Restore</Button> : null}>
          <b>{v.sum}</b><span className="su">  {v.when}, {v.who}{v.pr ? `, ${v.pr}` : ''}</span>
        </ListRow>
      ))}
    </div>
  );
}

export function CliPanel() {
  const con = usePart<ConsoleApi>('console'), ui = usePart<UiApi>('ui');
  const cli = useStore(con.store, (s) => s.cli);
  return (
    <div className="clipanel">
      <div className="bar"><span className="su">Each action here has the same CLI command and MCP tool. A tap on the bus writes this log.</span></div>
      {cli.length ? cli.map((c, i) => <CliRow key={cli.length - i} cmd={c.cmd} mcp={c.mcp} by={c.by} onCopy={() => ui.copy({ text: c.cmd, what: 'Command' })} />) : <Empty>Change a setting. Its command appears here.</Empty>}
    </div>
  );
}

const cfgOf = (sdk: Sdk) => (sdk.has('config') ? sdk.use<ConfigApi>('config') : null);

/** The console's own panels. They go into the same seam that plugins use. */
export const BUILT_IN_PANELS: PanelItem[] = [
  { id: 'changes', name: 'Changes', order: 10, Panel: ChangesPanel, count: (sdk) => { const c = cfgOf(sdk); return c ? { n: c.model().changes().length, tone: 'hot' } : null; } },
  { id: 'yaml', name: 'YAML', order: 20, Panel: YamlPanel },
  { id: 'checks', name: 'Checks', order: 30, Panel: ChecksPanel, count: (sdk) => { const c = cfgOf(sdk); if (!c) return null; const d = c.diags(), nb = d.filter((x) => x.lvl === 'bad').length; return { n: nb + d.filter((x) => x.lvl === 'warn').length, tone: nb ? 'bad' : undefined }; } },
  { id: 'events', name: 'Events', order: 40, Panel: EventsPanel },
  { id: 'history', name: 'History', order: 50, Panel: HistoryPanel },
  { id: 'cli', name: 'CLI', order: 60, Panel: CliPanel },
];
