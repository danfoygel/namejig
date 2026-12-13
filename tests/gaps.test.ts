import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { buildFrame, buildL2, scrapCuts } from '../src/geom/frame';
import { betweenLetterGaps, gapIslands, roundTips } from '../src/geom/gaps';
import { difference, intersect, offset, rect, shapeArea, shapesArea, shapesBBox, union } from '../src/geom/clip';
import { extractJoints } from '../src/geom/piecing/joints';
import type { Shape } from '../src/geom/types';

// Two "letters": an O (with its own counter) and a C whose arms reach the O, enclosing a space
// between them.
const O: Shape[] = difference([rect(50, 10, 30, 40)], [rect(58, 18, 14, 24)]);
const C: Shape[] = difference([rect(10, 10, 45, 40)], [rect(18, 18, 37, 24)]);
const glyphs = [O, C];
const sil = union([...O, ...C]);

describe('gaps between letters', () => {
  it('tells a space enclosed between letters from a counter of one letter', () => {
    expect(sil.length).toBe(1);
    expect(sil[0].holes.length).toBe(2);
    const gaps = betweenLetterGaps(sil, glyphs);
    expect(gaps.length).toBe(1);
    expect(shapesArea(gaps)).toBeCloseTo(32 * 24, 0);
  });

  it('cuts each gap as an L2 island, with its size and no neck when it has none', () => {
    const p = defaultProject();
    const l2 = buildL2(p, 100, 60, sil, glyphs);
    // the space between the letters, then the O's counter: both glued into the pocket
    expect(l2.gaps.length).toBe(2);
    const [g, counter] = l2.gaps;
    expect(g.inLetter).toBeFalsy();
    expect(counter.inLetter).toBe(true);
    expect(counter.w).toBeCloseTo(14 - 2 * p.fit.pocketGap, 1);
    expect(counter.h).toBeCloseTo(24 - 2 * p.fit.pocketGap, 1);
    expect(g.w).toBeCloseTo(32 - 2 * p.fit.pocketGap, 1);
    expect(g.h).toBeCloseTo(24 - 2 * p.fit.pocketGap, 1);
    expect(g.neck).toBeNull();
    expect(g.thick).toBeCloseTo(24 - 2 * p.fit.pocketGap, 1);
    // it is a part of its own on the cut list, cut from the L2 stock; the frame is just the frame
    expect(l2.region).not.toContain(g.shape);
    const parts = buildFrame(p, 100, 60, sil, [], l2).parts;
    const gaps = parts.filter((x) => x.role === 'gap');
    expect(gaps).toMatchObject([
      { id: 'G1', label: 'Gap 1', region: [g.shape] },
      { id: 'G2', label: 'Gap 2', region: [counter.shape] },
    ]);
  });

  it("cuts the gaps, counters included, out of L2's pocket scrap in place", () => {
    const p = defaultProject();
    const l2 = buildL2(p, 100, 60, sil, glyphs);
    expect(l2.gaps.every((g) => g.inPocket)).toBe(true);
    // L2 and the gap parts share the adhesive sheet by default, so they are cut in place; nested on
    // their own when they are cut from another sheet
    expect(p.materials.assign.gap).toBe(p.materials.assign.L2);
    p.materials.assign.gap = 'clear';
    const own = buildFrame(p, 100, 60, sil, [], l2).parts;
    for (const x of own.filter((x) => x.role === 'gap')) expect(x.within).toBeUndefined();
    p.materials.assign.gap = p.materials.assign.L2;
    const parts = buildFrame(p, 100, 60, sil, [], l2).parts;
    for (const x of parts.filter((x) => x.role === 'gap')) expect(x.within).toBe('L2');
    const cuts = scrapCuts(p, 100, 60, [sil], l2);
    // the space between the letters and the O's counter, with the pocket clearance all round and the corners rounded
    expect(cuts.gaps).toEqual(l2.gaps.map((g) => g.shape));
    const r = p.frame.cornerRadius;
    expect(shapesArea([cuts.gaps[1]])).toBeCloseTo((14 - 2 * p.fit.pocketGap) * (24 - 2 * p.fit.pocketGap) - 4 * r * r * (1 - Math.PI / 4), 0);
    // one name: one piece of scrap, no seams
    expect(cuts.seams).toEqual([]);
  });

  it('splits the scrap between two names along the line between their regions', () => {
    const p = defaultProject();
    // square corners, so the seam's ends land exactly on the pocket wall (rounded, the frame's corners
    // where the bars cross are trimmed back, and the seam runs on into what that opens up)
    p.frame.cornerRadius = 0;
    const g = p.fit.pocketGap;
    // two overlapping bars; the overlap goes to the first
    const a = [rect(10, 10, 40, 30)];
    const b = [rect(40, 20, 40, 30)];
    const pocket = union(a, b);
    const l2 = buildL2(p, 100, 60, pocket, [a, b]);
    const cuts = scrapCuts(p, 100, 60, [a, difference(b, a)], l2);
    expect(cuts.seams.length).toBeGreaterThan(0);
    // the seam runs along the first bar's edge, from the pocket wall to the pocket wall
    const pts = cuts.seams.flat();
    const onSeam = (q: { x: number; y: number }) => (Math.abs(q.x - 50) < g + 0.05 && q.y >= 20 - g - 0.05) || (Math.abs(q.y - 40) < g + 0.05 && q.x >= 40 - g - 0.05);
    for (const q of pts) expect(onSeam(q)).toBe(true);
    expect(Math.min(...pts.map((q) => q.y))).toBeLessThan(20 - g + 0.05);
    expect(Math.min(...pts.map((q) => q.x))).toBeLessThan(40 - g + 0.05);
  });

  it('glues in a part of the frame cut off between two letters, but not one in a bay of one letter', () => {
    const p = defaultProject();
    // a "C" of pocket around a 30 × 20 patch of frame that reaches the rest through a 1.5 mm slit
    const c = difference([rect(20, 10, 50, 40)], union([rect(30, 20, 30, 20), rect(59, 29.25, 12, 1.5)]));
    const one = buildL2(p, 100, 60, c, [c]);
    expect(one.dropped.length).toBe(1);
    expect(one.gaps.length).toBe(0);
    // the same pocket as two letters, the left and right halves of the C
    const two = buildL2(p, 100, 60, c, [intersect(c, [rect(0, 0, 46, 60)]), intersect(c, [rect(44, 0, 56, 60)])]);
    expect(two.dropped.length).toBe(0);
    expect(two.gaps.length).toBe(1);
    const g = two.gaps[0];
    expect(g.w).toBeGreaterThan(29);
    expect(g.h).toBeCloseTo(20 - 2 * p.fit.pocketGap, 1);
    // it is cut apart from the frame
    expect(shapesArea(intersect([g.shape], offset(two.region, p.fit.pocketGap - 0.01)))).toBeLessThan(1e-3);
  });

  it('finds the narrowest neck of a gap and where it is', () => {
    // two 10 × 10 blobs joined by a 2 mm wide, 6 mm long neck
    const dumbbell = union([rect(0, 0, 10, 10), rect(16, 0, 10, 10), rect(10, 4, 6, 2)]);
    const [g] = gapIslands(dumbbell, 0);
    expect(g.neck).not.toBeNull();
    expect(g.neck!).toBeGreaterThan(1.9);
    expect(g.neck!).toBeLessThan(2.15);
    expect(g.neckAt!.x).toBeGreaterThan(10);
    expect(g.neckAt!.x).toBeLessThan(16);
    expect(g.thick).toBeCloseTo(10, 1);
  });

  it('counts a piece edge on a filled gap as wall, not counter', () => {
    // strips cut through both holes, so no piece has a hole
    const pieces = [rect(0, 0, 40, 60), rect(40, 0, 25, 60), rect(65, 0, 40, 60)].flatMap((r) => intersect(sil, [r]));
    expect(pieces.every((q) => !q.holes.length)).toBe(true);
    const filled = gapIslands(betweenLetterGaps(sil, glyphs), -0.05).map((g) => g.shape);
    const open = extractJoints(pieces, sil);
    const glued = extractJoints(pieces, sil, [], filled);
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    expect(sum(glued.wall) - sum(open.wall)).toBeCloseTo(2 * (32 + 24), 0);
    expect(sum(open.counter) - sum(glued.counter)).toBeCloseTo(2 * (32 + 24), 0);
    // a hole left unfilled (here the O's counter) stays a counter
    expect(sum(glued.counter)).toBeCloseTo(2 * (14 + 24), 0);
  });

  describe('rounded tips', () => {
    // a long thin wedge (about 23°), its tip at (0, 0) pointing left: the kind of gap left where two letters run together
    const wedge: Shape = { outer: [{ x: 0, y: 0 }, { x: 30, y: -6 }, { x: 30, y: 6 }], holes: [] };

    it("rounds a gap part's sharp tip back from the point, and leaves its broad end", () => {
      const [r] = roundTips([wedge], 1);
      const b = shapesBBox([r]);
      // the 1 mm disc stops 1 / sin(11.3°) ≈ 5.1 mm in from the point, so the tip ends about 4.1 mm in
      expect(b.minX).toBeGreaterThan(3.8);
      expect(b.minX).toBeLessThan(4.4);
      expect(b.maxX).toBeCloseTo(30, 1);
      expect(shapeArea(r)).toBeGreaterThan(0.9 * shapeArea(wedge));
      // the cut part is the rounded wedge, and so is its wall
      const sharp = gapIslands([wedge], 0)[0];
      const round = gapIslands([wedge], 0, 1)[0];
      expect(sharp.shape).toEqual(wedge);
      expect(shapesBBox([round.shape]).minX).toBeCloseTo(b.minX, 1);
    });

    it('rounds a gap part too thin for the full radius with a smaller one, rather than split it or lose it', () => {
      // a 1.5 mm wide slit: a 1 mm radius would wear it away whole
      const slit = rect(0, 0, 20, 1.5);
      const [r] = roundTips([slit], 1);
      expect(shapeArea(r)).toBeGreaterThan(0.9 * 30);
      expect(shapeArea(r)).toBeLessThan(30);
      // a dumbbell whose 1 mm neck a 1 mm radius would cut through stays one part
      const dumbbell = union([rect(0, 0, 10, 10), rect(16, 0, 10, 10), rect(10, 4.5, 6, 1)]);
      const out = roundTips(dumbbell, 1);
      expect(out.length).toBe(1);
      expect(shapeArea(out[0])).toBeGreaterThan(0.98 * shapesArea(dumbbell));
      // radius 0 leaves the gaps sharp
      expect(roundTips([wedge], 0)).toEqual([wedge]);
    });

    it("rounds L2's gap parts to the gap corner radius", () => {
      const p = defaultProject();
      const sharp = defaultProject();
      sharp.frame.cornerRadius = 0;
      const a = buildL2(p, 100, 60, sil, glyphs).gaps;
      const z = buildL2(sharp, 100, 60, sil, glyphs).gaps;
      expect(a.length).toBe(z.length);
      // each square corner gives up r² (1 − π/4) of its area
      for (let i = 0; i < a.length; i++) expect(shapeArea(z[i].shape) - shapeArea(a[i].shape)).toBeCloseTo(4 * (1 - Math.PI / 4), 1);
    });
  });
});
