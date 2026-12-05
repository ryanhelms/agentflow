import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useOnViewportChange, useReactFlow, type Edge, type Node, type NodeChange } from '@xyflow/react';
import { usePart, useStore } from '../../core';
import { reducedMotion } from '../atoms/retrigger';
import { NH, NW, SH, computeLayout, forkPath, geo, laneAt, mixLayout, pickVert, segPath, stretchFor, viewFor, wirePath, type Layout, type Pt } from '../layout';
import { BayNode } from '../molecules/BayNode';
import { LaneNode } from '../molecules/LaneNode';
import { PathEdge } from '../molecules/PathEdge';
import { SocketNode } from '../molecules/SocketNode';
import { StepNode } from '../molecules/StepNode';
import { WireEdge } from '../molecules/WireEdge';
import type { DiagramApi } from '../part';
import type { GLane, GraphModel, NodeRef } from '../types';

const nodeTypes = { step: StepNode, sock: SocketNode, lane: LaneNode, bay: BayNode };
const edgeTypes = { path: PathEdge, wire: WireEdge };
const QUIET = { focusable: false, selectable: false, deletable: false, reconnectable: false } as const;

export interface DiagramProps {
  model: GraphModel;
  /** Nothing can be moved. */
  readOnly?: boolean;
  phone?: boolean;
  /** A walk-through is running: the path is dashed and moving. */
  walking?: boolean;
  id?: string;
  label?: string;
}

interface Frame { layout: Layout; tweening: boolean; swap: boolean }

