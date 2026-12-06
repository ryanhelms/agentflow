/**
 * App part "console": the configuration console itself. It owns what the screen shows (view,
 * selection, panels, layouts, dialogs, the walk-through) and wires the other parts together:
 * the diagram's gestures become configuration commands, the stream's events become pulses.
 *
 * Panels are a seam (`console.panel`): the console plugs its own panels in the same way a plugin
 * does, so the bottom dock has no list of its own.
 *
 * GoF: Mediator (between diagram, config and stream), Memento (layouts), Command.
 * EIP: Wire Tap (the CLI log taps every command), Event-Driven Consumer.
 */
import type { ComponentType } from 'react';
import { command, createStore, definePart, event, seam, t, type PartContext, type Sdk } from '../sdk/core';
import { STEPS, stepOf, type ConfigApi, type Sel } from '../sdk/config';
import { lensSeam, nodeMoved, nodeRefused, pulseArrived, selectionChanged, type DiagramApi, type NodeRef } from '../sdk/diagram';
import type { StreamApi } from '../sdk/stream';
import type { DaemonApi } from './daemon';
import { activityLine, autonomyLine, rulesLine } from './graph';
import { stepFacts } from './walk';
import { BUILT_IN_PANELS } from './organisms/panels';
import { addNavigationGuard, draftGuard } from './navigation/guard';

/** The built-in pages. */
export type BuiltInView = 'overview' | 'settings' | 'plugins' | 'harnesses' | 'ai' | 'flow' | 'pipeline' | 'files' | 'sdk' | 'components';
/** The ID of a page: a built-in one, or one a plugin registered through the `console.screen` seam. */
export type View = string;
export interface ViewItem {
  id: View;
  name: string;
  icon: 'flow' | 'pipeline' | 'files' | 'plugin' | 'seam' | 'layers' | 'layout' | 'sliders' | 'term' | 'bolt';
  /** The first page of the flow editor: the rail draws a rule before it. */
  group?: boolean;
}
/**
 * Two builds, two lists. The demo build (`vite build --mode demo`) is the flow editor on example
 * data, with the example pages (SDK, Components, example plugins) that are hidden until they are
 * real. The console `agentflow ui` serves has the screens that came from the original
 * console, the Overview first, and then the flow editor.
 */
export const EXAMPLES = import.meta.env.MODE === 'demo';
const DEMO_VIEWS: [ViewItem, ...ViewItem[]] = [
  { id: 'flow', name: 'Flow', icon: 'flow' },
  { id: 'pipeline', name: 'Pipeline', icon: 'pipeline' },
  { id: 'files', name: 'Files', icon: 'files' },
  { id: 'plugins', name: 'Plugins', icon: 'plugin' },
  { id: 'sdk', name: 'SDK', icon: 'seam' },
  { id: 'components', name: 'Components', icon: 'layers' },
  // the screens of the real build, on example data
  { id: 'overview', name: 'Overview', icon: 'layout', group: true },
  { id: 'ai', name: 'AI sessions', icon: 'bolt' },
  // Real Settings screen on example data.
  { id: 'settings', name: 'Settings', icon: 'sliders' },
  { id: 'harnesses', name: 'Harnesses', icon: 'term' },
];
const REAL_VIEWS: [ViewItem, ...ViewItem[]] = [
  { id: 'overview', name: 'Overview', icon: 'layout' },
  { id: 'settings', name: 'Settings', icon: 'sliders' },
  { id: 'plugins', name: 'Plugins', icon: 'plugin' },
  { id: 'harnesses', name: 'Harnesses', icon: 'term' },
  { id: 'ai', name: 'AI sessions', icon: 'bolt' },
  { id: 'flow', name: 'Flow', icon: 'flow', group: true },
  { id: 'pipeline', name: 'Pipeline', icon: 'pipeline' },
  { id: 'files', name: 'Files', icon: 'files' },
];
export const VIEWS: [ViewItem, ...ViewItem[]] = EXAMPLES ? DEMO_VIEWS : REAL_VIEWS;
/** The page a console opens on when the address names none. */
export const HOME: View = VIEWS[0].id;
export type Side = 'right' | 'bottom';

