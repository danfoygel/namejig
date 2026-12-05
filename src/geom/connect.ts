import type { Pt, Shape } from './types';
import { opening, pointInShape, shapeArea, shapesBBox, union } from './clip';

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
  const ma = mainComponent(opening(a, neck)) ?? mainComponent(a),
    mb = mainComponent(opening(b, neck)) ?? mainComponent(b);
  if (!ma || !mb) return false;
  const u = opening(union(a, b), neck);
  const pa = interiorPoint(ma);
  const pb = interiorPoint(mb);
  return u.some((s) => pointInShape(pa, s) && pointInShape(pb, s));
}
