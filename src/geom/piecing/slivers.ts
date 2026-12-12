// Fragile slivers: thin parts of a piece that a cut left behind.
//
// Voronoi cells clipped to the silhouette ignore its shape, so a cell edge can meet the outline at
// a very shallow angle (a long thin wedge), or a cell can wrap around a notch and leave a thin
// prong on the far side of it. Acrylic that thin snaps. Each such part is found with a
// morphological opening (what is left when every disc of the minimum width that fits is kept) and
// handed to the neighbour across the cut, cut off with a straight chord where the piece gets thick
// enough. Parts that are thin because the letter itself is thin, with no cut along them, cannot be
// fixed by moving a cut and are left alone.
//
// A piece bent round a sharp notch in the outline snaps at the notch's tip, however wide it is, so
// such a piece is cut in two from the tip. And since both fixes leave cuts that turn a corner
// partway, the cuts between pieces are straightened afterwards.
import type { Pt, Shape } from '../types';
import { cleanShapes, difference, intersect, offset, opening, pointInShape, segDist2, shapeArea, shapesBBox, union } from '../clip';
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
  /**
   * sharpest inside corner of the outline a piece may wrap around, radians. A notch narrower than
   * this concentrates stress at its tip, so a cut must start there.
   */
  notch: number;
  /** a piece split off at a notch smaller than this goes to a neighbour instead, mm² */
  minArea: number;
}

/**
 * Limits from the minimum neck (pieces stay a little wider than the narrowest knob neck) and the
 * piece size (as the tiny-piece merge: 0.3 × size²).
 */
export function sliverLimits(minNeck: number, pieceSize = 20): SliverLimits {
  return { width: Math.max(4, 1.4 * minNeck), depth: 0.95, notch: NOTCH, minArea: 0.3 * pieceSize * pieceSize };
}

/** Sharpest notch a piece may wrap: 75°. */
export const NOTCH = (75 * Math.PI) / 180;

/** Would merging a and b into u wrap a notch that neither wrapped before? */
export function wrapsNew(u: Shape, a: Shape, b: Shape): boolean {
  return sharpNotches(u, NOTCH).length > sharpNotches(a, NOTCH).length + sharpNotches(b, NOTCH).length;
}

const overlaps = (a: BBox, b: BBox, m = 0.01) => a.minX <= b.maxX + m && b.minX <= a.maxX + m && a.minY <= b.maxY + m && b.minY <= a.maxY + m;

const GAP = 0.005; // mm: a gap this narrow between two pieces is rounding, not a gap

/**
 * Two neighbouring pieces as one. Pieces clipped from different cells can meet along a cut that
 * was rounded to the micron a little differently for each, leaving a wedge of gap a micron wide
 * that keeps their plain union in two parts (and the tiny piece beside it unmergeable). So where
 * that happens, the gaps narrower than 5 µm between them are bridged, trimmed off any `others`
 * (the pieces around) so the bridge never overlaps a third piece.
 */
export function joinPair(a: Shape, b: Shape, others: () => Shape[]): Shape[] {
  const u = cleanShapes(union([a], [b])).filter((q) => shapeArea(q) > 0.05);
  if (u.length <= 1) return u;
  const bridge = intersect(offset([a], GAP), offset([b], GAP));
  let v = cleanShapes(union([a, b], bridge));
  const o = others();
  if (o.length) v = cleanShapes(difference(v, o));
  return v.filter((q) => shapeArea(q) > 0.05);
}

