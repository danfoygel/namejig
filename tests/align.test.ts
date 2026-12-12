import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { getFont, silhouetteFor } from '../src/pipeline';
import { segment } from '../src/geom/piecing';
import { alignCuts, junctionGap, outlineCorners, RECT, rectangularity } from '../src/geom/piecing/align';
import { extractJoints } from '../src/geom/piecing/joints';
import { sliverLimits } from '../src/geom/piecing/slivers';
import { distToShapeBoundary, rect, shapesArea, union } from '../src/geom/clip';
import type { Silhouette } from '../src/geom/layout';
import type { Pt, Shape } from '../src/geom/types';

const poly = (...xy: number[]): Shape => ({ outer: Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] })), holes: [] });
const silOf = (pieces: Shape[]) => ({ shapes: union(pieces) }) as unknown as Silhouette;
const lim = sliverLimits(3, 20);
const opts = { size: 20, lim };

/** Inner points (off the outline) where `n` or more cut ends meet. */
function meetings(raw: Shape[], sil: Silhouette, n: number): Pt[] {
  const adj = extractJoints(raw, sil.shapes);
  const at = new Map<string, { p: Pt; k: number }>();
  for (const j of adj.joints)
    for (const e of [j.pts[0], j.pts[j.pts.length - 1]]) {
      if (sil.shapes.some((s) => distToShapeBoundary(e, s) < 0.01)) continue;
      const key = `${e.x.toFixed(2)},${e.y.toFixed(2)}`;
      at.set(key, { p: e, k: (at.get(key)?.k ?? 0) + 1 });
    }
  return [...at.values()].filter((v) => v.k >= n).map((v) => v.p);
}

/** Cut ends on the outline that miss a corner by a little. */
function nearMisses(raw: Shape[], sil: Silhouette, reach = 1.8): number {
  const cs = outlineCorners(sil.shapes);
  let n = 0;
  for (const j of extractJoints(raw, sil.shapes).joints)
    for (const e of [j.pts[0], j.pts[j.pts.length - 1]]) {
      if (!sil.shapes.some((s) => distToShapeBoundary(e, s) < 0.01)) continue;
      const d = Math.min(...cs.map((c) => Math.hypot(c.x - e.x, c.y - e.y)));
      if (d > 0.05 && d < reach) n++;
    }
  return n;
}

describe('cut alignment', () => {
  it('moves a cut that just misses the corners of a neck onto them', () => {
    // a bar with a stem hanging from it, cut across the stem a millimetre below the bar
    const bar = poly(0, 0, 40, 0, 40, 10, 25, 10, 25, 11, 15, 11, 15, 10, 0, 10);
    const stem = rect(15, 11, 10, 29);
    const raw = [bar, stem];
    const sil = silOf(raw);
    const area = shapesArea(raw);
    expect(alignCuts(raw, sil, { ...opts, tilt: false })).toBeGreaterThan(0);
    const cut = extractJoints(raw, sil.shapes).joints[0].pts;
    const ys = [cut[0].y, cut[cut.length - 1].y];
    expect(ys[0]).toBeCloseTo(10, 2);
    expect(ys[1]).toBeCloseTo(10, 2);
    expect(shapesArea(raw)).toBeCloseTo(area, 1);
  });

  it('slides crossing cuts apart so no four pieces meet at a point', () => {
    const raw = [rect(0, 0, 30, 30), rect(30, 0, 30, 30), rect(0, 30, 30, 30), rect(30, 30, 30, 30)];
    const sil = silOf(raw);
    expect(meetings(raw, sil, 4).length).toBe(1);
    alignCuts(raw, sil, { ...opts, tilt: false });
    expect(meetings(raw, sil, 4).length).toBe(0);
    // and the two junctions left stand well apart
    const adj = extractJoints(raw, sil.shapes);
    const inner = adj.joints.filter((j) => meetings(raw, sil, 3).some((p) => Math.hypot(p.x - j.pts[0].x, p.y - j.pts[0].y) < 0.01));
    for (const j of inner) expect(j.length).toBeGreaterThan(junctionGap(20) * 0.9);
    expect(raw.every((s) => s.holes.length === 0)).toBe(true);
  });

  it('tilts square cuts across a stem so its pieces are not rectangles', () => {
    const raw = [rect(0, 0, 10, 20), rect(0, 20, 10, 20), rect(0, 40, 10, 20)];
    const sil = silOf(raw);
    expect(raw.every((s) => rectangularity(s) > 0.99)).toBe(true);
    expect(alignCuts(raw, sil, opts)).toBeGreaterThan(0);
    for (const s of raw) expect(rectangularity(s)).toBeLessThan(RECT);
    expect(shapesArea(raw)).toBeCloseTo(600, 1);
  });

  it('leaves a grid of crossings alone when told to', () => {
    const raw = [rect(0, 0, 30, 30), rect(30, 0, 30, 30), rect(0, 30, 30, 30), rect(30, 30, 30, 30)];
    const sil = silOf(raw);
    expect(alignCuts(raw, sil, { ...opts, junctions: false, tilt: false })).toBe(0);
  });

  it('cleans up real per-letter and stroke layouts', async () => {
    let miss = 0,
      four = 0,
      boxy = 0,
      pieces = 0;
    for (const alg of ['letter', 'stroke'] as const)
      for (const text of ['Olivia', 'Kimberly', 'MINNIE']) {
        const p = defaultProject();
        p.names = [{ text }];
        p.piecing.algorithm = alg;
        const sil = silhouetteFor(await getFont(p), p);
        const seg = segment(sil, p);
        miss += nearMisses(seg.raw, sil);
        four += meetings(seg.raw, sil, 4).length;
        boxy += seg.raw.filter((s) => rectangularity(s) >= RECT).length;
        pieces += seg.raw.length;
        expect(seg.raw.every((s) => s.holes.length === 0)).toBe(true);
      }
    expect(four).toBe(0);
    // a few ends stay off a corner where moving them would leave a sliver
    expect(miss).toBeLessThan(6);
    // whole letters (the dot of an i, an l) are rectangles with no cut to tilt
    expect(boxy / pieces).toBeLessThan(0.08);
  });
});
