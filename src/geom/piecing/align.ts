// Tidying where cuts end. Cells clipped to the silhouette put their edges wherever the seeds say,
// with no regard for the letter's shape, which leaves three kinds of clumsy cut:
//
// - A cut that ends just short of a corner of the outline (a millimetre off, say) leaves a tiny step
//   or tip there, where ending right at the corner would have been clean. Such ends are moved onto
//   the corner.
// - Two cuts that cross (or nearly: two three-way junctions a hair apart) put four pieces at one
//   point, four thin tips that are hard to cut and fit. One of the cuts is slid along the other,
//   so two T-junctions stand well apart.
// - A stroke cut square across leaves pieces that are plain rectangles, which look like bricks and
//   give no clue which way round they go. Such a cut is tilted, by sliding one end along the outline.
//
// Each fix moves one end of one cut along the edge of one of its two pieces and redraws the cut
// straight from its other end, handing the material between the old cut and the new one across.
// A move is kept only if both pieces stay whole and get no more fragile (slivers.ts).
import type { Pt, Shape } from '../types';
import { segDist2, shapeArea } from '../clip';
import type { Silhouette } from '../layout';
import { extractJoints, SegHash, type Adjacency, type Joint } from './joints';
import { swapAcross, type SliverLimits } from './slivers';

export interface AlignOptions {
  /** target piece size, mm: sets how far an end may move */
  size: number;
  lim: SliverLimits;
  /** may pieces a and b trade material (not across a word seam)? */
  mayJoin?: (a: number, b: number) => boolean;
  /** slide crossing cuts apart (off for a grid, where four-way junctions are the point) */
  junctions?: boolean;
  /** tilt square cuts on rectangular pieces (off for a grid) */
  tilt?: boolean;
}

/** A cut end this close to an outline corner (measured along the outline) moves onto it: 8% of the piece size, at least 1.2 mm. */
export const snapReach = (size: number) => Math.max(1.2, 0.08 * size);
/** Two junctions closer than this (15% of the piece size, at least 2.5 mm) are as bad as one four-way junction. */
export const junctionGap = (size: number) => Math.max(2.5, 0.15 * size);
/** A piece filling more than this share of its smallest enclosing rectangle is a rectangle. */
export const RECT = 0.9;
/** How far a square cut is tilted. */
const TILT = (25 * Math.PI) / 180;
/** A cut within this of square to the outline at both ends counts as square. */
const SQUARE = (20 * Math.PI) / 180;

const ON = 0.01; // mm: a point this close to the outline lies on it
const SAME = 0.01; // mm: points this close are the same point
const CORNER_TURN = (40 * Math.PI) / 180; // the outline turns at least this much at a corner
const CORNER_REACH = 0.3; // mm either side of a vertex over which the turn is measured

const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);

/** Corners of the outline: vertices where it turns sharply, either way (one per rounded-off tip). */
export function outlineCorners(shapes: Shape[]): Pt[] {
  const out: Pt[] = [];
  for (const s of shapes)
    for (const r of [s.outer, ...s.holes]) {
      const n = r.length;
      if (n < 3) continue;
      const len = (i: number) => dist(r[i % n], r[(i + 1) % n]);
      const along = (i: number, dir: 1 | -1): Pt => {
        let d = 0;
        for (let k = 1; k < n; k++) {
          d += len(dir > 0 ? i + k - 1 : i - k + n);
          if (d >= CORNER_REACH) return r[(i + dir * k + n * n) % n];
        }
        return r[(i + dir + n) % n];
      };
      const found: { p: Pt; turn: number }[] = [];
      for (let i = 0; i < n; i++) {
        const v = r[i],
          p = along(i, -1),
          q = along(i, 1);
        const a = Math.atan2(v.y - p.y, v.x - p.x),
          b = Math.atan2(q.y - v.y, q.x - v.x);
        let t = Math.abs(b - a);
        if (t > Math.PI) t = 2 * Math.PI - t;
        if (t < CORNER_TURN) continue;
        const prev = found[found.length - 1];
        // a rounded tip spans a few vertices: keep its sharpest
        if (prev && dist(prev.p, v) < 2 * CORNER_REACH) {
          if (t > prev.turn) found[found.length - 1] = { p: v, turn: t };
        } else found.push({ p: v, turn: t });
      }
      if (found.length > 1 && dist(found[0].p, found[found.length - 1].p) < 2 * CORNER_REACH) found.pop();
      out.push(...found.map((f) => f.p));
    }
  return out;
}