export interface DockState { open: boolean; pin: boolean; tab: string; size: number }
export interface Layout { name: string; scope: 'built-in' | 'shared' | 'mine'; focus?: boolean; right?: DockState; bottom?: DockState }
export interface CliLine { cmd: string; mcp?: string; t: string; by: string }
export interface Walk { i: number; title: string; facts: string[]; done: boolean }

export interface ConsoleState {
  view: View;
  sel: Sel | null;
  focus: boolean;
  layout: string;
  right: DockState;
  bottom: DockState;
  /** The side opened last. */
  last: Side;
  dialog: { id: string; arg?: unknown } | null;
  palette: boolean;
  flash: { p: string; n: number } | null;
  shared: Layout[];
  mine: Layout[];
  cli: CliLine[];
  walk: Walk | null;
  /** Small choices on pages: open file, YAML file, diff on, event filter, plugin tab, SDK tab. */
  file: string;
  yfile: string;
  ydiff: boolean;
  evf: string;
  plugTab: string;
  sdkTab: string;
}

/** A panel for the bottom dock. Plugins add panels through the `console.panel` seam. */
export interface PanelItem {
  id: string;
  name: string;
  order: number;
  /** A count on the tab, with a tone when it needs attention. */
  count?: (sdk: Sdk) => { n: number; tone?: 'hot' | 'bad' } | null;
  /** Shown as a tooltip on the tab, such as the plugin it comes from. */
  from?: string;
  Panel: ComponentType;
}

/** The count on a rail entry. With `label` the count is also said in words after the page's name. */
export interface RailAttention { n: number; label?: string }

/** A page of the console with its rail entry. Pages are added through the `console.screen` seam. */
export interface ScreenItem extends ViewItem {
  /** Rail entries are drawn in ascending order. The built-in ones use 10, 20, 30 and so on. */
  order: number;
  Page: ComponentType;
  /** A React hook: what the rail entry counts, or null for no count. */
  useAttention?: () => RailAttention | null;
}

export const screenSeam = seam<ScreenItem>('console.screen', {
  title: 'Page of the console', seam: 'contribution', desc: 'Add a page with its rail entry, and optionally a count of what needs attention there.',
  fields: { id: t.string, name: t.string, order: t.number }, example: { id: 'deploys', name: 'Deploys', order: 45 },
});

export const panelSeam = seam<PanelItem>('console.panel', {
  title: 'Bottom panel', seam: 'contribution', desc: 'Add a tab to the bottom panel of the console.',
  fields: { id: t.string, name: t.string, order: t.number }, example: { id: 'cost', name: 'CI cost', order: 80 },
});

export const viewChanged = event('console.view.changed', { view: t.string },
  { title: 'Another page of the console was opened', visibility: 'private', delivery: 'transient', example: { view: 'pipeline' } });
export const layoutApplied = event('console.layout.applied', { name: t.string, scope: t.enum('built-in', 'shared', 'mine') },
  { title: 'A panel layout was applied', visibility: 'private', delivery: 'transient', example: { name: 'Review', scope: 'built-in' } });

const RIGHT: DockState = { open: true, pin: true, tab: 'inspector', size: 328 };
const BOTTOM: DockState = { open: true, pin: true, tab: 'changes', size: 232 };
/** The size a double-click on a panel's edge goes back to. */
export const DOCK_DEFAULT: Record<Side, number> = { right: RIGHT.size, bottom: BOTTOM.size };
/** The thickness of the strip of tabs on each edge. */
export const STRIP = 28;

/**
 * The smallest and largest size of a dock on a stage of this size: the side panel leaves the page
 * 200 pixels, the bottom panel 120. Sizes are stored as chosen and drawn clamped, so a window
 * that grows again gives the chosen size back.
 */
