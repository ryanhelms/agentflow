/**
 * Layout of the lane diagram. Pure geometry: `m` runs along the flow, `c` runs across the lanes,
 * and `P` maps the two to x and y for either orientation. Nothing here touches the DOM.
 */
import type { GraphModel } from './types';

export const NW = 132, NH = 56, SH = 44;

export interface Pt { x: number; y: number }
export interface LaneBox { c: number; c0: number; c1: number; a: number }

export interface Layout {
  vert: boolean;
  st: number;
  sm: number;
  nm: number;
  nc: number;
  pitch: number;
  first: number;
  /** Steps along the flow, less one. */
  span: number;
  lanes: Record<string, LaneBox>;
  nodes: Record<string, Pt>;
  socks: Record<string, Pt>;
  order: string[];
  base: string;
  work: string;
  end: number;
  m1: number;
  bus: number;
  fork: number;
  box: { x0: number; y0: number; x1: number; y1: number };
}

export function computeLayout(g: GraphModel, vert: boolean, st = 1, sm = 1): Layout {
  const nm = vert ? NH : NW, nc = vert ? NW : NH, pitch = (vert ? 86 : 146) * sm, first = vert ? 74 : 126;
  const occupied = new Set<string>(g.nodes.map((n) => n.lane));
  const span = Math.max(g.nodes.length, g.sockets.length, 1) - 1;
  const P = (m: number, c: number): Pt => (vert ? { x: c, y: m } : { x: m, y: c });
  const lanes: Record<string, LaneBox> = {};
  let c = vert ? 0 : 6;
  for (const b of g.lanes) {
    const o = occupied.has(b.id), band = (o ? nc + 28 : vert ? 96 : 34) * st, size = band + (o && b.id === g.work && !vert ? 14 : 0);
    lanes[b.id] = { c: o || vert ? c + band / 2 : c + band - 8, c0: c, c1: c + size, a: 1 };
    c += size;
  }
  const end = c, m1 = first + span * pitch + nm / 2 + 30, bus = c + 24, fork = first - nm / 2 - 38;
  const sc = bus + 18 + (vert ? NW / 2 : SH / 2);
  const nodes: Record<string, Pt> = {}, socks: Record<string, Pt> = {};
  g.nodes.forEach((n, i) => { nodes[n.id] = P(first + i * pitch, (lanes[n.lane] || { c: 0 }).c); });
  g.sockets.forEach((s, i) => { socks[s.id] = P(first + i * pitch, sc); });
  const far = sc + (vert ? NW / 2 : SH / 2) + 6;
  return {
    vert, st, sm, nm, nc, pitch, first, span, lanes, nodes, socks, order: g.lanes.map((b) => b.id), base: g.base, work: g.work, end, m1, bus, fork,
    box: vert ? { x0: -6, y0: -60, x1: far, y1: m1 } : { x0: -6, y0: 0, x1: m1, y1: far },
  };
}

/** A layout part of the way from A to B, for the move between two layouts. */
export function mixLayout(A: Layout, B: Layout, t: number): Layout {
  const m = (a: number, b: number) => a + (b - a) * t;
  const L: Layout = { ...B, lanes: {}, nodes: {}, socks: {} };
  for (const [k, b] of Object.entries(B.nodes)) { const a = A.nodes[k] || b; L.nodes[k] = { x: m(a.x, b.x), y: m(a.y, b.y) }; }
  for (const [k, b] of Object.entries(B.socks)) { const a = A.socks[k] || b; L.socks[k] = { x: m(a.x, b.x), y: m(a.y, b.y) }; }
  if (A.vert !== B.vert) { L.lanes = B.lanes; return L; }
  for (const k of new Set([...Object.keys(A.lanes), ...Object.keys(B.lanes)])) {
    const a = A.lanes[k], b = B.lanes[k], one = b || a;
    if (!one) continue;
    L.lanes[k] = a && b ? { c: m(a.c, b.c), c0: m(a.c0, b.c0), c1: m(a.c1, b.c1), a: 1 } : { ...one, a: b ? t : 1 - t };
  }
  L.end = m(A.end, B.end); L.bus = m(A.bus, B.bus); L.m1 = m(A.m1, B.m1); L.fork = m(A.fork, B.fork);
  return L;
}

export function geo(L: Layout) {
  const P = (m: number, c: number): Pt => (L.vert ? { x: c, y: m } : { x: m, y: c });
  const mc = (p: Pt) => (L.vert ? { m: p.y, c: p.x } : { m: p.x, c: p.y });
  const pt = (m: number, c: number) => { const p = P(m, c); return p.x.toFixed(1) + ' ' + p.y.toFixed(1); };
  return { P, mc, pt };
}

