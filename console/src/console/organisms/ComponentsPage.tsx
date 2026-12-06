import { useState, type ReactNode } from 'react';
import { LEVEL_INDEX } from '../../levels.gen';
import { Code, Flag, GLYPHS, Glyph, IconButton, ListRow, NumberStepper, SegSwitch, Spinner, StepList, Toggle } from '../../sdk/ui';
import { Brand, Count, LiveDot } from '../atoms';
import { CliRow, KeyHint, Note } from '../molecules';

const LEVELS: Array<{ k: 1 | 2 | 3 | 4 | 5; name: string; rule: string }> = [
  { k: 1, name: 'Atoms', rule: 'The smallest pieces. Props in, markup out. No bus, no part state.' },
  { k: 2, name: 'Molecules', rule: 'A few atoms doing one job. Still pure: they import atoms and plain data only.' },
  { k: 3, name: 'Organisms', rule: 'Sections that read part state and send commands through the SDK.' },
  { k: 4, name: 'Templates', rule: 'Page frames: where docks, rails and bars sit. No data of their own.' },
  { k: 5, name: 'Pages', rule: 'A template filled with organisms, wired to the SDK.' },
];

function Specimen({ title, children }: { title: string; children: ReactNode }) {
  return <div className="spec"><div className="sub-eyebrow">{title}</div><div className="specb">{children}</div></div>;
}

function Atoms() {
  const [on, setOn] = useState(true), [n, setN] = useState(3);
  return (
    <div className="specs">
      <Specimen title="Flag"><Flag>plain</Flag><Flag tone="ok">ok</Flag><Flag tone="warn">warning</Flag><Flag tone="bad">blocks</Flag><Flag tone="info">info</Flag></Specimen>
      <Specimen title="Toggle, NumberStepper, Spinner"><Toggle label="Example toggle" checked={on} onChange={setOn} /><NumberStepper label="Example number" value={n} min={0} max={9} onChange={setN} /><Spinner /></Specimen>
      <Specimen title="LiveDot, Count, Brand"><LiveDot on /><Count n={n} /><Brand /></Specimen>
      <Specimen title="IconButton, Code"><IconButton icon="undo" label="Example undo" onClick={() => {}} /><IconButton small icon="copy" label="Example copy" onClick={() => {}} /><Code>agentflow config apply --yes</Code></Specimen>
      <Specimen title={`Glyph, ${GLYPHS.length}`}><div className="glyphs">{GLYPHS.map((g) => <span key={g} data-tip={g}><Glyph name={g} size={14} /></span>)}</div></Specimen>
    </div>
  );
}

function Molecules() {
  const [v, setV] = useState('a');
  return (
    <div className="specs">
      <Specimen title="SegSwitch"><SegSwitch label="Example switch" value={v} onChange={setV} options={[{ value: 'a', label: 'Draft' }, { value: 'b', label: 'Saved' }]} /></Specimen>
      <Specimen title="Note"><Note tone="warn">A plugin runs as you.</Note></Specimen>
      <Specimen title="ListRow, KeyHint"><ListRow lead={<Flag tone="info">new</Flag>}>security-scan</ListRow><KeyHint keys="⌘K">Search</KeyHint></Specimen>
      <Specimen title="StepList"><StepList steps={[{ text: 'Validate', state: 'done', ref: '#41' }, { text: 'Open draft pull request', state: 'on' }, { text: 'Save the personal file', state: 'todo' }]} /></Specimen>
      <Specimen title="CliRow"><CliRow cmd="agentflow release strategy gitflow" mcp="agentflow_release" by="you" onCopy={() => {}} /></Specimen>
    </div>
  );
}

/** The five atomic levels: what each holds, the rule it follows, and live examples of the lower two. */
export function ComponentsPage() {
  const [lvl, setLvl] = useState<1 | 2 | 3 | 4 | 5>(1);
  const cur = LEVELS.find((l) => l.k === lvl)!;
  const entries = LEVEL_INDEX[lvl];
  const total = entries.reduce((n, e) => n + e.names.length, 0);
  return (
    <div className="pg">
      <div className="ph">
        <h1 tabIndex={-1}>Components</h1>
        <SegSwitch label="Level" value={String(lvl)} onChange={(v) => setLvl(Number(v) as 1)} options={LEVELS.map((l) => ({ value: String(l.k), label: `${l.name} ${LEVEL_INDEX[l.k].reduce((n, e) => n + e.names.length, 0)}` }))} />
        <span className="su">Imports only go to the same level or lower. A check in the build refuses anything else.</span>
      </div>
      <div className="pb comps" tabIndex={-1}>
        <Note icon="layers"><b>{cur.name}. </b>{cur.rule}</Note>
        {lvl === 1 ? <Atoms /> : lvl === 2 ? <Molecules /> : null}
        <div className="sub-eyebrow">{total} in {entries.length} file{entries.length === 1 ? '' : 's'}</div>
        <div className="clist">
          {entries.map((e) => (
            <ListRow key={e.file} lead={<span className="mono su">{e.file.replace(/^src\//, '')}</span>}>
              {e.names.map((n) => <Flag key={n}>{n}</Flag>)}
            </ListRow>
          ))}
        </div>
      </div>
    </div>
  );
}
