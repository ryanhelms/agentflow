import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Part, useCatalog, useHasPart, usePart, useSdk, useStore } from '../../sdk/core';
import type { ConfigApi } from '../../sdk/config';
import { Glyph, IconButton, TabBar, type TabItem } from '../../sdk/ui';
import { cx } from '../../sdk/ui/cx';
import { announce } from '../live/announce';

/** React 18 has no `inert` prop; the attribute still works. */
const inertIf = (on: boolean) => (on ? ({ inert: '' } as Record<string, string>) : {});
import { DOCK_DEFAULT, clampDock, dockBounds, type ConsoleApi, type Side } from '../part';
import { Inspector } from './Inspector';
import { AssistantPanel } from './Assistant';

/**
 * The docks, like an IDE's tool windows. Each dock has a strip of tabs on its edge that is always
 * there. A pinned dock is open beside the page and takes space; an unpinned one opens from its
 * strip as a flyout over the page and closes on Esc, on a press outside it, or when the focus
 * moves away. docs/design/ui/docks.md has the design.
 */
const IDS = {
  right: { dock: 'dockr', strip: 'rtabs', body: 'rbody', tab: (id: string) => 'rtab-' + id, name: 'Side panel', edge: 'right' },
  bottom: { dock: 'dockb', strip: 'btabs', body: 'bbody', tab: (id: string) => 'btab-' + id, name: 'Bottom panel', edge: 'bottom' },
} as const;

/** What a press or a focus outside a flyout may land on without closing it: its own triggers and the layers above the page. */
const KEEP = '.pop, .tip, .modal, .scrim, .pal, .palbg, .toaster, [role="dialog"], [role="alertdialog"], #railchat, #str, #stb';

