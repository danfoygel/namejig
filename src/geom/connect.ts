import type { Pt, Shape } from './types';
import { opening, pointInShape, shapeArea, shapesBBox, translateShapes, union } from './clip';

export function mainComponent(ss: Shape[]): Shape | null {
  let best: Shape | null = null,
    a = -1;
  for (const s of ss) {
    const x = shapeArea(s);
    if (x > a) {
      a = x;
      best = s;
    }
  }
  return best;
}

/** A point strictly inside the shape (widest span on a few scanlines). */
export function interiorPoint(s: Shape): Pt {
  const bb = shapesBBox([s]);
  let best: Pt = s.outer[0],
    bestW = 0;
  for (let k = 1; k < 10; k++) {
    const y = bb.minY + ((bb.maxY - bb.minY) * k) / 10;
    const xs: number[] = [];
    for (const r of [s.outer, ...s.holes])
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const a = r[i],
          b = r[j];
        if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i + 1] - xs[i] > bestW) {
        bestW = xs[i + 1] - xs[i];
        best = { x: (xs[i] + xs[i + 1]) / 2, y };
      }
    }
  }
  return best;
}

/** True if the main bodies of a and b join through a neck at least `neck` wide. */
export function connected(a: Shape[], b: Shape[], neck: number): boolean {
  return connector(a, b, neck)(0, 0);
}

/**
 * `connected(a, b moved by (dx, dy), neck)` for many offsets. The openings of `a` and `b` (the
 * costly part) are computed once: opening commutes with translation.
 */
export function connector(a: Shape[], b: Shape[], neck: number): (dx: number, dy: number) => boolean {
  const ma = mainComponent(opening(a, neck)) ?? mainComponent(a),
    mb = mainComponent(opening(b, neck)) ?? mainComponent(b);
  if (!ma || !mb) return () => false;
  const pa = interiorPoint(ma);
  const pb0 = interiorPoint(mb);
  return (dx, dy) => {
    const u = opening(union(a, translateShapes(b, dx, dy)), neck);
    const pb = { x: pb0.x + dx, y: pb0.y + dy };
    return u.some((s) => pointInShape(pa, s) && pointInShape(pb, s));
  };
}
