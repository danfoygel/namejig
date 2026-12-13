import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { buildFrame, buildL2 } from '../src/geom/frame';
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