/** Points near which lookups are fast. */
class PointHash {
  private m = new Map<string, Pt[]>();
  private cell: number;
  constructor(pts: Pt[], cell = 2) {
    this.cell = cell;
    for (const p of pts) {
      const k = this.key(p);
      const l = this.m.get(k);
      if (l) l.push(p);
      else this.m.set(k, [p]);
    }
  }
  private key(p: Pt, dx = 0, dy = 0) {
    return `${Math.floor(p.x / this.cell) + dx},${Math.floor(p.y / this.cell) + dy}`;
  }
  near(p: Pt, r: number): Pt | null {
    let best: Pt | null = null,
      bd = r;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        for (const q of this.m.get(this.key(p, dx, dy)) ?? []) {
          const d = dist(p, q);
          if (d <= bd) {
            bd = d;
            best = q;
          }
        }
    return best;
  }
}

/** The outline as segments, for "does this point lie on it?". */
function outlineTest(shapes: Shape[]): (p: Pt) => boolean {
  const segs: [Pt, Pt][] = [];
  const hash = new SegHash(2);
  for (const s of shapes)
    for (const r of [s.outer, ...s.holes])
      for (let i = 0; i < r.length; i++) {
        const a = r[i],
          b = r[(i + 1) % r.length];
        hash.add(segs.length, a, b);
        segs.push([a, b]);
      }
  return (p) => hash.query(p).some((k) => segDist2(p, segs[k][0], segs[k][1]) < ON * ON);
}

/**
 * What lies beyond one end of a cut, along the edge of one of its pieces: the next stretch of that
 * piece's ring, as points starting at the end. `joint` is the cut it runs along (-1: the outline).
 */
interface Beyond {
  owner: number;
  path: Pt[];
  joint: number;
}

/** The stretch of piece `owner`'s ring that leads away from end `e` of joint `j`, or null. */
function beyond(adj: Adjacency, j: Joint, e: Pt, owner: number): Beyond | null {
  const runs = adj.runs[owner];
  if (!runs) return null;
  const ri = runs.findIndex((r) => r.joint === j.id);
  if (ri < 0) return null;
  const run = runs[ri];
  const n = runs.length;
  if (n < 2) return null;
  if (dist(run.pts[run.pts.length - 1], e) < SAME) {
    const next = runs[(ri + 1) % n];
    return { owner, path: next.pts, joint: next.joint };
  }
  if (dist(run.pts[0], e) < SAME) {
    const prev = runs[(ri - 1 + n) % n];
    return { owner, path: [...prev.pts].reverse(), joint: prev.joint };
  }
  return null;
}

/** `path` up to arc length s (s no more than its length). */
function upTo(path: Pt[], s: number): Pt[] {
  const out: Pt[] = [path[0]];
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    const l = dist(path[i - 1], path[i]);
    if (acc + l >= s) {
      const t = l > 0 ? (s - acc) / l : 0;
      out.push({ x: path[i - 1].x + t * (path[i].x - path[i - 1].x), y: path[i - 1].y + t * (path[i].y - path[i - 1].y) });
      return out;
    }
    acc += l;
    out.push(path[i]);
  }
  return out;
}

const pathLen = (pts: Pt[]) => pts.reduce((t, p, i) => (i ? t + dist(pts[i - 1], p) : 0), 0);

/** Largest distance of a polyline's points from the straight line between its ends. */
function bend(pts: Pt[]): number {
  const p = pts[0],
    q = pts[pts.length - 1];
  return Math.max(...pts.map((x) => Math.sqrt(segDist2(x, p, q))));
}

/** A candidate move: the end of joint `j` at `side` (0: its first point) slides along `path`. */
interface Move {
  j: Joint;
  side: 0 | 1;
  path: Pt[];
  /** lower is better */
  score: number;
  /** the result, if already worked out */
  two?: [Shape, Shape] | null;
}

/**
 * Applies a move: the cut is redrawn straight from an anchor on it to the path's last point. The
 * anchor is the cut's far end if that works, else a point of it nearer the moving end (keeping the
 * rest of a bent cut as it was). Returns the two new pieces, or null.
 */
function apply(raw: Shape[], m: Move, lim: SliverLimits): [Shape, Shape] | null {
  const pts = m.side === 1 ? m.j.pts : [...m.j.pts].reverse();
  const last = pts.length - 1;
  const anchors = [0];
  for (let k = last - 1; k >= 1; k--) anchors.push(k);
  for (const k of anchors) {
    const loop = [...pts.slice(k), ...m.path.slice(1)];
    const two = swapAcross(raw[m.j.a], raw[m.j.b], loop, lim);
    if (two) return two;
  }
  return null;
}

/** The two pieces of joint `id`. */
const pairOf = (adj: Adjacency, id: number): [number, number] => [adj.joints[id].a, adj.joints[id].b];

/** The two ends of joint j. */
function ends(j: Joint): [Pt, Pt] {
  return [j.pts[0], j.pts[j.pts.length - 1]];
}

