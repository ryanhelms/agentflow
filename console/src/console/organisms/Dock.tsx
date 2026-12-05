import { useRef, type ReactNode } from 'react';
import { Part, useCatalog, useHasPart, usePart, useSdk, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import { IconButton, TabBar, type TabItem } from '../../sdk/ui';
import { cx } from '../../sdk/ui/cx';

/** React 18 has no `inert` prop; the attribute still works. */
const inertIf = (on: boolean) => (on ? ({ inert: '' } as Record<string, string>) : {});
import type { ConsoleApi, Side } from '../part';
import { Inspector } from './Inspector';
import { AssistantPanel } from './Assistant';

/** Drag the edge of a panel to resize it. The page follows without its transition. */
function Resizer({ side }: { side: Side }) {
  const con = usePart<ConsoleApi>('console');
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="rz" aria-hidden="true"
      onPointerDown={(e) => {
        e.preventDefault();
        const el = ref.current as HTMLDivElement, stage = el.closest('.stage') as HTMLElement, r = stage.getBoundingClientRect();
        el.setPointerCapture(e.pointerId);
        el.classList.add('on'); stage.classList.add('rzing');
        const move = (ev: PointerEvent) => {
          const size = side === 'right' ? Math.max(280, Math.min(Math.min(620, r.width - 200), r.right - ev.clientX)) : Math.max(120, Math.min(r.height - 120, r.bottom - ev.clientY));
          con.resize({ side, size });
        };
        const up = () => { el.classList.remove('on'); stage.classList.remove('rzing'); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
        el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      }} />
  );
}

function DockFrame({ side, label, tabs, tab, onTab, children, flush }: { side: Side; label: string; tabs: TabItem[]; tab: string; onTab: (id: string) => void; children: ReactNode; flush?: boolean }) {
  const con = usePart<ConsoleApi>('console');
  const cs = useStore(con.store);
  const d = cs[side], phone = cs.mode === 'phone';
  const open = d.open && !cs.focus;
  return (
    <section className={cx('dock', side === 'right' ? 'r' : 'b', open && 'open', (!d.pin || phone) && 'float')} id={side === 'right' ? 'dockr' : 'dockb'} aria-label={label} aria-hidden={!open} {...inertIf(!open)}>
      <Resizer side={side} />
      <div className="dh">
        <TabBar id={side === 'right' ? 'rtabs' : 'btabs'} label={label} items={tabs} value={tab} onChange={onTab} />
        <div className="acts">
          {!phone ? <IconButton small icon="pin" label="Pin or float this panel" tip={d.pin ? 'Pinned. Click to let it float' : 'Floating. Click to pin'} pressed={d.pin} onClick={() => con.pin({ side })} /> : null}
          <IconButton small icon="x" label="Collapse" hotkey={side === 'right' ? 'I' : 'B'} onClick={() => con.toggleDock({ side })} />
        </div>
      </div>
      <div className={cx('db', flush && 'flush')} id={side === 'right' ? 'rbody' : 'bbody'}>{open ? children : null}</div>
    </section>
  );
}

/** The side panel: inspector and assistant. */
export function RightDock() {
  const con = usePart<ConsoleApi>('console');
  const tab = useStore(con.store, (s) => s.right.tab);
  const assistant = useHasPart('assistant');
  const cur = tab === 'assistant' && assistant ? 'assistant' : 'inspector';
  const tabs: TabItem[] = [{ id: 'inspector', label: 'Inspector' }, ...(assistant ? [{ id: 'assistant', label: 'Assistant' }] : [])];
  return (
    <DockFrame side="right" label="Side panel" tabs={tabs} tab={cur} onTab={(id) => con.openDock({ side: 'right', tab: id })} flush={cur === 'assistant'}>
      {cur === 'assistant' ? <Part id="assistant"><AssistantPanel /></Part> : <Inspector />}
    </DockFrame>
  );
}

/** The bottom panel: every panel plugged into the `console.panel` seam, the console's own included. */
export function BottomDock() {
  const sdk = useSdk();
  useCatalog();
  const con = usePart<ConsoleApi>('console');
  useStore(usePart<ConfigApi>('config').store);
  const tab = useStore(con.store, (s) => s.bottom.tab);
  const panels = con.panels();
  const cur = panels.find((p) => p.id === tab) || panels[0];
  const tabs: TabItem[] = panels.map((p) => { const c = p.count ? p.count(sdk) : null; return { id: p.id, label: p.name, count: c ? c.n : undefined, tone: c?.tone }; });
  if (!cur) return null;
  const P = cur.Panel;
  return (
    <DockFrame side="bottom" label="Bottom panel" tabs={tabs} tab={cur.id} onTab={(id) => con.openDock({ side: 'bottom', tab: id })}>
      <P key={cur.id} />
    </DockFrame>
  );
}