/** The pieces other than a and b whose boxes come near both. */
export function around(raw: Shape[], a: number, b: number, alive?: boolean[]): Shape[] {
  const bb = shapesBBox([raw[a], raw[b]]);
  return raw.filter((s, k) => k !== a && k !== b && (!alive || alive[k]) && overlaps(bb, shapesBBox([s]), 0.1));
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

/** A sharp inside corner a piece wraps around: its tip, its ring index and the two sides. */
export interface Notch {
  i: number;
  v: Pt;
  /** unit directions from the tip along the outline, either side */
  a: Pt;
  b: Pt;
  /** opening angle, radians */
  angle: number;
}

const REACH = 0.5; // mm along the ring either side of a vertex, so a rounded tip counts as one corner

/**
 * Reflex corners of a piece's outer ring whose opening is narrower than `maxAngle`: notches in the
 * letter (or between welded letters) that the piece wraps around. A cut that ends at a notch's tip
 * leaves no reflex corner there, so only wrapped notches are found.
 */
export function sharpNotches(s: Shape, maxAngle: number): Notch[] {
  const r = s.outer;
  const n = r.length;
  if (n < 4) return [];
  let area2 = 0;
  for (let i = 0; i < n; i++) area2 += r[i].x * r[(i + 1) % n].y - r[(i + 1) % n].x * r[i].y;
  const sgn = Math.sign(area2);
  const len = (i: number) => Math.hypot(r[(i + 1) % n].x - r[i].x, r[(i + 1) % n].y - r[i].y);
  const along = (i: number, dir: 1 | -1): Pt | null => {
    let d = 0;
    for (let k = 1; k < n / 2; k++) {
      d += len(dir > 0 ? (i + k - 1) % n : (i - k + n) % n);
      if (d >= REACH) return r[(i + dir * k + n * k) % n];
    }
    return null;
  };
  const found: Notch[] = [];
  for (let i = 0; i < n; i++) {
    const v = r[i];
    const p = along(i, -1),
      q = along(i, 1);
    if (!p || !q) continue;
    const a = { x: p.x - v.x, y: p.y - v.y },
      b = { x: q.x - v.x, y: q.y - v.y };
    const la = Math.hypot(a.x, a.y),
      lb = Math.hypot(b.x, b.y);
    // turning the wrong way for the ring's orientation: a reflex corner
    const turn = (v.x - p.x) * (q.y - v.y) - (v.y - p.y) * (q.x - v.x);
    if (turn * sgn >= 0) continue;
    const angle = Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (la * lb))));
    if (angle >= maxAngle) continue;
    const prev = found[found.length - 1];
    const nb = { i, v, a: { x: a.x / la, y: a.y / la }, b: { x: b.x / lb, y: b.y / lb }, angle };
    // one corner may span a few vertices of a rounded tip: keep the sharpest
    if (prev && Math.hypot(prev.v.x - v.x, prev.v.y - v.y) < 2 * REACH) {
      if (angle < prev.angle) found[found.length - 1] = nb;
    } else found.push(nb);
  }
  if (found.length > 1) {
    const f = found[0],
      l = found[found.length - 1];
    if (Math.hypot(f.v.x - l.v.x, f.v.y - l.v.y) < 2 * REACH) found.splice(l.angle < f.angle ? 0 : -1, 1);
  }
  return found;
}

/** Badness per wrapped notch: worse than any sliver, so a split that unwraps one is always taken. */
const WRAP = 1000;

/** How fragile a piece is: the total area of its thin parts, plus a large count per wrapped notch. */
export function badness(s: Shape, lim: SliverLimits): number {
  return thinParts(s, lim).reduce((t, f) => t + shapeArea(f.shape), 0) + WRAP * sharpNotches(s, lim.notch).length;
}

function rayHit(r: Pt[], from: number, o: Pt, d: Pt): { t: number; k: number; u: number } | null {
  const n = r.length;
  let best: { t: number; k: number; u: number } | null = null;
  for (let k = 0; k < n; k++) {
    if (k === from || (k + 1) % n === from) continue;
    const p = r[k],
      q = r[(k + 1) % n];
    const ex = q.x - p.x,
      ey = q.y - p.y;
    const den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p.x - o.x) * ey - (p.y - o.y) * ex) / den;
    const u = ((p.x - o.x) * d.y - (p.y - o.y) * d.x) / den;
    if (t > 1e-6 && u >= 0 && u <= 1 && (!best || t < best.t)) best = { t, k, u };
  }
  return best;
}

