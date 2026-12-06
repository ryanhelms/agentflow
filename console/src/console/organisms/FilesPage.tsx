import { useRef, type ReactNode } from 'react';
import { usePart, useStore } from '../../sdk/core';
import {
  EXAMPLE_FIELDS, FILES, PERSONAL_FIELDS, POLICY_FIELDS, STEPS, TRANS, VERBS, cap, laneName, yamlLines,
  type ConfigApi, type FieldDef, type FileDef,
} from '../../sdk/config';
import { Flag, Section } from '../../sdk/ui';
import { Button } from '@agentflow/design-components/atoms';
import { Note, YamlView } from '../molecules';
import type { ConsoleApi } from '../part';
import { ConfigField } from './ConfigField';
import { RealFilesPage } from './RealFilesPage';
import { JOB_ON, TransField, useBranchAccess, useJobAccess } from './Inspector';

function Head({ f }: { f: FileDef }) {
  return (
    <header className="ih">
      <div className="k">{f.dest === 'local' ? 'saved on this machine, never published' : 'saved through a draft pull request'}</div>
      <h2 className="mono">{f.path}</h2>
      <p>{f.desc}.</p>
    </header>
  );
}

function Open({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <Button variant="link" onClick={onClick}>{children}</Button>;
}

function ConfigForm() {
  const cfg = usePart<ConfigApi>('config');
  useStore(cfg.store);
  const m = cfg.model();
  const top: Record<string, FieldDef[]> = {};
  for (const s of STEPS) for (const x of s.f) { if (x.p[0] === '@') continue; const k = x.p.split('/')[0] ?? ''; (top[k] = top[k] || []).push(x); }
  for (const x of POLICY_FIELDS) (top.policy = top.policy || []).push(x);
  return (
    <>
      {m.roles.map((r) => {
        const k = r.id === 'task_management' ? m.transKind() : null;
        return (
          <Section key={r.id} title={r.name} right={<span className="mono">{r.id.replace('/', '.')}</span>}>
            <ConfigField f={{ p: r.id + '/provider', label: 'Provider', w: 'select', opts: Object.keys(r.prov), def: r.def }}
              o={{ apply: (v) => { if (v !== m.prov(r.id)) cfg.switchProvider({ role: r.id, to: String(v) }); } }} />
            {m.roleFields(r.id).map((x) => <ConfigField key={x.p} f={x} />)}
            {k === 'simple' ? ['pr.merged', '#done'].map((e) => <TransField key={e} ev={e} label={e[0] === '#' ? `${e} moves the task to` : undefined} />) : null}
          </Section>
        );
      })}
      {Object.entries(top).map(([k, list]) => (
        <Section key={k} title={cap(k)} right={<span className="mono">{k}</span>}>
          {list.map((x) => <ConfigField key={x.p} f={x} />)}
        </Section>
      ))}
    </>
  );
}

function ReleasesForm() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  useStore(cfg.store);
  const m = cfg.model(), access = useBranchAccess();
  const strat = m.fieldDef('@releases/strategy');
  return (
    <>
      {strat ? <Section title="Strategy"><ConfigField f={strat} /></Section> : null}
      {m.branches().map((b) => (
        <Section key={b.name} title={laneName(b)} right={<><Flag>{b.role}</Flag> <Open onClick={() => { con.go({ view: 'flow' }); con.select({ kind: 'branch', id: b.name }); }}>Open in the flow</Open></>}>
          <ConfigField f={{ p: `@releases/branches#${b.name}.pre`, label: 'Prerelease channel', w: 'text', sug: ['alpha', 'beta', 'rc', 'next', 'hotfix', 'pr'] }} o={access(b.name, 'pre', 'Prerelease channel')} />
          {b.role !== 'work' ? <p className="fh">{Object.keys(b.rules || {}).length} rule{Object.keys(b.rules || {}).length === 1 ? '' : 's'}. Edit them in the flow, where the branch protection preview sits beside them.</p> : null}
        </Section>
      ))}
    </>
  );
}

function FlowmapForm() {
  const cfg = usePart<ConfigApi>('config');
  useStore(cfg.store);
  const m = cfg.model(), k = m.transKind();
  if (!k || !TRANS[k]?.map) {
    return <Section><Note>{k ? `${m.provDef('task_management').name} keeps its status moves in config.yml. flow-map.yml is used by Jira, Asana and Linear.` : 'Tasks is off, so no event moves a task.'}</Note></Section>;
  }
  return (
    <>
      <Section title="Events">{['branch.created', 'pr.opened', 'pr.merged', 'deploy.staging', 'deploy.production'].map((e) => <TransField key={e} ev={e} />)}</Section>
      <Section title="Commit verbs">{VERBS.map((v) => <TransField key={v} ev={v} label={`${v} moves the task to`} />)}</Section>
    </>
  );
}

