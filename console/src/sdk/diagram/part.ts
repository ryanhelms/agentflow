/**
 * SDK part "diagram": the lane diagram as a control that any application can embed.
 *
 * It needs only the interface kit. It knows lanes, nodes, sockets and lenses, and nothing about
 * agentflow configuration: the application hands it a model and listens to what happens on it.
 * Others can call it ("diagram, select this node"), listen to it, and add lenses through its seam.
 *
 * GoF: Observer (state), Command, Strategy (lenses). EIP: Event Message for every gesture.
 */
import { command, createStore, definePart, event, seam, t, type Outcome, type PartContext } from '../core';
import type { LensItem, NodeRef } from './types';

const TEXT = t.opt(t.doc(t.string, 'One line for people.'));
const KIND = t.enum('node', 'socket', 'lane');

export const selectionChanged = event('diagram.selection.changed', { kind: t.opt(KIND), id: t.opt(t.string) },
  { title: 'The selection on the diagram changed', desc: 'Without kind and id, nothing is selected.', delivery: 'transient', example: { kind: 'node', id: 'merge' } });
export const paneClicked = event('diagram.pane.clicked', {}, { title: 'The empty canvas was clicked', delivery: 'transient', example: {} });
export const lensChanged = event('diagram.lens.changed', { lens: t.string }, { title: 'Another lens was chosen', delivery: 'transient', example: { lens: 'autonomy' } });
export const nodeMoved = event('diagram.node.moved', { node: t.string, lane: t.string, from: t.string, text: TEXT },
  { title: 'A node was moved to another lane', desc: 'The diagram only reports the move. The owner of the data decides what it means.', example: { node: 'merge', lane: 'develop', from: 'main' } });
export const nodeRefused = event('diagram.node.refused', { node: t.string, lane: t.string, kind: t.opt(t.string), text: TEXT },
  { title: 'A lane did not accept a node', delivery: 'transient', example: { node: 'merge', lane: 'release/*', kind: 'release' } });
export const pulseArrived = event('diagram.pulse.arrived', { node: t.string }, { title: 'A pulse reached its node', delivery: 'transient', example: { node: 'commit' } });

export const lensSeam = seam<LensItem>('diagram.lens', {
  title: 'Lens', seam: 'contribution', desc: 'Add one more way to read the same diagram. A lens sets the line under each node.',
  fields: { id: t.string, name: t.string, from: t.opt(t.string) }, example: { id: 'cost', name: 'Cost', from: 'plugin ci-cost' },
});

export interface DiagramState {
  lens: string;
  orient: 'auto' | 'h' | 'v';
  /** Phone: show the whole graph, not only the lanes the work runs through. */
  wide: boolean;
  zoom: number;
  selected: NodeRef | null;
  /** The latest pulse sent to each node. */
  pulses: Record<string, { n: number; ms: number }>;
  /** How often each node was reached today, and when last. */
  activity: Record<string, { n: number; t: string }>;
}

/** What the mounted diagram gives its part, so that commands can act on the real view. */
export interface DiagramView {
  fit(): void;
  zoomBy(factor: number): void;
  vertical(): boolean;
  /** The lane a node sits on. */
  laneOf(node: string): string | null;
  lane(id: string): { accepts: boolean; kind?: string; title: string } | null;
  has(ref: NodeRef): boolean;
}

