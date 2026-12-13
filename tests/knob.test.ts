import { describe, expect, it } from 'vitest';
import { rect, segDist2 } from '../src/geom/clip';
import type { Pt } from '../src/geom/types';
import { extractJoints } from '../src/geom/piecing/joints';
import { buildCut, classicEdge, CutContext, drawCut, knobWidths, minKnobJoint, type CutParams } from '../src/geom/piecing/knobs';
import { makeSig, provePair, proveChiral } from '../src/geom/proof';
import { Rng } from '../src/geom/rng';

const LIM = { minNeck: 3, minWall: 1.6, lockMargin: 1.2 };
const EDGE: CutParams = { tab: { T: 2.6, b: 0.4, c: 0.3, d: -0.4, h: 2.25, v: 3 }, a: 0.6, e: -0.4, p: 0, q: 0, flipSide: false };
const tabOf = (p: CutParams, L: number) => {
  const e = classicEdge(L, p);
  return e.pts.slice(e.k0, e.k1 + 1).map((q) => ({ x: q.x, y: q.y - p.tab!.c }));
};

const move = (pts: Pt[], th: number, dx: number, dy: number, flip = false): Pt[] =>
  pts.map((p) => {
    const x = flip ? -p.x : p.x;
    return { x: Math.cos(th) * x - Math.sin(th) * p.y + dx, y: Math.sin(th) * x + Math.cos(th) * p.y + dy };
  });

const twoSquares = (L: number) => {
  const pieces = [rect(0, 0, 30, L), rect(30, 0, 30, L)];
  const adj = extractJoints(pieces, [rect(0, 0, 60, L)]);
  return { pieces, adj, ctx: new CutContext(adj, pieces, LIM) };
};

describe('curved cuts', () => {
  it('places curved knobbed cuts on joints of usable length', () => {
    for (const L of [14, 20, 30]) {
      const { adj, ctx } = twoSquares(L);
      expect(adj.joints.length).toBe(1);
      expect(adj.matched[0]).toBe(true);
      const rng = new Rng(1);
      let ok = 0;
      for (let t = 0; t < 60; t++) if (buildCut(adj.joints[0], drawCut(rng, LIM, L, true), ctx)) ok++;
      expect(ok).toBeGreaterThan(20);
    }
  });

  it('keeps the cut inside the two pieces, a wall away from the outside edges, and curved', () => {
    const L = 22;
    const { adj, ctx } = twoSquares(L);
    const j = adj.joints[0];
    const rng = new Rng(3);
    let checked = 0,
      wavy = 0;
    for (let t = 0; t < 40; t++) {
      const cut = buildCut(j, drawCut(rng, LIM, L, true), ctx);
      if (!cut) continue;
      checked++;
      expect(cut.curve[0]).toEqual(j.pts[0]);
      expect(cut.curve[cut.curve.length - 1]).toEqual(j.pts[j.pts.length - 1]);
      let maxDev = 0;
      for (const p of cut.curve.slice(1, -1)) {
        expect(p.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(L);
        maxDev = Math.max(maxDev, Math.abs(p.x - 30));
      }
      // the tab reaches well into the receiver; the bows alone move the cut too
      expect(maxDev).toBeGreaterThan(2.5);
      const bowOnly = cut.curve.filter((p) => !cut.knob!.outline.some((q) => segDist2(p, q, q) < 1e-12));
      if (Math.max(...bowOnly.map((p) => Math.abs(p.x - 30))) > 0.3) wavy++;
    }
    expect(checked).toBeGreaterThan(10);
    expect(wavy).toBeGreaterThan(0.7 * checked);
  });

  it('draws classic tabs with a neck at least the minimum and a locking head', () => {
    const rng = new Rng(5);
    for (const L of [10, 12, 20, 30, 45])
      for (let t = 0; t < 40; t++) {
        const p = drawCut(rng, LIM, L, true);
        const w = knobWidths(tabOf(p, L));
        expect(w.neck).toBeGreaterThanOrEqual(LIM.minNeck - 0.05);
        expect(w.head - w.neck).toBeGreaterThan(LIM.lockMargin);
      }
  });
});

describe('shortest joint that takes a knob', () => {
  it('has no fixed floor: small limits allow knobs on joints under 8 mm, and they can be built', () => {
    const lim = { minNeck: 1.5, minWall: 1, lockMargin: 0.6 };
    const L = minKnobJoint(lim);
    expect(L).toBeLessThan(8);
    expect(L).toBeGreaterThan(2 * lim.minWall + lim.minNeck + lim.lockMargin);
    // it still grows with every limit
    expect(minKnobJoint({ ...lim, minNeck: 2 })).toBeGreaterThan(L);
    expect(minKnobJoint({ ...lim, minWall: 1.5 })).toBeGreaterThan(L);
    expect(minKnobJoint({ ...lim, lockMargin: 2 })).toBeGreaterThan(L);
    // a joint a little longer than it takes knobs that meet the limits
    const len = 1.1 * L;
    const pieces = [rect(0, 0, 30, len), rect(30, 0, 30, len)];
    const adj = extractJoints(pieces, [rect(0, 0, 60, len)]);
    const ctx = new CutContext(adj, pieces, lim);
    const rng = new Rng(2);
    let ok = 0;
    for (let t = 0; t < 80; t++) {
      const cut = buildCut(adj.joints[0], drawCut(rng, lim, len, true, Math.min(1, t / 40)), ctx);
      if (cut?.knob) ok++;
    }
    expect(ok).toBeGreaterThan(0);
  });
});

describe('uniqueness proof soundness', () => {
  const shape = tabOf(EDGE, 20);
  const stats = { evals: 0 };

  it('never proves a shape apart from a rotated, translated copy of itself', () => {
    const A = makeSig(shape, true);
    for (const [th, dx, dy] of [
      [0.3, 5, -2],
      [2.1, -40, 13],
      [-1.2, 0.5, 0.5],
    ]) {
      const B = makeSig(move(shape, th, dx, dy), true);
      expect(provePair(A, B, 0.5, false, stats).ok).toBe(false);
    }
  });

  it('never proves a shape apart from its flipped copy when flips are allowed', () => {
    const A = makeSig(shape, true);
    const B = makeSig(move(shape, 0.7, 3, 9, true), true);
    expect(provePair(A, B, 0.5, true, stats).ok).toBe(false);
  });

  it('rejects a mirror-symmetric cut as non-chiral', () => {
    const sym: CutParams = { tab: { T: 2.6, b: 0, c: 0.3, d: 0, h: 2.25, v: 3 }, a: 0.8, e: 0.8, p: 0, q: 0, flipSide: false };
    const s = makeSig(classicEdge(20, sym).pts, false);
    expect(proveChiral(s, 0.5, stats).ok).toBe(false);
  });

  it('proves a real off-centre cut chiral', () => {
    const { adj, ctx } = twoSquares(22);
    const rng = new Rng(11);
    let proved = 0;
    for (let t = 0; t < 12; t++) {
      const cut = buildCut(adj.joints[0], drawCut(rng, LIM, 22, true), ctx);
      if (cut && proveChiral(makeSig(cut.curve, false), 0.75, stats).ok) proved++;
    }
    expect(proved).toBeGreaterThan(3);
  });
});