function JobForm({ name }: { name: string }) {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  useStore(cfg.store);
  const j = cfg.model().jobs().find((x) => x.name === name);
  const acc = useJobAccess(name);
  if (!j) return null;
  return (
    <Section title={j.name} right={<>{j.opaque ? <Flag tone="warn">cannot read</Flag> : null} <Open onClick={() => { con.go({ view: 'pipeline' }); con.select({ kind: 'job', id: j.name }); }}>Open in the pipeline</Open></>}>
      <ConfigField f={{ p: `@pipeline/jobs#${name}.stage`, label: 'Stage', w: 'stepper', min: 0, max: 4 }} o={acc('stage', 'Stage')} />
      <ConfigField f={{ p: `@pipeline/jobs#${name}.on`, label: 'Runs on', w: 'select', opts: JOB_ON }} o={acc('on', 'Runs on')} />
      {!j.opaque ? <ConfigField f={{ p: `@pipeline/jobs#${name}.run`, label: 'Command', w: 'text', req: true }} o={acc('run', 'Command')} /> : null}
      <ConfigField f={{ p: `@pipeline/jobs#${name}.timeout`, label: 'Time limit, minutes', w: 'stepper', min: 1, max: 120 }} o={acc('timeout', 'Time limit')} />
    </Section>
  );
}

function PipelineForm() {
  const cfg = usePart<ConfigApi>('config');
  useStore(cfg.store);
  return <>{cfg.model().jobs().map((j) => <JobForm key={j.name} name={j.name} />)}</>;
}

function PersonalForm() {
  return (
    <>
      <Section><Note icon="lock">Only you see this file. The assistant reads your effective autonomy, never this file.</Note></Section>
      <Section title="Autonomy">{PERSONAL_FIELDS.slice(0, 3).map((x) => <ConfigField key={x.p} f={x} />)}</Section>
      <Section title="This machine">{PERSONAL_FIELDS.slice(3).map((x) => <ConfigField key={x.p} f={x} />)}</Section>
    </>
  );
}

function ExampleForm({ id }: { id: string }) {
  return (
    <>
      <Section><Note>Example entries. This file gets the same form, checks and save path as the others.</Note></Section>
      <Section title="Entries">{(EXAMPLE_FIELDS[id] || []).map((x) => <ConfigField key={x.p} f={x} />)}</Section>
    </>
  );
}

const FORMS: Record<string, () => ReactNode> = {
  config: () => <ConfigForm />, releases: () => <ReleasesForm />, flowmap: () => <FlowmapForm />, pipeline: () => <PipelineForm />, personal: () => <PersonalForm />,
};

/** Every configuration file, each with the same form, checks and save path as the flow and the pipeline. */
export function FilesPage() {
  const cfg = usePart<ConfigApi>('config');
  const real = cfg.real();
  return real ? <RealFilesPage real={real} /> : <ExampleFilesPage />;
}

function ExampleFilesPage() {
  const cfg = usePart<ConfigApi>('config'), con = usePart<ConsoleApi>('console');
  const st = useStore(cfg.store);
  const file = useStore(con.store, (s) => s.file);
  const form = useRef<HTMLDivElement>(null);
  const f = FILES.find((x) => x.id === file) || FILES[0];
  const ch = cfg.model().changes();
  const ex = f.example ? Object.fromEntries((EXAMPLE_FIELDS[f.id] || []).map((x) => [x.p, x.def])) : {};
  return (
    <div className="split">
      <nav className="flist" aria-label="Configuration files">
        {FILES.map((x) => {
          const n = ch.filter((c) => c.file === x).length;
          return (
            <button key={x.id} type="button" aria-current={x.id === f.id} data-file={x.id}
              onClick={() => { if (x.id !== f.id) { con.put({ file: x.id }); if (form.current) form.current.scrollTop = 0; } }}>
              <span className="fn">{x.path}</span>
              {n ? <Flag tone="info">{n} changed</Flag> : x.example ? <Flag>example</Flag> : <span />}
              <span className="fd">{x.desc}</span>
            </button>
          );
        })}
      </nav>
      <div className="fed">
        <div className="fform" tabIndex={-1} ref={form} key={f.id}>
          <Head f={f} />
          {(FORMS[f.id] || (() => <ExampleForm id={f.id} />))()}
        </div>
        <div className="fyaml">
          <div className="ybar"><span className="mono">{f.path}</span><span className="grow" /><span className="su">{f.id === 'templates' ? 'shown as YAML, stored as JSON' : 'follows the form'}</span></div>
          <YamlView label={f.path} lines={yamlLines(f.id, { ...ex, ...st.V }, { ...ex, ...st.saved })} />
        </div>
      </div>
    </div>
  );
}

