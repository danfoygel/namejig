// Fragile slivers: thin parts of a piece that a cut left behind.
//
// Voronoi cells clipped to the silhouette ignore its shape, so a cell edge can meet the outline at
// a very shallow angle (a long thin wedge), or a cell can wrap around a notch and leave a thin
// prong on the far side of it. Acrylic that thin snaps. Each such part is found with a
// morphological opening (what is left when every disc of the minimum width that fits is kept) and
// handed to the neighbour across the cut, cut off with a straight chord where the piece gets thick
// enough. Parts that are thin because the letter itself is thin, with no cut along them, cannot be
// fixed by moving a cut and are left alone.
import type { Pt, Shape } from '../types';
import { cleanShapes, difference, intersect, offset, opening, segDist2, shapeArea, shapesBBox, union } from '../clip';
import type { BBox } from '../types';

export interface SliverLimits {
  /** narrowest acrylic a piece may have, mm */
  width: number;
  /**
   * how far a thin part may run past where the piece is still wide enough, as a fraction of that
   * width. A corner of angle θ reaches r(1/sin(θ/2) − 1) past an inscribed disc of radius r, so
   * 0.95 (1.9 r) passes corners of about 40° and more.
   */
  depth: number;
}

/** Limits from the minimum neck: pieces stay a little wider than the narrowest knob neck. */
export function sliverLimits(minNeck: number): SliverLimits {
  return { width: Math.max(4, 1.4 * minNeck), depth: 0.95 };
}

/** A thin part of a piece: where it is, and how far it runs past the thick core. */
export interface Thin {
  shape: Shape;
  depth: number;
}

const ARC = 0.02; // mm chord error on the opening's arcs: plenty for a fragility test
const ON = 0.004; // mm: a point this close to a ring lies on it

function ringsOf(ss: Shape[]): Pt[][] {
  return ss.flatMap((s) => [s.outer, ...s.holes]);
}

function distToRings(p: Pt, rings: Pt[][]): number {
  let best = Infinity;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const d = segDist2(p, r[j], r[i]);
      if (d < best) best = d;
    }
  return Math.sqrt(best);
}

/**
 * Edges of a thin part's ring that do not lie on its piece's boundary: where it meets the core.
 * `off[i]` is for the edge from vertex i to vertex i + 1.
 */
function attachment(ring: Pt[], pieceRings: Pt[][]): boolean[] {
  const n = ring.length;
  return ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    return distToRings({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, pieceRings) > ON;
  });
}

/**
 * The thin parts of a piece that run deeper than the limit. Depth is measured from where the part
 * meets the core (what the opening keeps), so a prong that runs back alongside its own piece
 * (across a notch) counts at its full length. A wedge looks the same at every scale, but a hairline
 * spike off a wide body shows only at a finer one (at the full width it merges with the body's
 * corner), so the piece is checked at the full width and at half of it.
 */
export function thinParts(s: Shape, lim: SliverLimits): Thin[] {
  const pr = ringsOf([s]);
  const thin: Thin[] = [];
  for (const w of [lim.width, lim.width / 2]) {
    const core = opening([s], w, ARC).filter((q) => shapeArea(q) > 0.01);
    // grown a hair, so the micron-thin films the opening leaves along straight edges do not glue
    // separate thin parts into one
    const grown = offset(core, 0.01, ARC);
    for (const f of difference([s], grown)) {
      if (shapeArea(f) < 0.05) continue;
      const ring = f.outer;
      const off = attachment(ring, pr);
      const base: Pt[][] = [];
      ring.forEach((a, i) => off[i] && base.push([a, ring[(i + 1) % ring.length]]));
      const depth = base.length ? Math.max(...ring.map((p) => distToRings(p, base))) : Infinity;
      if (depth > lim.depth * w) thin.push({ shape: f, depth: depth / w });
    }
  }
  return thin;
}

/** How fragile a piece is: the total area of its thin parts. */
function badness(s: Shape, lim: SliverLimits): number {
  return thinParts(s, lim).reduce((t, f) => t + shapeArea(f.shape), 0);
}

/** Length of `ring`'s edges that lie along `other`'s boundary. */
function sharedLength(ring: Pt[], other: Pt[][]): number {
  let L = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j],
      b = ring[i];
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (distToRings(m, other) < ON) L += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return L;
}

/**
 * Ways to cut a thin part off its piece. The thin part meets the core along one arc of the opening;
 * the preferred cut replaces that arc with its chord, so the new cut is straight and meets the
 * outline steeply (an arc would leave a cusp on the neighbour, tangent to the outline). The thin
 * part itself, arc and all, is the fallback.
 */