const MIN_SIDE = (50 * Math.PI) / 180; // a notch cut leaves at least this much either side of the tip

/** Does the open segment p–q stay inside piece P (crossing none of its edges)? */
function inside(P: Shape, p: Pt, q: Pt): boolean {
  const r = P.outer;
  const n = r.length;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  for (let k = 0; k < n; k++) {
    const a = r[k],
      b = r[(k + 1) % n];
    const near = (x: Pt) => Math.hypot(x.x - p.x, x.y - p.y) < 1e-6 || Math.hypot(x.x - q.x, x.y - q.y) < 1e-6;
    if (near(a) || near(b)) continue;
    const d1 = cross(p, q, a),
      d2 = cross(p, q, b),
      d3 = cross(a, b, p),
      d4 = cross(a, b, q);
    if (d1 * d2 < 0 && d3 * d4 < 0) return false;
  }
  return pointInShape({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, P);
}

/**
 * Cut a piece in two with a straight line from a notch's tip into the material, so neither half
 * wraps the notch. The cut leaves at least 50° either side of the tip. Where it can, it ends at
 * another sharp notch of the piece (across the neck of a weld, cusp to cusp), so one cut unwraps
 * both; otherwise it ends on the far edge, as short and as square to it as it can, snapped to a
 * vertex within a millimetre so it leaves no sliver of edge behind.
 */
export function splitAtNotch(P: Shape, nt: Notch, others: Notch[] = []): [Shape, Shape][] {
  const r = P.outer;
  const n = r.length;
  const ang = (u: Pt, w: Pt) => Math.acos(Math.max(-1, Math.min(1, u.x * w.x + u.y * w.y)));
  const unit = (p: Pt, q: Pt) => {
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    return { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
  };
  const clear = (at: Notch, d: Pt) => ang(d, at.a) >= MIN_SIDE && ang(d, at.b) >= MIN_SIDE;
  // the end of the cut: a vertex index, or a point on the edge k -> k + 1
  type End = { score: number; k: number; h: Pt; vertex: boolean };
  const ends: End[] = [];
  for (const o of others) {
    if (o.i === nt.i) continue;
    const L = Math.hypot(o.v.x - nt.v.x, o.v.y - nt.v.y);
    if (L < 1e-6) continue;
    const d = unit(nt.v, o.v);
    if (!clear(nt, d) || !clear(o, { x: -d.x, y: -d.y }) || !inside(P, nt.v, o.v)) continue;
    // cusp to cusp unwraps two notches with one cut: worth a longer cut
    ends.push({ score: 0.5 * L, k: o.i, h: o.v, vertex: true });
  }
  for (let deg = 0; deg < 360; deg += 3) {
    const d = { x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) };
    if (!clear(nt, d)) continue;
    if (!pointInShape({ x: nt.v.x + 0.05 * d.x, y: nt.v.y + 0.05 * d.y }, P)) continue;
    const hit = rayHit(r, nt.i, nt.v, d);
    if (!hit) continue;
    const p = r[hit.k],
      q = r[(hit.k + 1) % n];
    const el = Math.hypot(q.x - p.x, q.y - p.y);
    const sin = Math.abs(d.x * (q.y - p.y) - d.y * (q.x - p.x)) / el;
    const score = hit.t / Math.max(0.25, sin);
    let end: End = { score, k: hit.k, h: { x: p.x + hit.u * (q.x - p.x), y: p.y + hit.u * (q.y - p.y) }, vertex: false };
    // snap to a vertex close by (a corner of the edge, often where another cut ends)
    for (const k of [hit.k, (hit.k + 1) % n]) {
      if (k === nt.i || Math.hypot(r[k].x - end.h.x, r[k].y - end.h.y) > 1) continue;
      const dk = unit(nt.v, r[k]);
      if (clear(nt, dk) && inside(P, nt.v, r[k])) {
        end = { score, k, h: r[k], vertex: true };
        break;
      }
    }
    ends.push(end);
  }
  ends.sort((x, y) => x.score - y.score);
  const out: [Shape, Shape][] = [];
  const seen = new Set<string>();
  for (const best of ends) {
    const key = `${best.k}:${best.h.x.toFixed(2)},${best.h.y.toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const two = cutAt(r, nt.i, best);
    if (two) out.push(two);
    if (out.length >= 8) break;
  }
  return out;
}

/** The two rings of a ring cut from vertex i to `end` (a vertex, or a point on edge k -> k + 1). */
function cutAt(r: Pt[], i: number, best: { k: number; h: Pt; vertex: boolean }): [Shape, Shape] | null {
  const n = r.length;
  // A: from the end, forward round the ring to the tip; B: from the tip forward to the end
  const A: Pt[] = [best.h],
    B: Pt[] = [];
  for (let k = (best.k + 1) % n; ; k = (k + 1) % n) {
    A.push(r[k]);
    if (k === i) break;
  }
  for (let k = i; ; k = (k + 1) % n) {
    if (best.vertex && k === best.k) break;
    B.push(r[k]);
    if (!best.vertex && k === best.k) break;
  }
  B.push(best.h);
  const sa = cleanShapes(union([{ outer: A, holes: [] }])).filter((x) => shapeArea(x) > 0.05);
  const sb = cleanShapes(union([{ outer: B, holes: [] }])).filter((x) => shapeArea(x) > 0.05);
  if (sa.length !== 1 || sb.length !== 1) return null;
  return [sa[0], sb[0]];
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
    // (the two together may ring a counter, so only the grown piece must be free of holes)
    const both = joinPair(P, raw[k], () => around(raw, i, k, alive));
    if (both.length !== 1) return false;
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
  /** Adds a new piece cut from piece i. */
  const add = (i: number, piece: Shape) => {
    raw.push(piece);
    ps.name.push(ps.name[i]);
    ps.unit.push(ps.unit[i]);
    alive.push(true);
    bad.push(badness(piece, lim));
    box.push(shapesBBox([piece]));
  };
  const neighbours = (i: number, b: BBox) => raw.map((_, k) => k).filter((k) => k !== i && alive[k] && mayJoin(i, k) && overlaps(b, box[k]));
  /** Moves T from piece i to the neighbour sharing the most cut with it that takes it. */
  const give = (i: number, T: Shape): boolean =>
    neighbours(i, shapesBBox([T]))
      .map((k) => ({ k, L: sharedLength(T.outer, ringsOf([raw[k]])) }))
      .filter((c) => c.L > 0.3)
      .sort((a, b) => b.L - a.L)
      .some(({ k }) => move(i, k, T));
  /**
   * Unwraps a notch of piece i: cuts from its tip, trying the best cuts first. The smaller half
   * becomes a piece of its own if it is big enough, or goes to a neighbour if one takes it; a cut
   * that would leave a scrap neither way is passed over, and if every cut is, the notch stays
   * wrapped rather than leave a crumb of a piece.
   */
  const unwrap = (i: number, nt: Notch, all: Notch[]): boolean => {
    for (const halves of splitAtNotch(raw[i], nt, all)) {
      const [T, R] = shapeArea(halves[0]) <= shapeArea(halves[1]) ? halves : [halves[1], halves[0]];
      // too small for a piece of its own: a neighbour takes it, or this cut is no good
      if (shapeArea(T) < lim.minArea) {
        if (give(i, T)) return true;
        continue;
      }
      const bt = badness(T, lim),
        br = badness(R, lim);
      if (bt + br >= bad[i]) continue;
      raw[i] = R;
      bad[i] = br;
      box[i] = shapesBBox([R]);
      add(i, T);
      moved++;
      return true;
    }
    return false;
  };
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    const order = raw.map((_, i) => i).filter((i) => bad[i] > 0).sort((a, b) => bad[b] - bad[a]);
    for (const i of order) {
      for (let guard = 0; guard < 6 && alive[i] && bad[i] > 0; guard++) {
        const P = raw[i];
        const nts = sharpNotches(P, lim.notch);
        let done = nts.some((nt) => unwrap(i, nt, nts));
        if (!done)
          for (const f of thinParts(P, lim).sort((a, b) => b.depth - a.depth)) {
            // thin all over: the whole piece goes
            const parts = f.depth === Infinity ? [P] : cutoffs(P, f.shape);
            if (parts.some((T) => give(i, T))) {
              done = true;
              break;
            }
          }
        if (!done) break;
        changed = true;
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

/** A shared stretch of boundary between pieces a and b, as an open polyline. */
export interface JointLine {
  a: number;
  b: number;
  pts: Pt[];
}

/**
 * Straighten the cuts that came out bent: a sliver cut off along a chord, a piece split at a notch
 * or two cells merged each leave a cut that turns a corner partway, a step in what should be one
 * line. Each such joint is redrawn as the straight line between its two ends, the material between
 * the old cut and the new one changing sides, if that line stays inside the two pieces, both stay
 * whole and neither gets more fragile (no new sliver, no wrapped notch). Joints between words are
 * left alone. Each piece changes at most once per call, since `joints` describe the pieces as they
 * were. Returns how many joints were straightened.
 */
export function straightenJoints(raw: Shape[], joints: JointLine[], lim: SliverLimits, mayJoin: (a: number, b: number) => boolean = () => true): number {
  const touched = new Set<number>();
  let n = 0;
  const dev = (j: JointLine) => {
    const p = j.pts[0],
      q = j.pts[j.pts.length - 1];
    return Math.max(...j.pts.map((x) => Math.sqrt(segDist2(x, p, q))));
  };
  const cands = joints.filter((j) => j.pts.length > 2 && mayJoin(j.a, j.b)).map((j) => ({ j, d: dev(j) })).filter((c) => c.d > 0.1);
  // the most bent first
  cands.sort((x, y) => y.d - x.d);
  for (const { j } of cands) {
    const { a, b, pts } = j;
    if (touched.has(a) || touched.has(b)) continue;
    const p = pts[0],
      q = pts[pts.length - 1];
    if (Math.hypot(q.x - p.x, q.y - p.y) < 0.5) continue;
    // the material between the old cut and the straight one (both lobes, if the line crosses it)
    const two = swapAcross(raw[a], raw[b], pts, lim);
    if (!two) continue;
    [raw[a], raw[b]] = two;
    touched.add(a).add(b);
    n++;
  }
  return n;
}

/**
 * Pieces a and b with the material inside the closed ring `loop` changing sides: what lay in a goes
 * to b and the other way round. `loop` runs along the old cut between them and back along the new
 * one (both lobes count, if the two cross), so this redraws the cut. Null if the loop leaves a ∪ b,
 * if either piece would not come out whole and free of holes, or if the two would be more fragile
 * together (more sliver, or a wrapped notch).
 */
export function swapAcross(a: Shape, b: Shape, loop: Pt[], lim: SliverLimits): [Shape, Shape] | null {
  // (the two together may ring a counter: only each new piece must be free of holes)
  const U = cleanShapes(union([a], [b])).filter((s) => shapeArea(s) > 0.05);
  if (U.length !== 1) return null;
  const L = cleanShapes(union([{ outer: loop, holes: [] }])).filter((s) => shapeArea(s) > 1e-4);
  if (!L.length || difference(L, U).some((s) => shapeArea(s) > 0.01)) return null;
  const fromA = intersect(L, [a]),
    fromB = intersect(L, [b]);
  const na = cleanShapes(union(difference([a], fromA), fromB)).filter((s) => shapeArea(s) > 0.05);
  if (na.length !== 1 || na[0].holes.length) return null;
  // b from what is left, so the two share the new edge exactly
  const nb = cleanShapes(difference(U, na)).filter((s) => shapeArea(s) > 0.05);
  if (nb.length !== 1 || nb[0].holes.length) return null;
  if (badness(na[0], lim) + badness(nb[0], lim) > badness(a, lim) + badness(b, lim) + 0.01) return null;
  return [na[0], nb[0]];
}
