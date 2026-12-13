import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { buildFrame, buildL2, scrapCuts } from '../src/geom/frame';
import { betweenLetterGaps, gapIslands } from '../src/geom/gaps';
import { difference, intersect, offset, rect, shapesArea, union } from '../src/geom/clip';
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
    // the space between the letters and the O's counter, with the pocket clearance all round
    expect(cuts.gaps).toEqual(l2.gaps.map((g) => g.shape));
    expect(shapesArea([cuts.gaps[1]])).toBeCloseTo((14 - 2 * p.fit.pocketGap) * (24 - 2 * p.fit.pocketGap), 0);
    // one name: one piece of scrap, no seams
    expect(cuts.seams).toEqual([]);
  });

  it('splits the scrap between two names along the line between their regions', () => {
    const p = defaultProject();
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
});