/** Share of its smallest enclosing rectangle a shape fills (1: a rectangle). */
export function rectangularity(s: Shape): number {
  const hull = convexHull(s.outer);
  if (hull.length < 3) return 0;
  let best = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i],
      b = hull[(i + 1) % hull.length];
    const l = dist(a, b);
    if (l < 1e-9) continue;
    const ux = (b.x - a.x) / l,
      uy = (b.y - a.y) / l;
    let u0 = Infinity,
      u1 = -Infinity,
      v0 = Infinity,
      v1 = -Infinity;
    for (const p of hull) {
      const u = (p.x - a.x) * ux + (p.y - a.y) * uy,
        v = -(p.x - a.x) * uy + (p.y - a.y) * ux;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    best = Math.min(best, (u1 - u0) * (v1 - v0));
  }
  return best > 0 ? shapeArea(s) / best : 0;
}

function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [],
    hi: Pt[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop();
    hi.push(q);
  }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

/** Unit direction from a along the polyline, measured `reach` mm out. */
function heading(path: Pt[], reach: number): Pt | null {
  const q = upTo(path, Math.min(reach, pathLen(path)));
  const e = q[q.length - 1];
  const l = dist(path[0], e);
  return l > 1e-6 ? { x: (e.x - path[0].x) / l, y: (e.y - path[0].y) / l } : null;
}

/**
 * Tidies the cuts between pieces in place (see the top of this file): ends near outline corners
 * move onto them, crossing cuts are slid apart, and square cuts on rectangular pieces are tilted.
 * Returns how many cuts moved.
 */