export function dockBounds(side: Side, stage: { w: number; h: number }): { min: number; max: number } {
  if (side === 'right') { const min = 280; return { min, max: Math.max(min, Math.min(620, stage.w - STRIP - 200)) }; }
  const min = 120;
  return { min, max: Math.max(min, stage.h - STRIP - 120) };
}
export const clampDock = (side: Side, size: number, stage: { w: number; h: number }): number => {
  const b = dockBounds(side, stage);
  return Math.round(Math.max(b.min, Math.min(b.max, size)));
};
export const BUILT_IN: Layout[] = [
  { name: 'Edit', scope: 'built-in', right: RIGHT, bottom: BOTTOM },
  { name: 'Review', scope: 'built-in', right: { ...RIGHT, open: false }, bottom: { ...BOTTOM, size: 340 } },
  { name: 'Focus', scope: 'built-in', focus: true },
];
const SHARED: Layout[] = [
  { name: 'Release day', scope: 'shared', right: { open: true, pin: true, tab: 'inspector', size: 340 }, bottom: { open: true, pin: true, tab: 'events', size: 260 } },
];

const KEY = 'af.layouts';
const readMine = (): Layout[] => { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
const writeMine = (l: Layout[]) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* private window: layouts last for this visit */ } };

/**
 * The docks as they were left, in this browser. An unpinned dock is stored closed: a reload
 * never opens a flyout over the page.
 */
const DOCKS = 'af.docks';
/** An unpinned dock is a strip of tabs until one is clicked, so it is never stored or applied open. */
const settled = (d: DockState): DockState => (d.pin ? { ...d } : { ...d, open: false });
const dockOf = (v: unknown, fallback: DockState): DockState => {
  const d = (v && typeof v === 'object' ? v : {}) as Partial<DockState>;
  return settled({
    open: typeof d.open === 'boolean' ? d.open : fallback.open,
    pin: typeof d.pin === 'boolean' ? d.pin : fallback.pin,
    tab: typeof d.tab === 'string' && d.tab ? d.tab : fallback.tab,
    size: typeof d.size === 'number' && Number.isFinite(d.size) && d.size > 0 ? Math.round(d.size) : fallback.size,
  });
};
const readDocks = (): { right: DockState; bottom: DockState; layout: string } => {
  try {
    const v = JSON.parse(localStorage.getItem(DOCKS) || 'null') as { right?: unknown; bottom?: unknown; layout?: unknown } | null;
    if (v && typeof v === 'object') return { right: dockOf(v.right, RIGHT), bottom: dockOf(v.bottom, BOTTOM), layout: typeof v.layout === 'string' && v.layout ? v.layout : 'Edit' };
  } catch { /* unreadable: start from the default layout */ }
  return { right: RIGHT, bottom: BOTTOM, layout: 'Edit' };
};
const writeDocks = (v: { right: DockState; bottom: DockState; layout: string }) => {
  try { localStorage.setItem(DOCKS, JSON.stringify({ right: settled(v.right), bottom: settled(v.bottom), layout: v.layout })); } catch { /* private window: the docks last for this visit */ }
};
const clock = () => new Date().toTimeString().slice(0, 8);
const builtIn = (v: string): boolean => VIEWS.some((x) => x.id === v);

/** Diagram references and configuration selections are the same things under two names. */
export const toRef = (s: Sel | null): NodeRef | null =>
  !s ? null : s.kind === 'step' ? { kind: 'node', id: s.id } : s.kind === 'role' ? { kind: 'socket', id: s.id } : s.kind === 'branch' ? { kind: 'lane', id: s.id } : null;
const toSel = (r: { kind?: string; id?: string }): Sel | null =>
  !r.kind || !r.id ? null : { kind: r.kind === 'node' ? 'step' : r.kind === 'socket' ? 'role' : 'branch', id: r.id };

