import { clamp01, EASES, ease } from './easing.js';
import type { ArchEdgeSpec, ArchNodeSpec } from './schema.js';
import { fract, type Vec3 } from './timeline.js';

// Pure layout and timing for the `architecture` clip. No DOM, no three: unit-tested in Node.

type NodeLike = Pick<ArchNodeSpec, 'id' | 'at'>;
type EdgeLike = Pick<ArchEdgeSpec, 'from' | 'to'>;

/** Order nodes appear in: walk the edges in order (source, then target), then any unconnected nodes. */
export function revealOrder(nodes: readonly NodeLike[], edges: readonly EdgeLike[]): string[] {
  const ids = new Set(nodes.map((n) => n.id));
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (ids.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  for (const e of edges) {
    push(e.from);
    push(e.to);
  }
  for (const n of nodes) push(n.id);
  return out;
}

/**
 * Layer of every node: longest path from a source, following edges. Edges that close a cycle
 * (found by a DFS in reveal order, edges in declaration order) are ignored, so cycles still lay out.
 */
export function layers(nodes: readonly NodeLike[], edges: readonly EdgeLike[]): Map<string, number> {
  const order = revealOrder(nodes, edges);
  const out = new Map<string, number>(order.map((id) => [id, 0]));
  const adj = new Map<string, number[]>(order.map((id) => [id, []]));
  edges.forEach((e, i) => adj.get(e.from)?.push(i));
  const state = new Map<string, 1 | 2>();
  const back = new Set<number>();
  const visit = (id: string) => {
    state.set(id, 1);
    for (const i of adj.get(id) ?? []) {
      const to = edges[i]!.to;
      if (!out.has(to)) continue;
      const s = state.get(to);
      if (s === 1) back.add(i);
      else if (s === undefined) visit(to);
    }
    state.set(id, 2);
  };
  for (const id of order) if (!state.has(id)) visit(id);
  // longest path on the remaining DAG: n relaxation passes always converge
  for (let pass = 0; pass < order.length; pass++) {
    let changed = false;
    edges.forEach((e, i) => {
      if (back.has(i) || !out.has(e.from) || !out.has(e.to)) return;
      const want = out.get(e.from)! + 1;
      if (want > out.get(e.to)!) {
        out.set(e.to, want);
        changed = true;
      }
    });
    if (!changed) break;
  }
  return out;
}

export interface LayoutOptions {
  cardW: number;
  cardH: number;
  gapX: number;
  gapY: number;
}

/**
 * Layered left-to-right layout, centred on the origin. Inside a layer, nodes sit in reveal order,
 * then one barycentre pass pulls each node next to the nodes that feed it (fewer crossings).
 * Nodes with an explicit `at` keep it.
 */
export function autoLayout(nodes: readonly NodeLike[], edges: readonly EdgeLike[], o: LayoutOptions): Map<string, Vec3> {
  const order = revealOrder(nodes, edges);
  const rank = new Map(order.map((id, i) => [id, i]));
  const layerOf = layers(nodes, edges);
  const count = Math.max(...layerOf.values()) + 1;
  const cols: string[][] = Array.from({ length: count }, () => []);
  for (const id of order) cols[layerOf.get(id)!]!.push(id);

  const slot = new Map<string, number>();
  cols[0]!.forEach((id, i) => slot.set(id, i));
  for (let l = 1; l < count; l++) {
    const col = cols[l]!;
    const key = new Map<string, number>();
    col.forEach((id, i) => {
      const preds = edges.filter((e) => e.to === id && layerOf.get(e.from) === l - 1).map((e) => slot.get(e.from)!);
      const prevSize = cols[l - 1]!.length;
      // map predecessor slots into this column's index range so both kinds of key compare
      const scale = prevSize > 1 ? (col.length - 1) / (prevSize - 1) : 0;
      key.set(id, preds.length ? (preds.reduce((a, b) => a + b, 0) / preds.length) * scale : i);
    });
    col.sort((a, b) => key.get(a)! - key.get(b)! || rank.get(a)! - rank.get(b)!);
    col.forEach((id, i) => slot.set(id, i));
  }

  const stepX = o.cardW + o.gapX;
  const stepY = o.cardH + o.gapY;
  const out = new Map<string, Vec3>();
  cols.forEach((col, l) => {
    col.forEach((id, i) => out.set(id, [round((l - (count - 1) / 2) * stepX), round(((col.length - 1) / 2 - i) * stepY), 0]));
  });
  for (const n of nodes) if (n.at) out.set(n.id, [n.at[0], n.at[1], n.at[2]]);
  return out;
}

export interface ScheduleOptions {
  revealAt: number;
  edgeDuration: number;
  /** latest local time the reveal may end at; the whole schedule is compressed to fit. 0 = no limit */
  budget: number;
}

export interface ArchSchedule {
  /** clip-local time each node starts its spring */
  node: Map<string, number>;
  /** clip-local [start, end] of each edge's draw-on, in edge order */
  edge: { start: number; end: number }[];
  end: number;
}

export const NODE_GAP = 0.25;
export const NODE_SETTLE = 0.35;
export const EDGE_GAP = 0.12;
export const NODE_REVEAL = 0.9;

/**
 * Edges draw in declaration order once their source has appeared; a target appears as the first
 * edge reaching it lands. Unconnected nodes and sources come in NODE_GAP apart.
 */
export function archSchedule(nodes: readonly NodeLike[], edges: readonly EdgeLike[], o: ScheduleOptions): ArchSchedule {
  const node = new Map<string, number>();
  let cursor = o.revealAt;
  const appear = (id: string) => {
    if (!node.has(id)) {
      node.set(id, cursor);
      cursor += NODE_GAP;
    }
    return node.get(id)!;
  };
  let prev = -Infinity;
  const edge = edges.map((e) => {
    const start = Math.max(appear(e.from) + NODE_SETTLE, prev + EDGE_GAP);
    const end = start + o.edgeDuration;
    prev = start;
    if (!node.has(e.to)) {
      node.set(e.to, end - 0.08);
      cursor = Math.max(cursor, end - 0.08 + NODE_GAP);
    }
    return { start, end };
  });
  for (const n of nodes) appear(n.id);

  let end = 0;
  for (const s of node.values()) end = Math.max(end, s + NODE_REVEAL);
  for (const e of edge) end = Math.max(end, e.end);
  if (o.budget > 0 && end > o.budget) {
    const k = o.budget / end;
    for (const [id, s] of node) node.set(id, s * k);
    for (const e of edge) {
      e.start *= k;
      e.end *= k;
    }
    end = o.budget;
  }
  return { node, edge, end };
}

/** Spring-in of a node `dt` seconds after it starts: scale overshoots a little, alpha is quick. */
export function nodeReveal(dt: number): { alpha: number; scale: number; lift: number } {
  if (dt <= 0) return { alpha: 0, scale: 0.6, lift: -0.25 };
  const s = EASES.spring(clamp01(dt / NODE_REVEAL));
  return { alpha: ease('easeOutCubic', dt / 0.3), scale: 0.6 + 0.4 * s, lift: 0.25 * (s - 1) };
}

/** Draw-on progress of an edge, 0..1. */
export function edgeProgress(local: number, e: { start: number; end: number }): number {
  return ease('easeInOutCubic', (local - e.start) / Math.max(1e-6, e.end - e.start));
}

/** Cubic Bézier control points from the side of card `a` facing `b` to the facing side of `b`. */
export function edgeCurve(a: Vec3, b: Vec3, cardW: number, cardH: number, bulge = 0.15): [Vec3, Vec3, Vec3, Vec3] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (Math.abs(dx) / cardW >= Math.abs(dy) / cardH) {
    const s = dx >= 0 ? 1 : -1;
    const p0: Vec3 = [a[0] + (s * cardW) / 2, a[1], a[2]];
    const p3: Vec3 = [b[0] - (s * cardW) / 2, b[1], b[2]];
    const k = Math.max(0.3, Math.abs(p3[0] - p0[0]) * 0.5);
    return [p0, [p0[0] + s * k, p0[1], p0[2] + bulge], [p3[0] - s * k, p3[1], p3[2] + bulge], p3];
  }
  const s = dy >= 0 ? 1 : -1;
  const p0: Vec3 = [a[0], a[1] + (s * cardH) / 2, a[2]];
  const p3: Vec3 = [b[0], b[1] - (s * cardH) / 2, b[2]];
  const k = Math.max(0.25, Math.abs(p3[1] - p0[1]) * 0.5);
  return [p0, [p0[0], p0[1] + s * k, p0[2] + bulge], [p3[0], p3[1] - s * k, p3[2] + bulge], p3];
}

export function bezier(c: readonly [Vec3, Vec3, Vec3, Vec3], u: number): Vec3 {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const d = 3 * v * u * u;
  const e = u * u * u;
  return [0, 1, 2].map((k) => a * c[0][k]! + b * c[1][k]! + d * c[2][k]! + e * c[3][k]!) as Vec3;
}

export function curveLength(c: readonly [Vec3, Vec3, Vec3, Vec3], steps = 32): number {
  let len = 0;
  let p = c[0];
  for (let i = 1; i <= steps; i++) {
    const q = bezier(c, i / steps);
    len += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    p = q;
  }
  return len;
}

/**
 * Position (0..1 along the edge) and alpha of one flow particle. Pure in its inputs: `phase` comes
 * from the seeded PRNG once, everything else from the frame time.
 */
export function flowParticle(phase: number, local: number, edgeEnd: number, speed: number, length: number): { u: number; alpha: number } {
  const since = local - edgeEnd;
  if (since <= 0 || length <= 0) return { u: 0, alpha: 0 };
  const u = fract(phase + (since * speed) / length);
  const ends = smooth(0, 0.1, u) * (1 - smooth(0.88, 1, u));
  return { u, alpha: ends * clamp01(since / 0.4) };
}

function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