const clock = () => { const d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'); };

function setup(ctx: PartContext) {
  const { port } = ctx;
  const store = createStore<DiagramState>({ lens: 'rules', orient: 'auto', wide: false, zoom: 1, selected: null, pulses: {}, activity: {} });
  let view: DiagramView | null = null;
  let pulses = 0;

  const lenses = (): LensItem[] => port.contributions(lensSeam).map((c) => c.item);
  // a lens that leaves (its plugin was turned off) must not stay chosen
  const off = ctx.sdk.catalog.subscribe(() => {
    const list = lenses(), first = list[0];
    if (first && !list.some((l) => l.id === store.get().lens)) store.patch({ lens: first.id });
  });
  ctx.onStop(off);

  const api = ctx.commands({
    select: command<{ kind?: NodeRef['kind']; id?: string }, boolean>({
      title: 'Select a node, a socket or a lane',
      desc: 'Without kind and id the selection is cleared. Answers whether the diagram has such an item.',
      fields: { kind: t.opt(KIND), id: t.opt(t.string) },
      run({ kind, id } = {}) {
        const next: NodeRef | null = kind && id ? { kind, id } : null;
        if (next && view && !view.has(next)) return false;
        const cur = store.get().selected;
        if ((cur && next && cur.kind === next.kind && cur.id === next.id) || (!cur && !next)) return true;
        store.patch({ selected: next });
        port.publish(selectionChanged, next ? { kind: next.kind, id: next.id } : {});
        return true;
      },
    }),
    setLens: command<{ lens: string }, boolean>({
      title: 'Choose a lens', fields: { lens: t.string },
      run({ lens }) {
        if (!lenses().some((l) => l.id === lens)) return false;
        if (store.get().lens === lens) return true;
        store.patch({ lens });
        port.publish(lensChanged, { lens });
        return true;
      },
    }),
    fit: command<void, void>({ title: 'Fit the diagram to the screen', run() { view?.fit(); } }),
    toggleWide: command<void, void>({ title: 'Show the whole graph, or the working lanes', run() { store.set((s) => ({ ...s, wide: !s.wide })); view?.fit(); } }),
    zoom: command<{ factor: number }, void>({ title: 'Zoom in or out', fields: { factor: t.number }, run({ factor }) { view?.zoomBy(factor); } }),
    turn: command<void, 'h' | 'v'>({
      title: 'Turn the diagram', desc: 'Switches between left to right and top to bottom.',
      run() { const next = view && view.vertical() ? 'h' : 'v'; store.patch({ orient: next }); return next; },
    }),
    pulse: command<{ node: string; ms?: number }, void>({
      title: 'Send a pulse to a node', desc: 'Shows that something reached the node. The Activity lens counts them.',
      fields: { node: t.string, ms: t.opt(t.number) },
      run({ node, ms }) {
        store.set((s) => {
          const a = s.activity[node] || { n: 0, t: '' };
          return { ...s, pulses: { ...s.pulses, [node]: { n: ++pulses, ms: ms || 700 } }, activity: { ...s.activity, [node]: { n: a.n + 1, t: clock() } } };
        });
        // nobody is drawing the pulse: it arrives at once
        if (!view) port.publish(pulseArrived, { node });
      },
    }),
    moveNode: command<{ node: string; lane: string }, Outcome>({
      title: 'Move a node to another lane',
      desc: 'The same as dragging it. A lane that does not accept the node refuses, and nothing changes.',
      fields: { node: t.string, lane: t.string },
      run({ node, lane }) {
        if (!view) return { ok: false, reason: 'The diagram is not on the screen.' };
        const from = view.laneOf(node), target = view.lane(lane);
        if (!from || !target) return { ok: false, reason: 'There is no such node or lane.' };
        if (from === lane) return { ok: true };
        if (!target.accepts) {
          port.publish(nodeRefused, { node, lane, kind: target.kind, text: `${node} cannot go on ${target.title}` });
          return { ok: false, reason: `${target.title} does not accept ${node}.` };
        }
        port.publish(nodeMoved, { node, lane, from, text: `${node} moved from ${from} to ${lane}` });
        return { ok: true };
      },
    }),
  });

  return {
    store,
    lenses,
    ...api,
    /** The mounted diagram registers itself. Returns the function that removes it. */
    attach(v: DiagramView): () => void { view = v; return () => { if (view === v) view = null; }; },
    zoomed(zoom: number): void { if (Math.abs(store.get().zoom - zoom) > 0.004) store.patch({ zoom }); },
    arrived(node: string): void { port.publish(pulseArrived, { node }); },
    paneClicked(): void { port.publish(paneClicked, {}); },
  };
}

export type DiagramApi = ReturnType<typeof setup>;

export const diagramPart = definePart<DiagramApi>({
  id: 'diagram',
  title: 'Diagram',
  version: '0.1.0',
  desc: 'The lane diagram on React Flow: lanes, nodes, sockets, lenses, selection and moves.',
  requires: ['ui'],
  events: [selectionChanged, paneClicked, lensChanged, nodeMoved, nodeRefused, pulseArrived],
  seams: [lensSeam],
  setup,
});