function cutoffs(piece: Shape, f: Shape): Shape[] {
  const ring = f.outer;
  const n = ring.length;
  const off = attachment(ring, ringsOf([piece]));
  const out: Shape[] = [];
  const starts = off.map((o, i) => o && !off[(i + n - 1) % n]).reduce((t, x) => t + Number(x), 0);
  if (starts === 1) {
    const s = off.findIndex((o, i) => o && !off[(i + n - 1) % n]);
    let e = s;
    while (off[e % n]) e++;
    // the arc runs from vertex s to vertex e (mod n); keep e .. s and close with the chord s -> e
    const chord: Pt[] = [];
    for (let k = e; k <= s + n; k++) chord.push(ring[k % n]);
    const t = cleanShapes(intersect([{ outer: chord, holes: [] }], [piece])).filter((q) => shapeArea(q) > 0.05);
    if (t.length === 1) out.push(t[0]);
  }
  out.push(f);
  return out;
}

const overlaps = (a: BBox, b: BBox, m = 0.01) => a.minX <= b.maxX + m && b.minX <= a.maxX + m && a.minY <= b.maxY + m && b.minY <= a.maxY + m;

/** Pieces with the name and region (word) of each, edited together. */
export interface SliverParts {
  raw: Shape[];
  name: number[];
  unit: number[];
}

/**
 * Hand every fragile sliver of every piece to the neighbour across its cut, in place. A piece that
 * is thin all over goes whole, merged into a neighbour. `mayJoin(a, b)` says whether piece b may
 * take material from piece a (pieces stay within their word). A move is kept only if it leaves the
 * pieces whole (one shape each, no holes) and less fragile together than before, so a letter whose
 * strokes are thin to begin with is left as it is. Returns how many slivers moved.
 */
export function fixSlivers(ps: SliverParts, lim: SliverLimits, mayJoin: (a: number, b: number) => boolean = () => true): number {
  const { raw } = ps;
  const alive = raw.map(() => true);
  const bad = raw.map((s) => badness(s, lim));
  const box = raw.map((s) => shapesBBox([s]));
  let moved = 0;
  /** Moves T from piece i to piece k if that leaves both whole and less fragile. */
  const move = (i: number, k: number, T: Shape): boolean => {
    const P = raw[i];
    const rest = cleanShapes(difference([P], [T])).filter((q) => shapeArea(q) > 0.05);
    if (rest.length > 1 || rest[0]?.holes.length) return false;
    // (P ∪ Q) − rest rather than Q ∪ T: T's new edges are rounded to the micron, slightly off the cut
    // it shares with Q, which would leave a hairline gap; this way the two pieces share rest's edge
    const both = cleanShapes(union([P], [raw[k]])).filter((q) => shapeArea(q) > 0.05);
    if (both.length !== 1 || both[0].holes.length) return false;
    const grown = rest.length ? cleanShapes(difference(both, rest)).filter((q) => shapeArea(q) > 0.05) : both;
    if (grown.length !== 1 || grown[0].holes.length) return false;
    const bi = rest.length ? badness(rest[0], lim) : 0,
      bk = badness(grown[0], lim);
    if (bi + bk >= bad[i] + bad[k] - 0.05) return false;
    raw[k] = grown[0];
    bad[k] = bk;
    box[k] = shapesBBox(grown);
    if (rest.length) {
      raw[i] = rest[0];
      bad[i] = bi;
      box[i] = shapesBBox(rest);
    } else alive[i] = false;
    moved++;
    return true;
  };
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    const order = raw.map((_, i) => i).filter((i) => bad[i] > 0).sort((a, b) => bad[b] - bad[a]);
    for (const i of order) {
      for (let guard = 0; guard < 4 && alive[i] && bad[i] > 0; guard++) {
        const P = raw[i];
        let done = false;
        for (const f of thinParts(P, lim).sort((a, b) => b.depth - a.depth)) {
          const fb = shapesBBox([f.shape]);
          const near = raw.map((_, k) => k).filter((k) => k !== i && alive[k] && mayJoin(i, k) && overlaps(fb, box[k]));
          // thin all over: the whole piece goes
          const parts = f.depth === Infinity ? [P] : cutoffs(P, f.shape);
          for (const T of parts) {
            // the neighbours that share the most cut with the part being moved go first
            const cands = near
              .map((k) => ({ k, L: sharedLength(T.outer, ringsOf([raw[k]])) }))
              .filter((c) => c.L > 0.3)
              .sort((a, b) => b.L - a.L);
            if (cands.some(({ k }) => move(i, k, T))) {
              done = changed = true;
              break;
            }
          }
          if (done) break;
        }
        if (!done) break;
      }
    }
    if (!changed) break;
  }
  if (alive.some((a) => !a)) {
    const keep = (_: unknown, i: number) => alive[i];
    const r = raw.filter(keep),
      n = ps.name.filter(keep),
      u = ps.unit.filter(keep);
    raw.length = ps.name.length = ps.unit.length = 0;
    raw.push(...r);
    ps.name.push(...n);
    ps.unit.push(...u);
  }
  return moved;
}
