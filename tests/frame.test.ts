import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { buildFrame, buildL2, tongueXs } from '../src/geom/frame';
import { difference, offset, pointInShape, rect, shapesArea, union } from '../src/geom/clip';
import { extractJoints } from '../src/geom/piecing/joints';
import type { Shape } from '../src/geom/types';

// A "C" of pocket around a 30 × 20 mm patch of frame that reaches the rest of the frame only
// through a slit of width `slit` on the right.
function cPocket(slit: number): Shape[] {
  return difference([rect(20, 10, 50, 40)], union([rect(30, 20, 30, 20), rect(59, 30 - slit / 2, 12, slit)]));
}

describe('L2 frame', () => {
  const p = defaultProject();

  it('cuts away a part of the frame that hangs by a thin neck', () => {
    const l2 = buildL2(p, 100, 60, cPocket(1.5));
    expect(l2.dropped.length).toBe(1);
    // the 30 × 20 patch (less the pocket clearance) goes, with its neck
    expect(shapesArea(l2.dropped)).toBeGreaterThan(29.6 * 19.6);
    expect(shapesArea(l2.dropped)).toBeLessThan(30 * 20 + 12 * 1.5);
    // what stays is one piece of frame
    expect(l2.region.length).toBe(1);
  });

  it('keeps it when the neck is wide enough, or when the check is off', () => {
    expect(buildL2(p, 100, 60, cPocket(6)).dropped).toEqual([]);
    const off = defaultProject();
    off.frame.minWeb = 0;
    expect(buildL2(off, 100, 60, cPocket(1.5)).dropped).toEqual([]);
  });

  it('pocket edges beside a cut-away part hold nothing', () => {
    const sil = cPocket(1.5);
    const voids = offset(buildL2(p, 100, 60, sil).dropped, p.fit.pocketGap + 0.05);
    const withWall = extractJoints(sil, sil);
    const without = extractJoints(sil, sil, voids);
    // the patch's 4 sides (~100 mm, less the slit) move from wall to counter
    expect(withWall.wall[0] - without.wall[0]).toBeGreaterThan(95);
    expect(without.counter[0] - withWall.counter[0]).toBeCloseTo(withWall.wall[0] - without.wall[0], 6);
  });

  describe('rounded tips', () => {
    // a letter with a V notched into its foot (like the gap between an M's legs): L2 fills the notch with a spike
    // (its sides in 0.5 mm steps: the lock rule classes each edge of a piece by its midpoint)
    const side = (a: { x: number; y: number }, b: { x: number; y: number }) => Array.from({ length: 54 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / 54, y: a.y + ((b.y - a.y) * i) / 54 }));
    const notched: Shape[] = [{ outer: [{ x: 20, y: 10 }, ...side({ x: 40, y: 10 }, { x: 50, y: 35 }), ...side({ x: 50, y: 35 }, { x: 60, y: 10 }), { x: 60, y: 10 }, { x: 80, y: 10 }, { x: 80, y: 50 }, { x: 20, y: 50 }], holes: [] }];
    const sharp = defaultProject();
    sharp.frame.cornerRadius = 0;
    const inL2 = (region: Shape[], x: number, y: number) => region.some((s) => pointInShape({ x, y }, s));

    it("trims L2's sharp spike back from the point to the corner radius", () => {
      // the spike's tip (about 44°) sits at y ≈ 34.7 past the pocket clearance; rounded to 1 mm it ends about 1.7 mm short of that
      const a = buildL2(sharp, 100, 60, notched);
      const b = buildL2(p, 100, 60, notched);
      expect(a.trimmed).toEqual([]);
      expect(inL2(a.region, 50, 34)).toBe(true);
      expect(inL2(b.region, 50, 34)).toBe(false);
      expect(inL2(b.region, 50, 32.5)).toBe(true);
      expect(b.trimmed.length).toBeGreaterThan(0);
      // only a crumb goes: the frame is still one piece with the same holes
      expect(b.region.length).toBe(1);
      expect(b.region[0].holes.length).toBe(a.region[0].holes.length);
      expect(shapesArea(a.region) - shapesArea(b.region)).toBeLessThan(2);
      expect(shapesArea(a.region) - shapesArea(b.region)).toBeCloseTo(shapesArea(b.trimmed), 1);
    });

    it("leaves L2's outer corners square, and a thin bridge between two pockets whole", () => {
      // two letters 1.5 mm apart: the strip of L2 between them joins the frame at both ends
      const pair = [rect(20, 10, 30, 40), rect(51.5, 10, 30, 40)];
      const a = buildL2(sharp, 100, 60, pair);
      const b = buildL2(p, 100, 60, pair);
      expect(inL2(b.region, 50.75, 30)).toBe(true);
      expect(b.region[0].holes.length).toBe(a.region[0].holes.length);
      expect(shapesArea(b.region)).toBeCloseTo(shapesArea(a.region), 3);
      const o = p.frame.overhang;
      expect(inL2(b.region, -o + 0.05, 0.05)).toBe(true);
      expect(inL2(b.region, 100 + o - 0.05, 60 - 0.05)).toBe(true);
    });

    it('pocket edges beside a trimmed tip hold nothing', () => {
      const l2 = buildL2(p, 100, 60, notched);
      const voids = offset(l2.trimmed, p.fit.pocketGap + 0.05);
      const withWall = extractJoints(notched, notched);
      const without = extractJoints(notched, notched, voids);
      // the last 1.7 mm or so of both sides of the notch
      expect(withWall.wall[0] - without.wall[0]).toBeGreaterThan(3);
      expect(withWall.wall[0] - without.wall[0]).toBeLessThan(8);
    });
  });
});

