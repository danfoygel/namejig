import { describe, expect, it } from 'vitest';
import type { Pt, Shape } from '../src/geom/types';
import { extractJoints } from '../src/geom/piecing/joints';
import { lockRule, maxMotion } from '../src/geom/piecing/lock';
import type { Knob } from '../src/geom/piecing/knobs';

const box = (x0: number, y0: number, x1: number, y1: number, cw = false): Pt[] => {
  const r = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return cw ? r.reverse() : r;
};
const shape = (outer: Pt[], holes: Pt[][] = []): Shape => ({ outer, holes });

// A 30 × 30 square with a 10 × 10 counter in the middle.
const sil = [shape(box(0, 0, 30, 30), [box(10, 10, 20, 20, true)])];

function check(pieces: Shape[], tweak?: (adj: ReturnType<typeof extractJoints>, cuts: Pt[][], knobs: (Knob | null)[]) => void) {
  const adj = extractJoints(pieces, sil);
  const cuts = adj.joints.map((j) => j.pts);
  const knobs: (Knob | null)[] = adj.joints.map(() => null);
  tweak?.(adj, cuts, knobs);
  return lockRule(
    adj,
    pieces.map((s) => s.outer),
    cuts,
    knobs,
  );
}

/** Replace joint (a, b)'s straight cut along y = 20 with a dovetail reaching down into piece b. */
function dovetail(a: number, b: number) {
  return (adj: ReturnType<typeof extractJoints>, cuts: Pt[][], knobs: (Knob | null)[]) => {
    const j = adj.joints.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a))!;
    const p0 = j.pts[0],
      p1 = j.pts[j.pts.length - 1];
    const x0 = Math.min(p0.x, p1.x),
      x1 = Math.max(p0.x, p1.x),
      m = (x0 + x1) / 2;
    const tail = [
      { x: x0, y: 20 },
      { x: m - 1, y: 20 },
      { x: m - 2, y: 17 },
      { x: m + 2, y: 17 },
      { x: m + 1, y: 20 },
      { x: x1, y: 20 },
    ];
    cuts[j.id] = p0.x < p1.x ? tail : tail.reverse();
    knobs[j.id] = {} as Knob;
  };
}

describe('lock rule (rigid-body mobility)', () => {
  const top = shape(box(0, 20, 30, 30));
  const bottom = shape(box(0, 0, 30, 10));
  const left = shape(box(0, 10, 10, 20));
  const right = shape(box(20, 10, 30, 20));

  it('finds the side bars that can slide into the counter, and only those', () => {
    const r = check([top, bottom, left, right]);
    expect(r.ok).toBe(false);
    expect(r.movable).toEqual([2, 3]);
  });

  it('holds a piece by a dovetail to a piece the wall holds', () => {
    const r = check([top, bottom, left, right], dovetail(0, 2));
    expect(r.movable).toEqual([3]);
  });

  it('holds everything once both bars are dovetailed', () => {
    const r = check([top, bottom, left, right], (adj, cuts, knobs) => {
      dovetail(0, 2)(adj, cuts, knobs);
      dovetail(0, 3)(adj, cuts, knobs);
    });
    expect(r).toEqual({ ok: true, movable: [], knobless: [] });
  });

  it('finds pieces that can only move together', () => {
    // the left bar split in two: the outer half alone is boxed in, but both halves slide together
    const outer = shape(box(0, 10, 5, 20));
    const inner = shape(box(5, 10, 10, 20));
    const r = check([top, bottom, outer, inner, right], dovetail(0, 4));
    expect(r.movable).toEqual([2, 3]);
  });

  it('does not depend on ring orientation', () => {
    const cw = (s: Shape) => shape([...s.outer].reverse());
    const r = check([cw(top), bottom, cw(left), right]);
    expect(r.movable).toEqual([2, 3]);
  });

  it('a piece fully inside the wall cannot move, whatever its cuts', () => {
    const solid = [shape(box(0, 0, 30, 30))];
    const pieces = [shape(box(0, 0, 15, 30)), shape(box(15, 0, 30, 30))];
    const adj = extractJoints(pieces, solid);
    const r = lockRule(
      adj,
      pieces.map((s) => s.outer),
      adj.joints.map((j) => j.pts),
      adj.joints.map(() => null),
    );
    expect(r.ok).toBe(true);
  });

  it('LP: a body boxed on three sides can only move out of the open side', () => {
    // a 10 × 10 body centred on its reference point (L = 25), walls on the left, bottom and top,
    // each held at its two ends: row = [nx, ny, ((p - c) × n) / L]
    const t = 5 / 25;
    const rows = [
      [-1, 0, -t],
      [-1, 0, t],
      [0, -1, -t],
      [0, -1, t],
      [0, 1, -t],
      [0, 1, t],
    ];
    expect(maxMotion(rows, 3, [1, 0, 0]).value).toBeCloseTo(1);
    expect(maxMotion(rows, 3, [-1, 0, 0]).value).toBeCloseTo(0);
    expect(maxMotion(rows, 3, [0, 1, 0]).value).toBeCloseTo(0);
    expect(maxMotion(rows, 3, [0, 0, 1]).value).toBeCloseTo(0);
  });
});