/** Moves from the drawn layout to a new one over a few frames, so nodes, lanes and paths travel together. */
function useLayoutTween(target: Layout, key: string, ready: boolean) {
  const [frame, setFrame] = useState<Frame>({ layout: target, tweening: false, swap: false });
  const cur = useRef<Layout>(target);
  const to = useRef(target);
  to.current = target;
  const raf = useRef(0);
  const started = useRef(false);
  const run = useCallback((from: Layout, next: Layout) => {
    cancelAnimationFrame(raf.current);
    if (reducedMotion()) { cur.current = next; setFrame({ layout: next, tweening: false, swap: false }); return; }
    const swap = from.vert !== next.vert, t0 = performance.now(), dur = swap ? 460 : 340;
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - t, 4);
      if (t < 1) {
        const mid = mixLayout(from, next, e);
        cur.current = mid;
        setFrame({ layout: mid, tweening: true, swap });
        raf.current = requestAnimationFrame(tick);
      } else { cur.current = next; setFrame({ layout: next, tweening: false, swap: false }); }
    };
    cur.current = from;
    setFrame({ layout: from, tweening: true, swap });
    raf.current = requestAnimationFrame(tick);
  }, []);
  useLayoutEffect(() => {
    // until the canvas has a size there is nothing to move from
    if (!ready || !started.current) { started.current = ready; cancelAnimationFrame(raf.current); cur.current = target; setFrame({ layout: target, tweening: false, swap: false }); return; }
    run(cur.current, target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return { ...frame, restartFrom: (from: Layout) => run(from, to.current) };
}

function Flow({ model, readOnly, phone, walking, id, label }: DiagramProps) {
  const api = usePart<DiagramApi>('diagram');
  const orient = useStore(api.store, (s) => s.orient);
  const selected = useStore(api.store, (s) => s.selected);
  const pulses = useStore(api.store, (s) => s.pulses);
  const rf = useReactFlow();
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<NodeRef | null>(null);
  const [drag, setDrag] = useState<{ node: string; pos: Pt; over: string | null } | null>(null);
  const [deny, setDeny] = useState<{ node: string; n: number } | null>(null);
  const [hot, setHot] = useState<{ node: string; n: number } | null>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const fitOn = useRef(true);
  const stretch = useRef<[number, number]>([1, 1]);
  const lastLanes = useRef(new Map<string, GLane>());
  const counter = useRef(0);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let raf = 0;
    const read = () => { const r = el.getBoundingClientRect(); setSize((s) => (Math.abs(s.w - r.width) < 1 && Math.abs(s.h - r.height) < 1 ? s : { w: r.width, h: r.height })); };
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(read); });
    ro.observe(el);
    read();
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  const ready = size.w >= 50 && size.h >= 50;
  const vert = pickVert(model, orient, size.w, size.h);
  if (fitOn.current) stretch.current = stretchFor(model, vert, size.w, size.h, !!phone);
  const shape = [model.lanes.map((l) => l.id).join(','), model.nodes.map((n) => n.id + '@' + n.lane).join(','), model.sockets.map((s) => s.id).join(','), model.base, model.work].join('|');
  const key = `${shape}|${vert ? 'v' : 'h'}|${stretch.current[0]}|${stretch.current[1]}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const target = useMemo(() => computeLayout(model, vert, stretch.current[0], stretch.current[1]), [key]);
  const tween = useLayoutTween(target, key, ready);
  const L: Layout = drag ? { ...tween.layout, nodes: { ...tween.layout.nodes, [drag.node]: drag.pos } } : tween.layout;
  model.lanes.forEach((l) => lastLanes.current.set(l.id, l));

  const live = useRef({ model, target, size, phone: !!phone, L, drag });
  live.current = { model, target, size, phone: !!phone, L, drag };

  const fit = useCallback((anim: boolean) => {
    const { target: t, size: s, phone: ph } = live.current;
    if (s.w < 50 || s.h < 50) return;
    if (!fitOn.current) { fitOn.current = true; bump(); }
    const v = viewFor(t, s.w, s.h, ph, api.store.get().wide);
    rf.setViewport({ x: v.x, y: v.y, zoom: v.k }, { duration: anim && !reducedMotion() ? 240 : 0 });
    api.zoomed(v.k);
  }, [api, rf]);

  const fitted = useRef(false);
  useEffect(() => {
    if (!ready || !fitOn.current) return;
    fit(fitted.current);
    fitted.current = true;
  }, [key, size.w, size.h, ready, fit]);
  // turning the diagram always fits it again
  useEffect(() => { if (fitted.current) { fitOn.current = true; bump(); } }, [orient]);

  useEffect(() => api.attach({
    fit: () => fit(true),
    zoomBy: (f) => { fitOn.current = false; rf.zoomTo(Math.max(0.2, Math.min(2, rf.getZoom() * f)), { duration: reducedMotion() ? 0 : 240 }); },
    vertical: () => live.current.target.vert,
    laneOf: (node) => live.current.model.nodes.find((n) => n.id === node)?.lane || null,
    lane: (lane) => { const l = live.current.model.lanes.find((x) => x.id === lane); return l ? { accepts: !!l.accepts, kind: l.kind, title: l.title } : null; },
    has: (ref) => (ref.kind === 'node' ? live.current.model.nodes.some((n) => n.id === ref.id) : ref.kind === 'socket' ? live.current.model.sockets.some((s) => s.id === ref.id) : live.current.model.lanes.some((l) => l.id === ref.id)),
  }), [api, fit, rf]);

  const land = useCallback((node: string) => { setHot({ node, n: ++counter.current }); api.arrived(node); }, [api]);
  // a pulse that cannot be drawn (the graph is moving, or the tab is hidden) arrives at once
  const drawing = ready && !tween.tweening && !document.hidden;
  const seen = useRef<Record<string, number>>({});
  useEffect(() => {
    for (const node in pulses) {
      const pulse = pulses[node];
      if (!pulse) continue;
      const n = pulse.n;
      if (seen.current[node] === n) continue;
      const first = seen.current[node] === undefined && !fitted.current;
      seen.current[node] = n;
      if (!drawing && !first) land(node);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulses]);

  /* wires: from the selection, and lighter from the pointer */
  const wires = useMemo(() => {
    if (tween.tweening || drag) return [] as [string, string, boolean][];
    const pairs: [string, string, boolean][] = [];
    const add = (t: NodeRef | null, strong: boolean) => {
      if (!t) return;
      if (t.kind === 'node') model.sockets.forEach((s) => { if (s.nodes.includes(t.id)) pairs.push([s.id, t.id, strong]); });
      else if (t.kind === 'socket') (model.sockets.find((s) => s.id === t.id)?.nodes || []).forEach((n) => pairs.push([t.id, n, strong]));
    };
    add(selected && selected.kind !== 'lane' ? selected : null, true);
    add(hover, false);
    const done = new Set<string>();
    return pairs.filter(([s, n]) => {
      const k = s + '>' + n, sock = model.sockets.find((x) => x.id === s);
      if (done.has(k) || !sock || sock.off || !L.nodes[n] || !L.socks[s]) return false;
      done.add(k);
      return true;
    });
  }, [model, selected, hover, tween.tweening, drag, L]);
  const used = new Set<string>();
  wires.forEach(([s, n]) => { used.add('s:' + s); used.add('n:' + n); });

  const { P, mc } = geo(L);
  const isSel = (kind: NodeRef['kind'], nid: string) => !!selected && selected.kind === kind && selected.id === nid;
  const nodes: Node[] = [];
  for (const laneId in L.lanes) {
    const ln = L.lanes[laneId], info = lastLanes.current.get(laneId);
    if (!info || !ln) continue;
    const gone = !model.lanes.some((l) => l.id === laneId);
    const w = L.vert ? ln.c1 - ln.c0 : L.m1, h = L.vert ? L.m1 : ln.c1 - ln.c0;
    const lab = L.vert ? { x: ln.c - 46 - ln.c0, y: -56 } : { x: 0, y: (laneId === L.work ? ln.c + 33 : ln.c - 21) - ln.c0 };
    nodes.push({
      id: 'lane:' + laneId, type: 'lane', position: L.vert ? { x: ln.c0, y: 0 } : { x: 0, y: ln.c0 }, width: w, height: h, measured: { width: w, height: h },
      draggable: false, selectable: false, focusable: false, zIndex: -1, style: { pointerEvents: 'none', opacity: tween.swap ? 0 : ln.a },
      data: { lane: laneId, title: info.title, note: info.note, locked: info.locked, dashed: info.dashed, vert: L.vert, line: ln.c - ln.c0, lab, selected: !gone && isSel('lane', laneId), ok: !!drag && !!info.accepts, over: !!drag && drag.over === laneId && !!info.accepts, label: info.label || info.title },
    });
  }
  const b0 = P(L.first - L.nm / 2, L.bus), bl = L.vert ? { x: L.bus + 18, y: -30 } : { x: 0, y: L.bus - 19 };
  nodes.push({
    id: 'bay', type: 'bay', position: { x: 0, y: 0 }, width: 1, height: 1, measured: { width: 1, height: 1 }, draggable: false, selectable: false, focusable: false, zIndex: -1, style: { pointerEvents: 'none' },
    data: { title: model.bay, vert: L.vert, bus: { x: b0.x, y: b0.y, len: L.span * L.pitch + L.nm }, lab: bl },
  });
  for (const n of model.nodes) {
    const p = L.nodes[n.id];
    if (!p) continue;
    const dragging = !!drag && drag.node === n.id;
    nodes.push({
      id: n.id, type: 'step', position: { x: p.x - NW / 2, y: p.y - NH / 2 }, width: NW, height: NH, measured: { width: NW, height: NH },
      draggable: !!n.movable && !readOnly && !tween.tweening, selectable: false, focusable: false, zIndex: dragging ? 4 : 1,
      data: { title: n.title, over: n.over, sub: n.sub, subTone: n.subTone, mark: n.mark, selected: isSel('node', n.id), used: used.has('n:' + n.id) && !isSel('node', n.id), hot: hot && hot.node === n.id ? hot.n : 0, deny: deny && deny.node === n.id ? deny.n : 0, movable: !!n.movable && !readOnly, moveTip: n.moveTip || 'Drag to another lane', dragging, label: n.label },
    });
  }
  for (const s of model.sockets) {
    const p = L.socks[s.id];
    if (!p) continue;
    nodes.push({
      id: s.id, type: 'sock', position: { x: p.x - NW / 2, y: p.y - SH / 2 }, width: NW, height: SH, measured: { width: NW, height: SH }, draggable: false, selectable: false, focusable: false, zIndex: 1,
      data: { title: s.title, value: s.value, off: s.off, mark: s.mark, selected: isSel('socket', s.id), used: used.has('s:' + s.id) && !isSel('socket', s.id), label: s.label },
    });
  }

  const edges: Edge[] = [];
  const pulseOf = (node: string) => (drawing ? pulses[node] || null : null);
  const first = model.nodes[0], baseLane = L.lanes[L.base];
  if (first && baseLane && L.nodes[first.id] && !tween.swap) {
    edges.push({ id: 'fork', type: 'path', source: 'lane:' + L.base, target: first.id, ...QUIET, data: { d: forkPath(L, first.id), dot: P(L.fork, baseLane.c), sim: walking, pulse: pulseOf(first.id), onArrive: () => land(first.id) } });
  }
  if (!tween.swap) {
    for (let i = 0; i < model.nodes.length - 1; i++) {
      const a = model.nodes[i], b = model.nodes[i + 1], pa = a && L.nodes[a.id];
      if (!a || !b || !pa || !L.nodes[b.id]) continue;
      let ways: { x: number; y: number; text: string; end?: boolean }[] | undefined;
      if (!tween.tweening && !drag && a.lane !== b.lane) {
        const ia = L.order.indexOf(a.lane), ib = L.order.indexOf(b.lane), M = mc(pa);
        ways = [];
        for (let k = Math.min(ia, ib) + 1; k < Math.max(ia, ib); k++) {
          const lane = model.lanes[k], ln = lane && L.lanes[lane.id];
          if (!lane || !ln) continue;
          const at = P(M.m, ln.c);
          ways.push({ x: at.x, y: at.y, text: lane.way || lane.title, end: L.vert });
        }
      }
      edges.push({ id: 'seg:' + a.id, type: 'path', source: a.id, target: b.id, ...QUIET, data: { d: segPath(L, a.id, b.id), sim: walking, ways, pulse: pulseOf(b.id), onArrive: () => land(b.id) } });
    }
  }
  wires.forEach(([s, n, strong]) => {
    edges.push({ id: `wire:${s}>${n}`, type: 'wire', source: s, target: n, ...QUIET, data: { d: wirePath(L, s, n, model.sockets.findIndex((x) => x.id === s), model.sockets.length), hot: strong } });
  });

  const onNodesChange = (changes: NodeChange[]) => {
    for (const ch of changes) {
      if (ch.type !== 'position' || !ch.position || !ch.dragging) continue;
      const base = tween.layout.nodes[ch.id];
      if (!base) continue;
      const pos = tween.layout.vert ? { x: ch.position.x + NW / 2, y: base.y } : { x: base.x, y: ch.position.y + NH / 2 };
      setDrag({ node: ch.id, pos, over: laneAt(tween.layout, tween.layout.vert ? pos.x : pos.y) });
    }
  };
  const onNodeDragStop = () => {
    const d = live.current.drag;
    if (!d) return;
    const from = live.current.L, lane = d.over, was = model.nodes.find((n) => n.id === d.node)?.lane;
    setDrag(null);
    tween.restartFrom(from);
    if (!lane || lane === was) return;
    const out = api.moveNode({ node: d.node, lane });
    if (!out.ok) setDeny({ node: d.node, n: ++counter.current });
  };
  const onNodeClick = (e: MouseEvent, node: Node) => {
    if (node.type === 'step') api.select({ kind: 'node', id: node.id });
    else if (node.type === 'sock') api.select({ kind: 'socket', id: node.id });
    else if (node.type === 'lane' && (e.target as Element).closest('.lanelab')) api.select({ kind: 'lane', id: String((node.data as { lane: string }).lane) });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const t = (e.target as HTMLElement).closest('.node,.sock') as HTMLElement | null;
    if (!t) return;
    const isNode = t.classList.contains('node'), ids = isNode ? model.nodes.map((n) => n.id) : model.sockets.map((s) => s.id), i = ids.indexOf(t.dataset.id || ''), v = target.vert;
    const el = (cls: string, nid?: string) => (nid ? (wrap.current?.querySelector(`.${cls}[data-id="${CSS.escape(nid)}"]`) as HTMLElement | null) : null);
    let n: HTMLElement | null = null;
    if (e.key === (v ? 'ArrowDown' : 'ArrowRight')) n = el(isNode ? 'node' : 'sock', ids[Math.min(ids.length - 1, i + 1)]);
    else if (e.key === (v ? 'ArrowUp' : 'ArrowLeft')) n = el(isNode ? 'node' : 'sock', ids[Math.max(0, i - 1)]);
    else if (e.key === (v ? 'ArrowRight' : 'ArrowDown') && isNode) n = el('sock', model.sockets.find((s) => s.nodes.includes(t.dataset.id || ''))?.id);
    else if (e.key === (v ? 'ArrowLeft' : 'ArrowUp') && !isNode) n = el('node', model.sockets.find((s) => s.id === t.dataset.id)?.nodes[0]);
    if (n && n !== t) { e.preventDefault(); n.focus(); n.click(); }
  };

  // The zoom as a custom property, so a style can keep a label on the canvas large enough to tap.
  useOnViewportChange({ onChange: (vp) => { wrap.current?.style.setProperty('--dg-zoom', String(vp.zoom)); } });

  return (
    <div ref={wrap} className="af-diagram" onKeyDown={onKeyDown} onDoubleClick={(e) => { if ((e.target as Element).classList.contains('react-flow__pane')) fit(true); }}>
      <ReactFlow
        id={id}
        aria-label={label}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={onNodeClick}
        onNodeDragStart={(_, node) => { setHover(null); const p = tween.layout.nodes[node.id]; if (p) setDrag({ node: node.id, pos: p, over: laneAt(tween.layout, tween.layout.vert ? p.x : p.y) }); }}
        onNodeDragStop={onNodeDragStop}
        onNodeMouseEnter={(_, node) => { if (drag) return; if (node.type === 'step') setHover({ kind: 'node', id: node.id }); else if (node.type === 'sock') setHover({ kind: 'socket', id: node.id }); }}
        onNodeMouseLeave={() => setHover(null)}
        onPaneClick={() => { if (walking) return; api.paneClicked(); api.select({}); }}
        onMove={(e, vp) => { if (e) fitOn.current = false; api.zoomed(vp.zoom); }}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        disableKeyboardA11y
        nodeDragThreshold={6}
        nodeClickDistance={5}
        paneClickDistance={5}
        autoPanOnNodeDrag={false}
        zIndexMode="manual"
        panOnScroll
        zoomOnScroll={false}
        zoomOnDoubleClick={false}
        minZoom={0.2}
        maxZoom={2}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        attributionPosition="top-right"
      >
        <Background variant={BackgroundVariant.Lines} gap={24} lineWidth={1} />
      </ReactFlow>
    </div>
  );
}

/**
 * The lane diagram. An organism: it reads the diagram part's state, runs its commands and reports
 * what people do on it. It draws with React Flow: steps, sockets and lanes are nodes, the task's
 * path and the wires are edges.
 */
export function Diagram(props: DiagramProps) {
  return (
    <ReactFlowProvider>
      <Flow {...props} />
    </ReactFlowProvider>
  );
}