/** The size of the stage, followed as the window changes. */
export function useStageSize(): { w: number; h: number } {
  const [size, set] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = document.getElementById('stage');
    if (!el) return;
    const read = () => set((v) => (v.w === el.clientWidth && v.h === el.clientHeight ? v : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return size;
}

/** Moves the focus into a dock's panel once it is drawn: for a flyout opened by a key or its tab. */
export function focusDock(side: Side): void {
  requestAnimationFrame(() => document.getElementById(IDS[side].body)?.focus({ preventScroll: true }));
}

/** Dragging a panel's edge or grip: the size follows the pointer, and the page follows without its transition. */
function useDrag(side: Side, size: number, set: (v: number) => void) {
  return (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget, st = el.closest('.stage') as HTMLElement, x0 = e.clientX, y0 = e.clientY;
    el.setPointerCapture(e.pointerId);
    el.classList.add('on'); st.classList.add('rzing');
    // the side panel grows to the left, the bottom panel upwards
    const move = (ev: PointerEvent) => set(side === 'right' ? size + x0 - ev.clientX : size + y0 - ev.clientY);
    const up = () => { el.classList.remove('on'); st.classList.remove('rzing'); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
}

/** The edge of a panel, for the pointer: drag it, double-click it for the default size. Thin, so it covers nothing beside it. */
function Edge({ side, size, stage }: { side: Side; size: number; stage: { w: number; h: number } }) {
  const con = usePart<ConsoleApi>('console');
  const set = (v: number) => con.resize({ side, size: clampDock(side, v, stage) });
  const drag = useDrag(side, size, set);
  return <div className="rz" aria-hidden="true" onDoubleClick={() => set(DOCK_DEFAULT[side])} onPointerDown={drag} />;
}

/**
 * The panel's size control in its header: a separator with its value, for the keyboard (arrow keys,
 * Shift for bigger steps, Home, End, Enter for the default) and the pointer (drag, double-click).
 */
function Grip({ side, size, stage }: { side: Side; size: number; stage: { w: number; h: number } }) {
  const con = usePart<ConsoleApi>('console');
  const { min, max } = dockBounds(side, stage);
  const set = (v: number) => con.resize({ side, size: clampDock(side, v, stage) });
  const drag = useDrag(side, size, set);
  return (
    <div className="grip" role="separator" tabIndex={0} aria-orientation={side === 'right' ? 'vertical' : 'horizontal'}
      aria-label={'Resize the ' + IDS[side].name.toLowerCase()} aria-valuenow={size} aria-valuemin={min} aria-valuemax={max}
      data-tip={'Resize: drag, or use the arrow keys. Double-click for ' + DOCK_DEFAULT[side] + ' pixels'}
      onDoubleClick={() => set(DOCK_DEFAULT[side])} onPointerDown={drag}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const grow = side === 'right' ? ['ArrowLeft', 'ArrowUp'] : ['ArrowUp', 'ArrowLeft'];
        const shrink = side === 'right' ? ['ArrowRight', 'ArrowDown'] : ['ArrowDown', 'ArrowRight'];
        let v: number | null = null;
        if (grow.includes(e.key)) v = size + step;
        else if (shrink.includes(e.key)) v = size - step;
        else if (e.key === 'Home') v = min;
        else if (e.key === 'End') v = max;
        else if (e.key === 'Enter') v = DOCK_DEFAULT[side];
        if (v === null) return;
        e.preventDefault();
        set(v);
      }}>
      <Glyph name="grip" size={13} />
    </div>
  );
}

/** The tabs on a dock's edge. Its selected tab is the open panel; a collapsed dock has none. */
function Strip({ side, tabs, cur, open, hidden, onTab }: { side: Side; tabs: TabItem[]; cur: string; open: boolean; hidden: boolean; onTab: (id: string) => void }) {
  const ids = IDS[side];
  return (
    <div className={cx('strip', side === 'right' ? 'r' : 'b')} hidden={hidden}>
      <TabBar id={ids.strip} label={ids.name} items={tabs} value={open ? cur : null} current={cur} onChange={onTab}
        orientation={side === 'right' ? 'vertical' : 'horizontal'} controls={ids.body} tabId={ids.tab} />
    </div>
  );
}

function Dock({ side, tabs, cur, children, flush }: { side: Side; tabs: TabItem[]; cur: string; children: ReactNode; flush?: boolean }) {
  const con = usePart<ConsoleApi>('console');
  const cs = useStore(con.store);
  const stage = useStageSize();
  const d = cs[side];
  const ids = IDS[side];
  const open = d.open && !cs.focus;
  const flyout = open && !d.pin;
  const ref = useRef<HTMLElement>(null);
  const item = tabs.find((t) => t.id === cur);
  const size = clampDock(side, d.size, stage.w ? stage : { w: 4000, h: 4000 });

  // a flyout closes on a press outside it and its strip, and when the focus moves to something outside
  useEffect(() => {
    if (!flyout) return;
    const inside = (t: EventTarget | null): boolean => {
      if (!(t instanceof Element)) return true;
      if (!t.isConnected || t.closest('#' + ids.dock + ', #' + ids.strip + ', ' + KEEP)) return true;
      // a step on the diagram shows in the Inspector: no close and open again
      return side === 'right' && !!t.closest('.react-flow__node');
    };
    const down = (e: PointerEvent) => { if (!inside(e.target)) con.hideFloating({ side }); };
    const focus = (e: FocusEvent) => { if (e.target !== document.body && !inside(e.target)) con.hideFloating({ side }); };
    // whatever opened it (a strip tab, a key, the rail, the status bar, the palette), the focus goes in, so Tab
    // moves through the flyout instead of closing it; a step selected on the diagram keeps its focus there
    const frame = requestAnimationFrame(() => {
      const a = document.activeElement;
      if (!ref.current?.contains(a) && !a?.closest('.react-flow__node')) document.getElementById(ids.body)?.focus({ preventScroll: true });
    });
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('focusin', focus);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('pointerdown', down, true); document.removeEventListener('focusin', focus); };
  }, [flyout, side]); // eslint-disable-line react-hooks/exhaustive-deps

  // a panel that closes with the focus inside gives it to its tab, so a keyboard user is not dropped on the page
  const focusIn = useRef(false);
  const was = useRef(open);
  useLayoutEffect(() => {
    if (was.current && !open && focusIn.current) {
      const a = document.activeElement;
      if (!a || a === document.body || ref.current?.contains(a)) document.getElementById(ids.tab(cur))?.focus({ preventScroll: true });
    }
    if (!open) focusIn.current = false;
    was.current = open;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const pin = () => {
    const pinned = con.pin({ side });
    announce(pinned ? `${ids.name} pinned beside the page.` : `${ids.name} unpinned. Its tabs are on the ${ids.edge} edge.`);
  };
  const hide = () => {
    con.toggleDock({ side });
    announce(`${ids.name} hidden. Its tabs are on the ${ids.edge} edge.`);
  };
  return (
    <section ref={ref} className={cx('dock', side === 'right' ? 'r' : 'b', open && 'open', !d.pin && 'float')} id={ids.dock} aria-label={ids.name}
      aria-hidden={!open} {...inertIf(!open)}
      onFocus={() => { focusIn.current = true; }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) focusIn.current = false; }}>
      <Edge side={side} size={size} stage={stage} />
      <div className="dh">
        <Grip side={side} size={size} stage={stage} />
        <h2 className="dt">{item?.label}{item && item.count != null && item.count !== 0 && item.count !== '' ? <span className={cx('tab-count n', item.tone === 'hot' && 'hot', item.tone === 'bad' && 'badn')}>{item.count}</span> : null}</h2>
        <div className="acts">
          <IconButton small icon="pin" label="Pin" pressed={d.pin}
            tip={d.pin ? 'Pinned beside the page. Click to collapse it to the tabs on the ' + ids.edge + ' edge' : 'Over the page. Click to pin it beside the page'} onClick={pin} />
          <IconButton small icon="x" label="Hide" tip={'Hide. Its tabs stay on the ' + ids.edge + ' edge'} hotkey={side === 'right' ? 'I' : 'B'} onClick={hide} />
        </div>
      </div>
      <div className={cx('db', flush && 'flush')} id={ids.body} role="tabpanel" tabIndex={-1} aria-labelledby={ids.tab(cur)}>{open ? children : null}</div>
    </section>
  );
}

/** What a click on a strip tab does: open the dock on it, switch to it, or close the dock when it is showing. */
function useStripClick(side: Side, cur: string) {
  const con = usePart<ConsoleApi>('console');
  return (id: string) => {
    const s = con.store.get(), d = s[side];
    if (d.open && !s.focus && id === cur) { con.toggleDock({ side }); return; }
    con.openDock({ side, tab: id });
    if (!con.store.get()[side].pin) focusDock(side);
  };
}

/** The side panel: inspector and assistant. */
export function RightDock() {
  const con = usePart<ConsoleApi>('console');
  const d = useStore(con.store, (s) => s.right), focus = useStore(con.store, (s) => s.focus);
  const assistant = useHasPart('assistant');
  const cur = d.tab === 'assistant' && assistant ? 'assistant' : 'inspector';
  const tabs: TabItem[] = [{ id: 'inspector', label: 'Inspector' }, ...(assistant ? [{ id: 'assistant', label: 'Assistant' }] : [])];
  const click = useStripClick('right', cur);
  return (
    <>
      <Dock side="right" tabs={tabs} cur={cur} flush={cur === 'assistant'}>
        {cur === 'assistant' ? <Part id="assistant"><AssistantPanel /></Part> : <Inspector />}
      </Dock>
      <Strip side="right" tabs={tabs} cur={cur} open={d.open && !focus} hidden={focus} onTab={click} />
    </>
  );
}

/** The bottom panel: every panel plugged into the `console.panel` seam, the console's own included. */
export function BottomDock() {
  const sdk = useSdk();
  useCatalog();
  const con = usePart<ConsoleApi>('console');
  useStore(usePart<ConfigApi>('config').store);
  const d = useStore(con.store, (s) => s.bottom), focus = useStore(con.store, (s) => s.focus);
  const panels = con.panels();
  const cur = panels.find((p) => p.id === d.tab) || panels[0];
  const tabs: TabItem[] = panels.map((p) => { const c = p.count ? p.count(sdk) : null; return { id: p.id, label: p.name, count: c ? c.n : undefined, tone: c?.tone }; });
  const click = useStripClick('bottom', cur?.id ?? '');
  if (!cur) return null;
  const P = cur.Panel;
  return (
    <>
      <Dock side="bottom" tabs={tabs} cur={cur.id}>
        <P key={cur.id} />
      </Dock>
      <Strip side="bottom" tabs={tabs} cur={cur.id} open={d.open && !focus} hidden={focus} onTab={click} />
    </>
  );
}
