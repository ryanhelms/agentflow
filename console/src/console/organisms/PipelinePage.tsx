import type { CSSProperties } from 'react';
import { usePart, useStore } from '../../sdk/core';
import { JOB_TEMPLATES, eq, type ConfigApi, type Job } from '../../sdk/config';
import { Flag, Glyph, IconButton, MenuButton, SegSwitch, type MenuItem } from '../../sdk/ui';
import { cx } from '../../sdk/ui/cx';
import { Button } from '@agentflow/design-components/atoms';
import type { ConsoleApi } from '../part';

const DRY_MS = { static: 280, local: 680, branch: 940 } as const;

function JobCard({ j }: { j: Job }) {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  const st = useStore(cfg.store);
  const sel = useStore(con.store, (s) => s.sel);
  const m = cfg.model();
  const r = st.dry?.jobs[j.name];
  const on = !!sel && sel.kind === 'job' && sel.id === j.name;
  const edited = m.changes().some((c) => c.sel && c.sel.kind === 'job' && c.sel.id === j.name);
  const ms = DRY_MS[st.dry?.level || st.dryLevel];
  return (
    <button type="button" className={cx('job', on && 'sel', j.opaque && 'opq')} data-name={j.name} aria-label={'Job ' + j.name} aria-pressed={on} onClick={() => con.select({ kind: 'job', id: j.name })}>
      <span className="nm">{j.name}</span>
      <span className="tg">
        {m.isRequired(j) ? <Flag tone="ok">required</Flag> : null}
        <Flag>{j.on}</Flag>
        {j.opaque ? <Flag tone="warn">cannot read</Flag> : null}
        {j.src === 'agentflow' ? <Flag tone="info">new</Flag> : edited ? <Flag tone="info">edited</Flag> : null}
      </span>
      <span className="bar"><i className={cx(r && r.state === 'warn' && 'fail', r && 'go')} style={{ '--ms': ms + 'ms' } as CSSProperties} /></span>
      <span className="du">{r ? r.text : `${j.timeout} min limit`}</span>
    </button>
  );
}

/** The pipeline, read from and written back to the CI workflow files: stages, jobs, dry run, conflicts. */
export function PipelinePage() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  const st = useStore(cfg.store);
  const ro = useStore(con.store, (s) => s.ro);
  const m = cfg.model();
  const js = m.jobs(), stages = [...new Set(js.map((j) => j.stage))].sort((a, b) => a - b);
  const changed = !eq(st.saved['@pipeline/jobs'], st.V['@pipeline/jobs']);
  const nc = st.conflicts.length, known = js.filter((j) => !j.opaque).length;
  const running = !!st.dry && !st.dry.done;
  const left = JOB_TEMPLATES.filter((t) => !js.some((j) => j.name === t.name));
  const addItems = (): MenuItem[] => [
    { group: 'Templates' },
    ...left.map((t) => ({ key: t.name, label: t.name, note: t.why, detail: t.run, run: () => { if (cfg.addJob({ name: t.name }).ok) con.select({ kind: 'job', id: t.name }); } })),
    ...(left.length ? [] : [{ none: 'Every template is already in the pipeline.' }]),
    { group: 'Or' },
    { key: 'ask', label: 'Describe a job to the assistant', icon: 'chat', run: () => con.openDock({ side: 'right', tab: 'assistant' }) },
  ];
  return (
    <div className="pg">
      <div className="ph">
        <h1 tabIndex={-1}>Pipeline</h1>
        {nc ? (
          <button type="button" className="chip warn" data-tip="Open the conflict resolver" onClick={() => con.open({ dialog: 'conflicts' })}><Glyph name="merge" size={11} />{nc} conflict{nc > 1 ? 's' : ''} with GitHub</button>
        ) : changed ? <Flag tone="info">Save writes ci.yml</Flag> : <Flag tone="ok">In sync with GitHub</Flag>}
        <span className="su">.github/workflows/ci.yml. {known} of {js.length} jobs read. Readers: {m.recognizers.join(', ')}.</span>
        <div className="r">
          <SegSwitch label="Dry run level" value={st.dryLevel} onChange={(v) => cfg.setDryLevel({ level: v })}
            options={[{ value: 'static', label: 'Static', title: 'Checks the files only' }, { value: 'local', label: 'Local', title: 'Runs the jobs on this machine' }, { value: 'branch', label: 'Branch', title: 'Pushes a throwaway branch and watches its checks' }]} />
          <Button size="sm" disabled={running} data-tip="Validate the pipeline before save" onClick={() => { void cfg.dryRun(); }}><Glyph name="play" size={12} />Dry run</Button>
          {!ro ? <MenuButton small right items={addItems} glyph="plus" label="Add job">Add job</MenuButton> : null}
          <IconButton icon="sync" label="Read the workflow files again" onClick={() => cfg.reimport()} />
        </div>
      </div>
      <div className="pb">
        <div className="pipe">
          {stages.map((s, i) => (
            <div key={s} className="stagewrap">
              {i > 0 ? <div className="conn" aria-hidden="true" /> : null}
              <div className="stagec">
                <div className="eyebrow">Stage {s + 1}</div>
                {js.filter((j) => j.stage === s).map((j) => <JobCard key={j.name} j={j} />)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
