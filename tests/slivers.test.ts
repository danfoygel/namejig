import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { getFont, silhouetteFor } from '../src/pipeline';
import { rawPartition, segment } from '../src/geom/piecing';
import { fixSlivers, sliverLimits, thinParts } from '../src/geom/piecing/slivers';
import { shapesArea } from '../src/geom/clip';
import type { Shape } from '../src/geom/types';

const poly = (...xy: number[]): Shape => ({ outer: Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] })), holes: [] });
const lim = sliverLimits(3);
const thinCount = (ss: Shape[]) => ss.reduce((t, s) => t + thinParts(s, lim).length, 0);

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
    // nothing lost or doubled
    expect(shapesArea(seg.raw)).toBeCloseTo(shapesArea(before), 0);
    expect(seg.name.length).toBe(seg.raw.length);
    expect(seg.unit.length).toBe(seg.raw.length);
  });
});
