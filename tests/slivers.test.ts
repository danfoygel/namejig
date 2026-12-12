import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { getFont, silhouetteFor } from '../src/pipeline';
import { rawPartition, segment } from '../src/geom/piecing';
import { fixSlivers, joinPair, NOTCH, sharpNotches, sliverLimits, straightenJoints, thinParts } from '../src/geom/piecing/slivers';
import { shapesArea, shapesBBox } from '../src/geom/clip';
import type { Shape } from '../src/geom/types';

const poly = (...xy: number[]): Shape => ({ outer: Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] })), holes: [] });
const lim = sliverLimits(3);
const thinCount = (ss: Shape[]) => ss.reduce((t, s) => t + thinParts(s, lim).length, 0);
const wrapCount = (ss: Shape[]) => ss.reduce((t, s) => t + sharpNotches(s, NOTCH).length, 0);

describe('fragile slivers', () => {
  it('hands the wedges either side of a shallow cut across it', () => {
    // a 10 mm strip cut by a slanted line: each piece ends in an 18° wedge
    const raw = [poly(0, 0, 40, 0, 10, 10, 0, 10), poly(40, 0, 60, 0, 60, 10, 10, 10)];
    const area = shapesArea(raw);
    expect(thinCount(raw)).toBeGreaterThan(0);
    const ps = { raw, name: [0, 0], unit: [0, 0] };
    expect(fixSlivers(ps, lim)).toBeGreaterThan(0);
    expect(raw.length).toBe(2);
    expect(thinCount(raw)).toBe(0);
    expect(shapesArea(raw)).toBeCloseTo(area, 1);
  });

  it('merges a piece that is thin all over into its neighbour', () => {
    const raw = [poly(0, 0, 30, 0, 30, 1.5, 0, 1.5), poly(0, 1.5, 30, 1.5, 30, 20, 0, 20)];
    const ps = { raw, name: [0, 0], unit: [0, 0] };
    fixSlivers(ps, lim);
    expect(raw.length).toBe(1);
    expect(ps.name.length).toBe(1);
    expect(shapesArea(raw)).toBeCloseTo(30 * 20, 1);
  });

  it('leaves a letter whose strokes are thin to begin with alone', () => {
    // two halves of a 2 mm bar: thin everywhere, and no move makes that better
    const raw = [poly(0, 0, 20, 0, 20, 2, 0, 2), poly(20, 0, 40, 0, 40, 2, 20, 2)];
    expect(fixSlivers({ raw, name: [0, 0], unit: [0, 0] }, lim)).toBe(0);
    expect(raw.length).toBe(2);
  });

  it('never moves material between words', () => {
    const raw = [poly(0, 0, 40, 0, 10, 10, 0, 10), poly(40, 0, 60, 0, 60, 10, 10, 10)];
    const unit = [0, 1];
    expect(fixSlivers({ raw, name: [0, 0], unit }, lim, (a, b) => unit[a] === unit[b])).toBe(0);
  });

  it('cuts a piece wrapped round a sharp notch from its tip', () => {
    // one piece shaped like a W's middle: two 20 mm arms either side of a 30° V
    const raw = [poly(0, 0, 40, 0, 40, 40, 24, 40, 20, 10, 16, 40, 0, 40)];
    const area = shapesArea(raw);
    expect(wrapCount(raw)).toBe(1);
    const ps = { raw, name: [0], unit: [0] };
    expect(fixSlivers(ps, lim)).toBeGreaterThan(0);
    expect(raw.length).toBe(2);
    expect(wrapCount(raw)).toBe(0);
    expect(thinCount(raw)).toBe(0);
    expect(shapesArea(raw)).toBeCloseTo(area, 1);
  });

  it('leaves a notch wrapped rather than cut off a crumb', () => {
    // the V is so close to the edge that every cut from its tip leaves a scrap, and no neighbour
    const raw = [poly(0, 0, 40, 0, 40, 6, 22, 6, 20, 2, 18, 6, 0, 6)];
    const sliver = sliverLimits(3, 40);
    fixSlivers({ raw, name: [0], unit: [0] }, sliver);
    expect(raw.length).toBe(1);
  });

  it('straightens a cut that turns a corner', () => {
    // a 40 × 20 block cut from (20, 0) to (20, 20) by way of (26, 10)
    const raw = [poly(0, 0, 20, 0, 26, 10, 20, 20, 0, 20), poly(20, 0, 40, 0, 40, 20, 20, 20, 26, 10)];
    const joint = { a: 0, b: 1, pts: [{ x: 20, y: 0 }, { x: 26, y: 10 }, { x: 20, y: 20 }] };
    expect(straightenJoints(raw, [joint], lim)).toBe(1);
    expect(shapesArea([raw[0]])).toBeCloseTo(400, 1);
    expect(shapesArea([raw[1]])).toBeCloseTo(400, 1);
    expect(shapesBBox([raw[0]]).maxX).toBeCloseTo(20, 2);
  });

  it('joins two pieces whose shared cut was rounded a micron apart', () => {
    // the thin cap's bottom edge is level; the block's top edge rises 1 µm over the same 10 mm
    const cap = poly(0, 10, 10, 10, 10, 10.2, 0, 10.2);
    const block = poly(0, 0, 10.013, 0, 10.013, 10.001, 0, 10);
    const u = joinPair(cap, block, () => []);
    expect(u.length).toBe(1);
    expect(shapesArea(u)).toBeCloseTo(shapesArea([cap, block]), 2);
  });

  it('merges the hairline cap a grid line leaves along the top of a letter', async () => {
    const p = defaultProject();
    p.names = ['Kevin', 'Megan', 'Maddy', 'Theo'].map((text) => ({ text }));
    p.piecing.algorithm = 'grid';
    p.piecing.pieceSize = 0.59 * 25.4;
    p.piecing.seed = 4;
    const sil = silhouetteFor(await getFont(p), p);
    const seg = segment(sil, p);
    for (const s of seg.raw) {
      const b = shapesBBox([s]);
      expect(Math.min(b.maxX - b.minX, b.maxY - b.minY)).toBeGreaterThan(1.5);
    }
  });

  it('cleans every slanted Voronoi cut out of a welded name layout', async () => {
    // the layout the slivers were reported on: four names welded together, per-letter piecing
    const p = defaultProject();
    p.names = ['Kevin', 'Megan', 'Maddy', 'Theo'].map((text) => ({ text }));
    p.piecing.algorithm = 'letter';
    p.piecing.pieceSize = 0.59 * 25.4;
    const sil = silhouetteFor(await getFont(p), p);
    const before = rawPartition(sil, p, p.piecing.seed).raw;
    const seg = segment(sil, p);
    expect(thinCount(before)).toBeGreaterThan(20);
    expect(thinCount(seg.raw)).toBe(0);
    expect(wrapCount(seg.raw)).toBe(0);
    // no hairline scraps
    for (const s of seg.raw) {
      const b = shapesBBox([s]);
      expect(Math.min(b.maxX - b.minX, b.maxY - b.minY)).toBeGreaterThan(1.5);
    }
    // nothing lost or doubled
    expect(shapesArea(seg.raw)).toBeCloseTo(shapesArea(before), 0);
    expect(seg.name.length).toBe(seg.raw.length);
    expect(seg.unit.length).toBe(seg.raw.length);
  });
});
