import { useEffect } from 'react';
import { usePart, useStore, useCatalog } from '../../sdk/core';
import { STEPS, type ConfigApi } from '../../sdk/config';
import { Diagram, DiagramControls, LensSwitch, type DiagramApi } from '../../sdk/diagram';
import { Flag, Glyph, IconButton } from '../../sdk/ui';
import { cx } from '../../sdk/ui/cx';
import { Button } from '@agentflow/design-components/atoms';
import { graphOf } from '../graph';
import type { ConsoleApi } from '../part';

/** The card that follows a walk-through: the step, its progress ticks, and what the draft would make it do. */
function WalkCard() {
  const con = usePart<ConsoleApi>('console');
  const w = useStore(con.store, (s) => s.walk);
  if (!w || w.i < 0) return null;
  return (
    <div className="simcard" role="status">
      <div className="hd">
        <Flag tone="ok">Walk-through</Flag>
        <b>{w.title}</b>
        <span className="ticks" aria-hidden="true">{STEPS.map((s, i) => <i key={s.id} className={i <= w.i ? 'on' : undefined} />)}</span>
        <IconButton small icon="x" label="Stop the walk-through" onClick={() => con.walk()} />
      </div>
      <ul key={w.i}>{w.facts.map((t, i) => <li key={i} className={cx(t.startsWith('Save would') && 'fe')} style={{ animationDelay: i * 70 + 'ms' }}>{t}</li>)}</ul>
    </div>
  );
}

/** The flow page: the delivery flow as a diagram, read through the chosen lens. */
export function FlowCanvas() {
  const cfg = usePart<ConfigApi>('config'), dg = usePart<DiagramApi>('diagram'), con = usePart<ConsoleApi>('console');
  useStore(cfg.store);
  useCatalog();
  const lens = useStore(dg.store, (s) => s.lens);
  useStore(dg.store, (s) => s.activity);
  const mode = useStore(con.store, (s) => s.mode), ro = useStore(con.store, (s) => s.ro);
  const open = useStore(con.store, (s) => s.view === 'flow');
  useEffect(() => { if (open) cfg.real()?.activate(); }, [open, cfg]);
  const walking = useStore(con.store, (s) => !!s.walk);
  const item = dg.lenses().find((l) => l.id === lens);
  const model = graphOf(cfg.model(), cfg.diags(), (id) => (item ? item.line(id) : null));
  const phone = mode === 'phone';
  return (
    <div className="canvas flowcv">
      <h1 className="sr-only" tabIndex={-1}>Flow</h1>
      {/* Before the canvas, so focus reaches these top-left controls before the diagram below them. */}
      <div className="hud tl">
        <LensSwitch narrow={mode !== 'desk'} />
        <Button size="sm" className={cx('walkbtn', walking && 'on')} data-tip="Walk one task through the draft. Nothing runs" data-key="R" onClick={() => con.walk()}>
          <Glyph name={walking ? 'stop' : 'play'} size={12} />{walking ? 'Stop' : 'Walk through'}
        </Button>
      </div>
      <div className="canvas-stage">
        <Diagram id="cv" label="Delivery flow" model={model} readOnly={ro} phone={phone} walking={walking} />
      </div>
      <div className="hud br"><DiagramControls phone={phone} /></div>
      <WalkCard />
    </div>
  );
}