/** The path from one node to the next. It turns once, with a small corner, when the two sit on different lanes. */
export function segPath(L: Layout, a: string, b: string): string {
  const na = L.nodes[a], nb = L.nodes[b];
  if (!na || !nb) return '';
  const { mc, pt } = geo(L), A = mc(na), B = mc(nb), nm = L.nm, nc = L.nc;
  if (Math.abs(A.c - B.c) < 1) return `M${pt(A.m + nm / 2, A.c)}L${pt(B.m - nm / 2, B.c)}`;
  const d = Math.sign(B.c - A.c), r = 10;
  return `M${pt(A.m, A.c + (d * nc) / 2)}L${pt(A.m, B.c - d * r)}Q${pt(A.m, B.c)} ${pt(A.m + r, B.c)}L${pt(B.m - nm / 2, B.c)}`;
}

/** The path from the base lane into the first node. */
export function forkPath(L: Layout, first: string): string {
  const n0 = L.nodes[first];
  if (!n0) return '';
  const { mc, pt } = geo(L), S0 = mc(n0), bc = (L.lanes[L.base] || { c: S0.c }).c, d = Math.sign(S0.c - bc) || 1, r = 10;
  if (Math.abs(S0.c - bc) < 1) return `M${pt(L.fork, bc)}L${pt(S0.m - L.nm / 2, S0.c)}`;
  return `M${pt(L.fork, bc)}L${pt(L.fork, S0.c - d * r)}Q${pt(L.fork, S0.c)} ${pt(L.fork + r, S0.c)}L${pt(S0.m - L.nm / 2, S0.c)}`;
}

/** A wire from a socket up to a node, along the bus line. `index` and `count` spread parallel wires apart. */
export function wirePath(L: Layout, sock: string, node: string, index: number, count: number): string {
  const s0 = L.socks[sock], n0 = L.nodes[node];
  if (!s0 || !n0) return '';
  const { mc, pt } = geo(L), S0 = mc(s0), N = mc(n0), off = (index - (count - 1) / 2) * 6;
  return `M${pt(S0.m + off, S0.c - (L.vert ? NW / 2 : SH / 2))}L${pt(S0.m + off, L.bus)}L${pt(N.m + off, L.bus)}L${pt(N.m + off, N.c + L.nc / 2)}`;
}

export function fitScale(L: Layout, w: number, h: number): number {
  return Math.min((w - 32) / (L.box.x1 - L.box.x0), (h - 98) / (L.box.y1 - L.box.y0), 1.25);
}

/** Vertical when that shows the graph larger by a clear margin. */
export function pickVert(g: GraphModel, orient: 'auto' | 'h' | 'v', w: number, h: number): boolean {
  if (orient !== 'auto') return orient === 'v';
  if (w < 50) return false;
  return fitScale(computeLayout(g, true), w, h) > fitScale(computeLayout(g, false), w, h) * 1.12;
}

/** Lanes spread to use the free space across the flow, so the graph fills the canvas at any size. */
export function stretchFor(g: GraphModel, vert: boolean, w: number, h: number, phone: boolean): [number, number] {
  if (w < 50 || h < 50 || phone) return [1, 1];
  const L = computeLayout(g, vert, 1, 1), bw = L.box.x1 - L.box.x0, bh = L.box.y1 - L.box.y0, aw = w - 32, ah = h - 98, k = Math.min(aw / bw, ah / bh, 1.25);
  const fc = vert ? aw / k - bw : ah / k - bh, fm = vert ? ah / k - bh : aw / k - bw, lanes = L.end - (vert ? 0 : 6), q = (x: number) => Math.round(x * 50) / 50;
  return [q(Math.max(1, Math.min(1.8, 1 + (fc * 0.8) / lanes))), q(Math.max(1, Math.min(vert ? 1.45 : 1.12, 1 + (fm * 0.8) / (Math.max(L.span, 1) * L.pitch))))];
}

/** The viewport that shows the whole graph, or on a phone the lanes the work runs through at a readable size. */
export function viewFor(L: Layout, w: number, h: number, phone: boolean, wide: boolean): { x: number; y: number; k: number } {
  const baseLane = L.lanes[L.base];
  if (phone && L.vert && !wide && baseLane) {
    const x0 = baseLane.c0 - 10, hh = L.box.y1 - L.box.y0, k = Math.max(0.2, Math.min((w - 16) / (L.box.x1 - x0), (h - 98) / hh, 1.15));
    return { k, x: 8 - x0 * k, y: 50 + Math.max(0, (h - 98 - hh * k) / 2) - L.box.y0 * k };
  }
  const k = Math.max(0.2, fitScale(L, w, h)), bw = (L.box.x1 - L.box.x0) * k, bh = (L.box.y1 - L.box.y0) * k;
  return { k, x: (w - bw) / 2 - L.box.x0 * k, y: 50 + Math.max(0, (h - 98 - bh) / 2) - L.box.y0 * k };
}

/** The lane under a point across the lanes. */
export function laneAt(L: Layout, c: number): string | null {
  for (const [k, ln] of Object.entries(L.lanes)) { if (c >= ln.c0 && c < ln.c1) return k; }
  return null;
}