describe('L3 cover tongues', () => {
  const W = 120,
    H = 60;
  const l3 = (relief: number) => {
    const p = defaultProject();
    p.frame.tongue.count = 1;
    p.frame.tongue.relief = relief;
    const t = p.frame.tongue;
    return { t, region: buildFrame(p, W, H, [], []).parts.find((pt) => pt.id === 'L3')!.region };
  };
  const solid = (region: Shape[], x: number, y: number) => region.some((s) => pointInShape({ x, y }, s));

  it('ends each slot leg in a round relief hole on the bend line, outboard of the tongue', () => {
    const { t, region } = l3(2.5);
    const yRoot = H + t.tipGap + t.length;
    const l = W / 2 - t.width / 2,
      r = W / 2 + t.width / 2;
    // the hole: past the slot's outer edge on the bend line, and below the square end the slot used to have
    expect(solid(region, l - 2.2, yRoot)).toBe(false);
    expect(solid(region, r + 2.2, yRoot)).toBe(false);
    expect(solid(region, l - 1.25, yRoot + 1)).toBe(false);
    // the tongue's root keeps its full width, and the cover below the hole is whole
    expect(solid(region, l + 0.05, yRoot)).toBe(true);
    expect(solid(region, r - 0.05, yRoot)).toBe(true);
    expect(solid(region, l - 1.25, yRoot + 1.4)).toBe(true);
  });

  it('cuts square slot ends with relief off', () => {
    const { t, region } = l3(0);
    const yRoot = H + t.tipGap + t.length;
    const l = W / 2 - t.width / 2;
    expect(solid(region, l - 0.6, yRoot - 0.1)).toBe(false);
    expect(solid(region, l - 0.6, yRoot + 0.1)).toBe(true);
    expect(solid(region, l - 2.2, yRoot)).toBe(true);
  });
});

describe('spring tongues', () => {
  it('sit an inset in from the sides, leaving the middle of the strip clear', () => {
    const p = defaultProject();
    const t = p.frame.tongue;
    const W = 254;
    const xs = tongueXs(p, W);
    expect(xs.length).toBe(2);
    expect(xs[0] - t.width / 2).toBeCloseTo(t.inset, 6);
    expect(W - (xs[1] + t.width / 2)).toBeCloseTo(t.inset, 6);
    // the slots in L3 are where the tongues are: the middle of the strip is uncut
    const L3 = buildFrame(p, W, 150, [], []).parts.find((q) => q.id === 'L3')!;
    const yLeg = 150 + t.tipGap + t.length / 2;
    for (const x of xs)
      for (const lx of [x - t.width / 2 - t.slot / 2, x + t.width / 2 + t.slot / 2]) expect(L3.region.some((s) => pointInShape({ x: lx, y: yLeg }, s))).toBe(false);
    const strip = rect(xs[0] + t.width, 150, xs[1] - xs[0] - 2 * t.width, 20);
    expect(shapesArea(difference([strip], L3.region))).toBeLessThan(1e-6);
    // more spread evenly between; one sits in the middle
    p.frame.tongue.count = 3;
    expect(tongueXs(p, W)[1]).toBeCloseTo(W / 2, 6);
    p.frame.tongue.count = 1;
    expect(tongueXs(p, W)).toEqual([W / 2]);
  });

  it('can be turned off: no slots in L3, and the cover keeps its size', () => {
    const p = defaultProject();
    const W = 254;
    const on = buildFrame(p, W, 150, [], []);
    p.frame.tongue.on = false;
    expect(tongueXs(p, W)).toEqual([]);
    const off = buildFrame(p, W, 150, [], []);
    expect(off.cover).toEqual(on.cover);
    // the only holes left in L3 are the hanging holes; with the tongues on, their slots are holes too
    const l3Holes = (f: typeof on) => f.parts.find((q) => q.id === 'L3')!.region.reduce((n, s) => n + s.holes.length, 0);
    expect(l3Holes(off)).toBe(off.holes.length);
    expect(l3Holes(on)).toBeGreaterThan(off.holes.length);
  });
});