export function alignCuts(raw: Shape[], sil: Silhouette, o: AlignOptions): number {
  const mayJoin = o.mayJoin ?? (() => true);
  const corners = new PointHash(outlineCorners(sil.shapes));
  const onOutline = outlineTest(sil.shapes);
  const atCorner = (p: Pt) => !!corners.near(p, SAME * 2);
  const reach = snapReach(o.size);
  const gap = junctionGap(o.size);
  let moved = 0;

  /** One round: each piece changes at most once, since the joints describe the pieces as they were. */
  const round = (propose: (adj: Adjacency) => Move[][]): number => {
    const adj = extractJoints(raw, sil.shapes, sil.voids, sil.walls);
    const touched = new Set<number>();
    let n = 0;
    // each group holds the ways to fix one thing, best first: the first that works is taken
    for (const group of propose(adj)) {
      for (const m of group.sort((x, y) => x.score - y.score)) {
        const { a, b } = m.j;
        if (touched.has(a) || touched.has(b)) break;
        const two = m.two !== undefined ? m.two : apply(raw, m, o.lim);
        if (!two) continue;
        [raw[a], raw[b]] = two;
        touched.add(a).add(b);
        n++;
        break;
      }
    }
    return n;
  };
  const rounds = (propose: (adj: Adjacency) => Move[][]) => {
    for (let r = 0; r < 4; r++) {
      const n = round(propose);
      moved += n;
      if (!n) break;
    }
  };

  // 1. ends just short of a corner of the outline move onto it
  rounds((adj) => {
    const groups: Move[][] = [];
    for (const j of adj.joints) {
      if (!mayJoin(j.a, j.b) || j.length < 1) continue;
      ends(j).forEach((e, side) => {
        if (!onOutline(e) || atCorner(e)) return;
        const g: Move[] = [];
        for (const owner of [j.a, j.b]) {
          const bd = beyond(adj, j, e, owner);
          if (!bd || bd.joint >= 0) continue;
          // the first corner along the outline within reach
          let s = 0;
          for (let i = 1; i < bd.path.length && s <= reach; i++) {
            s += dist(bd.path[i - 1], bd.path[i]);
            if (s > reach) break;
            if (atCorner(bd.path[i])) {
              g.push({ j, side: side as 0 | 1, path: bd.path.slice(0, i + 1), score: s });
              break;
            }
          }
        }
        if (g.length) groups.push(g);
      });
    }
    return groups;
  });

  // 2. four pieces at (nearly) one point: slide one cut along another until the junctions stand apart
  if (o.junctions !== false)
    rounds((adj) => {
      const groups: Move[][] = [];
      // inner junctions: cut ends off the outline, with the joints that end there
      const at = new Map<string, { p: Pt; js: { j: Joint; side: 0 | 1 }[] }>();
      const key = (p: Pt) => `${Math.round(p.x / SAME)},${Math.round(p.y / SAME)}`;
      for (const j of adj.joints)
        ends(j).forEach((e, side) => {
          if (onOutline(e)) return;
          const k = key(e);
          if (!at.has(k)) at.set(k, { p: e, js: [] });
          at.get(k)!.js.push({ j, side: side as 0 | 1 });
        });
      const slides = (J: { js: { j: Joint; side: 0 | 1 }[] }, skip: number, need: number): Move[] => {
        const out: Move[] = [];
        for (const { j, side } of J.js) {
          if (j.id === skip || !mayJoin(j.a, j.b)) continue;
          const e = ends(j)[side];
          for (const owner of [j.a, j.b]) {
            const bd = beyond(adj, j, e, owner);
            // along another cut, not back along the short one (or out onto the outline)
            if (!bd || bd.joint < 0 || bd.joint === skip) continue;
            const L = pathLen(bd.path);
            // leave the far junction at least the gap away too
            if (L - need < gap) continue;
            const path = upTo(bd.path, need);
            out.push({ j, side, path, score: need * j.length });
          }
        }
        return out;
      };
      // two junctions joined by a short cut
      for (const s of adj.joints) {
        if (s.length >= gap) continue;
        const [p, q] = ends(s);
        const P = at.get(key(p)),
          Q = at.get(key(q));
        if (!P || !Q) continue;
        const need = gap * 1.1 - s.length;
        const g = [...slides(P, s.id, need), ...slides(Q, s.id, need)];
        if (g.length) groups.push(g);
      }
      // four or more cuts meeting at one point
      for (const J of at.values()) {
        if (J.js.length < 4) continue;
        const g = slides(J, -1, gap * 1.1);
        if (g.length) groups.push(g);
      }
      return groups;
    });

  // 3. square cuts on rectangular pieces are tilted, sliding one end along the outline, or along
  // the cut it meets
  if (o.tilt !== false)
    rounds((adj) => {
      const groups: Move[][] = [];
      const rect = raw.map((s) => rectangularity(s));
      for (const j of adj.joints) {
        if (!mayJoin(j.a, j.b) || (rect[j.a] < RECT && rect[j.b] < RECT)) continue;
        if (j.length < 3 || bend(j.pts) > 0.3) continue;
        const es = ends(j);
        const dir = { x: (es[1].x - es[0].x) / j.length, y: (es[1].y - es[0].y) / j.length };
        const g: Move[] = [];
        es.forEach((e, side) => {
          // an end at a corner is where it belongs
          if (atCorner(e)) return;
          const inner = !onOutline(e);
          for (const owner of [j.a, j.b]) {
            const bd = beyond(adj, j, e, owner);
            // along the outline from an end on it, along another cut from a junction
            if (!bd || (bd.joint >= 0) !== inner || (inner && !mayJoin(...pairOf(adj, bd.joint)))) continue;
            const h = heading(bd.path, 1);
            if (!h || Math.abs(h.x * dir.x + h.y * dir.y) >= Math.sin(SQUARE)) continue;
            // walk out until the cut, pivoting on its far end, leans TILT off square to the outline
            // here (it may already lean a little either way); a corner on the way ends the walk,
            // and is as good an end if the cut leans at least half as much there
            const far = es[1 - side];
            const lean = (c: Pt) => {
              const l = dist(far, c);
              return l > 1e-6 ? Math.abs(((c.x - far.x) * h.x + (c.y - far.y) * h.y) / l) : 0;
            };
            const total = pathLen(bd.path);
            let path: Pt[] | null = null,
              s = 0;
            for (let i = 1; i < bd.path.length && !path; i++) {
              const l = dist(bd.path[i - 1], bd.path[i]);
              // the first point along this edge that leans enough, in steps of 0.2 mm
              for (let t = Math.min(0.2, l); t <= l + 1e-9; t += 0.2) {
                const tt = Math.min(t, l);
                const c = { x: bd.path[i - 1].x + ((bd.path[i].x - bd.path[i - 1].x) * tt) / l, y: bd.path[i - 1].y + ((bd.path[i].y - bd.path[i - 1].y) * tt) / l };
                if (lean(c) >= Math.sin(TILT)) {
                  // keep clear of whatever ends the stretch: a corner, or another cut (a junction
                  // no nearer than junctions may be)
                  if (total - (s + tt) >= (inner ? gap : 1)) path = [...bd.path.slice(0, i), c];
                  break;
                }
              }
              s += l;
              if (path || s >= total) break;
              if (atCorner(bd.path[i])) {
                if (lean(bd.path[i]) >= Math.sin(TILT / 2)) path = bd.path.slice(0, i + 1);
                break;
              }
            }
            if (path) g.push({ j, side: side as 0 | 1, path, score: 0 });
          }
        });
        if (!g.length) continue;
        // the way that leaves the two pieces least rectangular
        for (const m of g) {
          m.two = apply(raw, m, o.lim);
          m.score = m.two ? Math.max(rectangularity(m.two[0]), rectangularity(m.two[1])) : Infinity;
        }
        const best = g.filter((m) => m.score < Math.max(rect[j.a], rect[j.b]));
        if (best.length) groups.push(best);
      }
      return groups;
    });

  return moved;
}
