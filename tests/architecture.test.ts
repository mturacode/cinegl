import { describe, expect, it } from 'vitest';
import {
  archSchedule,
  autoLayout,
  bezier,
  edgeCurve,
  edgeProgress,
  flowParticle,
  layers,
  nodeReveal,
  revealOrder,
} from '../src/scene/architecture.js';

const n = (...ids: string[]) => ids.map((id) => ({ id }));
const e = (pairs: string) =>
  pairs.split(' ').map((p) => {
    const [from, to] = p.split('>') as [string, string];
    return { from, to };
  });
const opts = { cardW: 2, cardH: 0.8, gapX: 1, gapY: 0.5 };

describe('revealOrder', () => {
  it('follows edge order, source before target, then unconnected nodes in declaration order', () => {
    expect(revealOrder(n('z', 'c', 'b', 'a'), e('a>b b>c'))).toEqual(['a', 'b', 'c', 'z']);
  });
});

describe('layers', () => {
  it('uses the longest path, so a shortcut edge does not pull a node left', () => {
    const l = layers(n('a', 'b', 'c'), e('a>b b>c a>c'));
    expect([...l]).toEqual([['a', 0], ['b', 1], ['c', 2]]);
  });
  it('lays out a cycle by ignoring the edge that closes it', () => {
    const l = layers(n('a', 'b', 'c'), e('a>b b>c c>a'));
    expect([...l]).toEqual([['a', 0], ['b', 1], ['c', 2]]);
  });
});

describe('autoLayout', () => {
  it('places a chain left to right, centred on the origin', () => {
    const p = autoLayout(n('a', 'b', 'c'), e('a>b b>c'), opts);
    expect(p.get('a')).toEqual([-3, 0, 0]);
    expect(p.get('b')).toEqual([0, 0, 0]);
    expect(p.get('c')).toEqual([3, 0, 0]);
  });

  it('stacks a fan-out vertically in edge order and joins it again', () => {
    const p = autoLayout(n('agent', 'mcp', 'cli', 'rt'), e('agent>mcp agent>cli mcp>rt cli>rt'), opts);
    expect(p.get('mcp')).toEqual([0, 0.65, 0]);
    expect(p.get('cli')).toEqual([0, -0.65, 0]);
    expect(p.get('rt')).toEqual([3, 0, 0]);
  });

  it('keeps explicit positions and is a pure function of its input', () => {
    const nodes = [{ id: 'a' }, { id: 'b', at: [5, 5, 1] as [number, number, number] }, { id: 'c' }];
    const edges = e('a>b a>c');
    const p1 = autoLayout(nodes, edges, opts);
    const p2 = autoLayout(structuredClone(nodes), structuredClone(edges), opts);
    expect(p1.get('b')).toEqual([5, 5, 1]);
    expect([...p1]).toEqual([...p2]);
  });

  it('orders a layer by its parents so edges do not cross', () => {
    // reveal order puts x before y, but x hangs off the lower parent q: the barycentre pass swaps them
    const p = autoLayout(n('r', 'p', 'q', 'x', 'y'), e('r>p r>q q>x p>y'), opts);
    expect(p.get('p')![1]).toBeGreaterThan(p.get('q')![1]);
    expect(p.get('y')![1]).toBeGreaterThan(p.get('x')![1]);
  });
});

describe('archSchedule', () => {
  const nodes = n('a', 'b', 'c');
  it('draws each edge after its source appears and reveals the target as the edge lands', () => {
    const s = archSchedule(nodes, e('a>b b>c'), { revealAt: 0.3, edgeDuration: 0.6, budget: 0 });
    const [ab, bc] = s.edge as [{ start: number; end: number }, { start: number; end: number }];
    expect(s.node.get('a')).toBe(0.3);
    expect(ab.start).toBeGreaterThan(s.node.get('a')!);
    expect(s.node.get('b')).toBeCloseTo(ab.end - 0.08, 9);
    expect(bc.start).toBeGreaterThan(s.node.get('b')!);
    expect(s.node.get('c')).toBeCloseTo(bc.end - 0.08, 9);
  });

  it('compresses into the budget without changing the order', () => {
    const loose = archSchedule(nodes, e('a>b b>c'), { revealAt: 0.3, edgeDuration: 2, budget: 0 });
    const tight = archSchedule(nodes, e('a>b b>c'), { revealAt: 0.3, edgeDuration: 2, budget: 2 });
    expect(loose.end).toBeGreaterThan(2);
    expect(tight.end).toBe(2);
    const k = 2 / loose.end;
    expect(tight.edge[1]!.start).toBeCloseTo(loose.edge[1]!.start * k, 9);
  });
});

describe('reveal and flow math', () => {
  it('springs a node in from hidden to settled', () => {
    expect(nodeReveal(-1).alpha).toBe(0);
    expect(nodeReveal(5)).toEqual({ alpha: 1, scale: 1, lift: 0 });
    const mid = nodeReveal(0.3);
    expect(mid.scale).toBeGreaterThan(1); // the spring overshoots
  });

  it('draws an edge from 0 to 1 across its window', () => {
    const w = { start: 1, end: 2 };
    expect(edgeProgress(0.5, w)).toBe(0);
    expect(edgeProgress(1.5, w)).toBeCloseTo(0.5, 9);
    expect(edgeProgress(3, w)).toBe(1);
  });

  it('starts curves on the facing card sides', () => {
    const c = edgeCurve([0, 0, 0], [3, 0, 0], 2, 0.8);
    expect(c[0]).toEqual([1, 0, 0]);
    expect(c[3]).toEqual([2, 0, 0]);
    const v = edgeCurve([0, 0, 0], [0, -3, 0], 2, 0.8);
    expect(v[0]).toEqual([0, -0.4, 0]);
    expect(v[3]).toEqual([0, -2.6, 0]);
    expect(bezier(c, 0)).toEqual(c[0]);
    expect(bezier(c, 1)).toEqual(c[3]);
  });

  it('moves particles only after the edge is drawn, wrapping along it', () => {
    expect(flowParticle(0.2, 1, 2, 1, 2).alpha).toBe(0);
    const a = flowParticle(0.2, 3, 2, 1, 2); // 1 s at 1 unit/s on a 2-unit edge: +0.5
    expect(a.u).toBeCloseTo(0.7, 9);
    expect(a.alpha).toBeGreaterThan(0);
    expect(flowParticle(0.2, 4, 2, 1, 2).u).toBeCloseTo(0.2, 9); // wrapped
  });
});