function setup(ctx: PartContext) {
  const { port, sdk } = ctx;
  const cfg = ctx.use<ConfigApi>('config'), dg = ctx.use<DiagramApi>('diagram'), stream = ctx.use<StreamApi>('stream');
  // Providers and autonomy are addresses within Settings.
  const initialHash = location.hash.slice(1).split('?')[0];
  const start = initialHash === 'providers' || initialHash === 'autonomy' ? 'settings' : (initialHash || HOME);
  const docks = readDocks();
  const store = createStore<ConsoleState>({
    view: builtIn(start) ? start : HOME, sel: null, focus: false, layout: docks.layout,
    right: docks.right, bottom: docks.bottom, last: 'right', dialog: null, palette: false, flash: null,
    shared: SHARED, mine: readMine(), cli: [], walk: null,
    file: 'config', yfile: 'config', ydiff: false, evf: 'all', plugTab: 'installed', sdkTab: 'parts',
  });
  const s = () => store.get();
  const put = (p: Partial<ConsoleState>) => store.patch(p);
  const notify = (text: string, more: { ms?: number; action?: { label: string; command: string; input?: unknown } } = {}) => port.request('ui.toast', { text, ...more });

  /* the CLI log: a Wire Tap on every command that has a CLI line */
  ctx.onStop(sdk.bus.tapCommands((call, spec, ok, out) => {
    if (!ok || out === false || (out && typeof out === 'object' && (out as { ok?: boolean }).ok === false)) return;
    const cmd = spec.line ? spec.line(call.input) : null;
    if (!cmd) return;
    store.set((x) => ({ ...x, cli: [{ cmd, mcp: spec.mcp, t: clock(), by: call.owner }, ...x.cli].slice(0, 80) }));
  }));

  /* the console's lenses: what each step does under the rules, today's activity, and who may act */
  port.contribute(lensSeam, 'rules', { id: 'rules', name: 'Rules', from: 'console', line: (id: string) => rulesLine(cfg.model(), id) });
  port.contribute(lensSeam, 'activity', { id: 'activity', name: 'Activity', from: 'console', line: (id: string) => activityLine(dg.store.get().activity[id]) });
  port.contribute(lensSeam, 'autonomy', { id: 'autonomy', name: 'Autonomy', from: 'console', line: (id: string) => autonomyLine(cfg.model(), id) });

  /* the console's own panels go into the same seam plugins use */
  BUILT_IN_PANELS.forEach((p) => port.contribute(panelSeam, p.id, p));

  /* a navigation sent to this tab waits for a publication, and does not leave with a staged edit the browser could not store */
  addNavigationGuard(draftGuard(() => cfg.real()?.leaving() ?? { saveInProgress: false, hasUnsavedDrafts: false }));

  /* Mediator: the diagram reports, the console decides what it means for the configuration */
  port.subscribe(selectionChanged, (e) => {
    const sel = toSel(e.payload);
    if (sel) cfg.real()?.activate();
    const cur = s().sel;
    if (JSON.stringify(sel) === JSON.stringify(cur)) return;
    // jobs and files are not on the diagram: its selection reports never replace them
    if (cur && !toRef(cur)) return;
    put({ sel });
    if (sel) openDock('right', 'inspector');
  });
  port.subscribe(nodeMoved, (e) => {
    const { lane } = e.payload;
    if (cfg.real()) { cfg.setBase({ name: lane, label: 'Merge work into ' + lane }); return; }
    if (cfg.setBase({ name: lane, label: 'Merge work into ' + lane })) notify(`Work now merges into ${lane}.`, { action: { label: 'Undo', command: 'config.undo' } });
  });
  port.subscribe(nodeRefused, (e) => {
    const { lane, kind } = e.payload;
    notify(kind === 'release' || kind === 'hotfix' ? `Work cannot merge into ${lane}. It is a ${kind} branch.` : kind === 'work' ? 'Merge cannot land on a task branch.' : `Work cannot merge into ${lane}.`);
  });
  // every live event that names a step sends a pulse to it
  let lastSeen = '';
  ctx.onStop(stream.store.subscribe(() => {
    const e = stream.store.get().last;
    if (!e || e.id === lastSeen) return;
    lastSeen = e.id;
    const step = (e.payload as { step?: string }).step;
    if (step && STEPS.some((x) => x.id === step)) dg.pulse({ node: step });
  }));

  /* docks: a pinned dock takes space beside the page; an unpinned one is a strip of tabs on its edge and opens as a flyout */
  function openDock(side: Side, tab?: string) {
    const d = s()[side], next = { ...d, open: true, tab: tab || d.tab };
    // a pinned dock is part of the layout; a flyout over the page is not
    const custom = d.pin && (!d.open || d.tab !== next.tab || s().focus);
    put({ [side]: next, focus: false, last: side, ...(custom ? { layout: 'Custom' } : {}) } as Partial<ConsoleState>);
  }
  function closeDock(side: Side) {
    const d = s()[side];
    put({ [side]: { ...d, open: false }, last: side, ...(d.pin ? { layout: 'Custom' } : {}) } as Partial<ConsoleState>);
  }
  function hideFloating(only?: Side): boolean {
    let changed = false;
    (['right', 'bottom'] as Side[]).forEach((k) => {
      const d = s()[k];
      if ((!only || only === k) && d.open && !d.pin) { put({ [k]: { ...d, open: false } } as Partial<ConsoleState>); changed = true; }
    });
    return changed;
  }
  port.subscribe('diagram.pane.clicked', () => { hideFloating(); });
  // the docks as they are left are there after a reload
  let stored = { right: s().right, bottom: s().bottom, layout: s().layout };
  ctx.onStop(store.subscribe(() => {
    const x = s();
    if (x.right === stored.right && x.bottom === stored.bottom && x.layout === stored.layout) return;
    // focus mode is not stored, and neither is the name of the layout that turned it on
    stored = { right: x.right, bottom: x.bottom, layout: x.focus ? stored.layout : x.layout };
    writeDocks(stored);
  }));

  /* the walk-through: one example task, step by step, under the draft settings */
  let walkTimer: ReturnType<typeof setTimeout> | null = null;
  let walkWait: { close(): void } | null = null;
  const stopWalk = () => {
    if (walkTimer) clearTimeout(walkTimer);
    walkWait?.close();
    walkTimer = null; walkWait = null;
    if (s().walk) put({ walk: null });
  };
  ctx.onStop(stopWalk);
  const walkNext = (i: number) => {
    if (i >= STEPS.length) {
      const bad = cfg.diags().filter((d) => d.lvl === 'bad').length;
      put({ walk: { i, title: 'Finished', facts: [bad ? `${bad} setting${bad > 1 ? 's' : ''} would stop a save. See Checks.` : 'No rule blocked the task. Nothing was run or written.'], done: true } });
      walkTimer = setTimeout(stopWalk, 3200);
      return;
    }
    const st = STEPS[i];
    if (!st) return;
    let shown = false;
    const show = () => {
      if (shown || !s().walk) return;
      shown = true;
      walkWait?.close(); walkWait = null;
      put({ walk: { i, title: st.name, facts: stepFacts(cfg.model(), cfg.diags(), st), done: false } });
      walkTimer = setTimeout(() => walkNext(i + 1), 2100);
    };
    walkWait = port.subscribe(pulseArrived, (e) => { if (e.payload.node === st.id) show(); });
    dg.pulse({ node: st.id, ms: 640 });
    walkTimer = setTimeout(show, 1400);
  };

  const api = ctx.commands({
    go: command<{ view: string }, boolean>({
      title: 'Open a page of the console', fields: { view: t.string },
      run({ view }) {
        if (!builtIn(view) && !port.contributions(screenSeam).some((c) => c.item.id === view)) return false;
        if (s().view === view) return true;
        if (view !== 'flow') stopWalk();
        put({ view });
        // a new history entry, so back and forward move between pages
        try { if (location.hash.slice(1) !== view) history.pushState(null, '', '#' + view); } catch { /* the frame may refuse */ }
        port.publish(viewChanged, { view });
        return true;
      },
    }),
    select: command<{ kind?: Sel['kind']; id?: string }, void>({
      title: 'Select a step, provider, branch or job', desc: 'Opens it in the inspector. Without kind and id the selection is cleared.',
      fields: { kind: t.opt(t.enum('step', 'role', 'branch', 'job', 'file')), id: t.opt(t.string) },
      run({ kind, id } = {}) {
        const sel: Sel | null = kind && id ? { kind, id } : null;
        put({ sel });
        const ref = toRef(sel);
        dg.select(ref ? { kind: ref.kind, id: ref.id } : {});
        if (sel) openDock('right', 'inspector');
      },
    }),
    jump: command<{ path: string }, void>({
      title: 'Show a setting', desc: 'Selects what owns the setting, opens it and flashes the field.', fields: { path: t.string },
      run({ path }) {
        const m = cfg.model();
        const f = m.fieldDef(path);
        const own = f?.own;
        if (own && own.kind === 'file') { api.go({ view: 'files' }); put({ file: own.id }); }
        else if (own) { if (s().view !== 'flow' && s().view !== 'pipeline') api.go({ view: 'flow' }); api.select({ kind: own.kind, id: own.id }); }
        if (f?.adv) cfg.reveal({ key: path });
        put({ flash: { p: path, n: (s().flash?.n || 0) + 1 } });
      },
    }),
    flash: command<{ path: string }, void>({
      title: 'Flash a field that is already on screen', fields: { path: t.string },
      run({ path }) { put({ flash: { p: path, n: (s().flash?.n || 0) + 1 } }); },
    }),
    openDock: command<{ side: Side; tab?: string }, void>({
      title: 'Open a panel', fields: { side: t.enum('right', 'bottom'), tab: t.opt(t.string) },
      run({ side, tab }) { openDock(side, tab); },
    }),
    toggleDock: command<{ side: Side }, boolean>({
      title: 'Open or close a panel', fields: { side: t.enum('right', 'bottom') },
      run({ side }) {
        const open = !(s()[side].open && !s().focus);
        if (open) openDock(side); else closeDock(side);
        return open;
      },
    }),
    toggleTab: command<{ side: Side; tab: string }, void>({
      title: 'Show a panel tab, or close the panel when it is showing', fields: { side: t.enum('right', 'bottom'), tab: t.string },
      run({ side, tab }) {
        const d = s()[side];
        if (d.open && d.tab === tab && !s().focus) closeDock(side);
        else openDock(side, tab);
      },
    }),
    pin: command<{ side: Side }, boolean>({
      title: 'Pin a panel beside the page, or unpin it to the tabs on its edge',
      desc: 'A pinned panel is open and takes space. Unpinning collapses it to its edge, where its tabs open it over the page.',
      fields: { side: t.enum('right', 'bottom') },
      run({ side }) {
        const pin = !s()[side].pin;
        put({ [side]: { ...s()[side], pin, open: pin }, layout: 'Custom', ...(pin ? { focus: false } : {}) } as Partial<ConsoleState>);
        return pin;
      },
    }),
    resize: command<{ side: Side; size: number }, void>({
      title: 'Resize a panel', fields: { side: t.enum('right', 'bottom'), size: t.number },
      run({ side, size }) {
        if (!Number.isFinite(size)) return;
        // the page draws it no larger than the stage allows; the smallest size holds everywhere
        const min = side === 'right' ? 280 : 120;
        put({ [side]: { ...s()[side], size: Math.max(min, Math.round(size)) }, layout: 'Custom' } as Partial<ConsoleState>);
      },
    }),
    focus: command<{ on?: boolean }, boolean>({
      title: 'Focus mode', desc: 'Hides everything but the page.', fields: { on: t.opt(t.boolean) },
      run({ on } = {}) {
        const next = on === undefined ? !s().focus : on;
        put({ focus: next });
        if (next) notify('Focus mode. Press Esc to leave.', { ms: 2200 });
        return next;
      },
    }),
    hideFloating: command<{ side?: Side } | void, boolean>({
      title: 'Close panels that are open over the page', desc: 'Unpinned panels collapse to their edge. With a side, only that panel.',
      fields: { side: t.opt(t.enum('right', 'bottom')) },
      run: (i) => hideFloating(i ? i.side : undefined),
    }),
    applyLayout: command<{ name: string }, boolean>({
      title: 'Apply a panel layout', fields: { name: t.string },
      run({ name }) {
        const l = [...BUILT_IN, ...s().shared, ...s().mine].find((x) => x.name === name);
        if (!l) return false;
        if (l.focus) put({ focus: true, layout: l.name });
        else put({ focus: false, right: settled(l.right as DockState), bottom: settled(l.bottom as DockState), layout: l.name });
        port.publish(layoutApplied, { name: l.name, scope: l.scope });
        return true;
      },
    }),
    saveLayout: command<{ name: string; scope: 'shared' | 'mine' }, boolean>({
      title: 'Save the panel layout', desc: 'Mine stays in this browser. Shared goes into the repository for everyone.',
      write: true, cli: 'agentflow ui layout save NAME', mcp: 'agentflow_ui_layout', fields: { name: t.string, scope: t.enum('shared', 'mine') },
      line: (i) => (i.scope === 'shared' ? `agentflow ui layout save ${JSON.stringify(i.name)} --shared` : null),
      run({ name, scope }) {
        const n = name.trim();
        if (!n) return false;
        const l: Layout = { name: n, scope, right: settled(s().right), bottom: settled(s().bottom) };
        if (scope === 'shared') put({ shared: [...s().shared.filter((x) => x.name !== n), l] });
        else { const mine = [...s().mine.filter((x) => x.name !== n), l]; writeMine(mine); put({ mine }); }
        put({ layout: n });
        notify(scope === 'shared' ? `Layout ${n} is shared with this repository. Example.` : `Layout ${n} is saved in this browser.`);
        return true;
      },
    }),
    open: command<{ dialog: string; arg?: unknown }, void>({
      title: 'Open a dialog', fields: { dialog: t.string, arg: t.opt(t.any) },
      run({ dialog, arg }) {
        if (cfg.real() && (dialog === 'presets' || dialog === 'conflicts')) {
          notify('Example presets and conflicts are not available for repository files.');
          return;
        }
        // With a real daemon this dialog saves staged file edits only; settings are saved on the Settings page.
        if (dialog === 'save' && ctx.has('daemon') && ctx.use<DaemonApi>('daemon').store.get().real && !Object.keys(cfg.real()?.store.get().drafts || {}).length) {
          notify('There are no staged edits to save. Change settings on the Settings page.', { ms: 7000 });
          return;
        }
        put({ dialog: { id: dialog, arg }, palette: false });
      },
    }),
    close: command<void, void>({ title: 'Close the dialog', run() { put({ dialog: null }); } }),
    palette: command<{ open?: boolean }, void>({
      title: 'Open the command palette', fields: { open: t.opt(t.boolean) },
      run({ open } = {}) { put({ palette: open === undefined ? !s().palette : open }); },
    }),
    walk: command<void, boolean>({
      title: 'Walk one task through the draft', desc: 'Shows what each step would do under the draft settings. Nothing runs and nothing is written.',
      cli: 'agentflow simulate --task ID --draft', mcp: 'agentflow_simulate', line: () => 'agentflow simulate --task 482 --draft',
      run() {
        if (s().walk) { stopWalk(); return false; }
        api.go({ view: 'flow' });
        put({ walk: { i: -1, title: 'Starting', facts: [], done: false } });
        walkNext(0);
        return true;
      },
    }),
  });

  return {
    store,
    ...api,
    /** Small page choices that are not part of the contract. */
    put(p: Pick<Partial<ConsoleState>, 'file' | 'yfile' | 'ydiff' | 'evf' | 'plugTab' | 'sdkTab'>) { put(p); },
    /** Run any command on the bus, by name: fixes, notice actions and the palette use it. */
    run(name: string, input?: unknown): unknown { return port.request(name, input); },
    layouts(): Layout[] { return [...BUILT_IN, ...s().shared, ...s().mine]; },
    /** The pages, in rail order. */
    screens(): ScreenItem[] { return port.contributions(screenSeam).map((c) => c.item).sort((a, b) => a.order - b.order); },
    panels(): PanelItem[] { return port.contributions(panelSeam).map((c) => c.item).sort((a, b) => a.order - b.order); },
    stepOf,
  };
}

export type ConsoleApi = ReturnType<typeof setup>;

export const consolePart = definePart<ConsoleApi>({
  id: 'console',
  title: 'Configuration console',
  version: '0.1.0',
  desc: 'The console app: pages, panels, layouts and dialogs. It joins the diagram, the configuration and the stream.',
  kind: 'app',
  source: 'console',
  requires: ['ui', 'config', 'diagram', 'stream'],
  events: [viewChanged, layoutApplied],
  seams: [panelSeam, screenSeam],
  subscribes: ['diagram.selection.changed', 'diagram.node.moved', 'diagram.node.refused', 'diagram.pane.clicked', 'diagram.pulse.arrived'],
  setup,
});
