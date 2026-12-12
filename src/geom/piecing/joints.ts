// Shared-boundary ("joint") extraction between hole-free piece polygons.
import type { Pt, Ring, Shape } from '../types';
import { pointInShape, segDist2 } from '../clip';

export interface Joint {
  id: number;
  a: number;
  b: number;
  /** open polyline along piece a's ring */
  pts: Pt[];
  length: number;
}

export interface Adjacency {
  joints: Joint[];
  /** per piece: boundary length on the pocket wall (outer silhouette ring) */
  wall: number[];
  /** per piece: boundary length on a counter (silhouette hole) */
  counter: number[];
  /** per piece: its edges on the pocket wall, each [from, to] in the direction of the piece's ring */
  wallSegs: [Pt, Pt][][];
  /** per piece: list of joint ids */
  byPiece: number[][];
  /**
   * per piece: its ring as consecutive runs, each either a joint (traversed reversed when `rev`) or a
   * stretch of silhouette boundary (joint -1, with its points). Null when the ring could not be split.
   */
  runs: (Run[] | null)[];
  /** per joint: found exactly once in each of its two pieces' rings (so a curved cut stays consistent) */
  matched: boolean[];
}

export interface Run {
  joint: number;
  rev: boolean;
  pts: Pt[];
}

const EPS = 0.004; // mm

export class SegHash {
  cell: number;
  map = new Map<number, number[]>();
  constructor(cell: number) {
    this.cell = cell;
  }
  private key(x: number, y: number) {
    return (x + 100000) * 200003 + (y + 100000);
  }
  add(id: number, a: Pt, b: Pt) {
    const x0 = Math.floor(Math.min(a.x, b.x) / this.cell),
      x1 = Math.floor(Math.max(a.x, b.x) / this.cell);
    const y0 = Math.floor(Math.min(a.y, b.y) / this.cell),
      y1 = Math.floor(Math.max(a.y, b.y) / this.cell);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const k = this.key(x, y);
        const l = this.map.get(k);
        if (l) l.push(id);
        else this.map.set(k, [id]);
      }
  }
  query(p: Pt): number[] {
    return this.map.get(this.key(Math.floor(p.x / this.cell), Math.floor(p.y / this.cell))) ?? [];
  }
}

/** Insert vertices of other rings that lie on an edge (resolves T-junctions). */
function resolveTJunctions(rings: Ring[]): Ring[] {
  const cell = 2;
  const vh = new Map<number, { p: Pt; r: number }[]>();
  const key = (x: number, y: number) => (Math.floor(x / cell) + 100000) * 200003 + (Math.floor(y / cell) + 100000);
  rings.forEach((r, ri) =>
    r.forEach((p) => {
      const k = key(p.x, p.y);
      const l = vh.get(k);
      if (l) l.push({ p, r: ri });
      else vh.set(k, [{ p, r: ri }]);
    }),
  );
  return rings.map((r, ri) => {
    const out: Pt[] = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i],
        b = r[(i + 1) % r.length];
      out.push(a);
      const ins: { t: number; p: Pt }[] = [];
      const x0 = Math.floor(Math.min(a.x, b.x) / cell),
        x1 = Math.floor(Math.max(a.x, b.x) / cell);
      const y0 = Math.floor(Math.min(a.y, b.y) / cell),
        y1 = Math.floor(Math.max(a.y, b.y) / cell);
      const dx = b.x - a.x,
        dy = b.y - a.y,
        l2 = dx * dx + dy * dy;
      if (l2 < 1e-12) continue;
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++)
          for (const v of vh.get((x + 100000) * 200003 + (y + 100000)) ?? []) {
            if (v.r === ri) continue;
            const t = ((v.p.x - a.x) * dx + (v.p.y - a.y) * dy) / l2;
            if (t <= 1e-6 || t >= 1 - 1e-6) continue;
            if (segDist2(v.p, a, b) > EPS * EPS) continue;
            if (Math.hypot(v.p.x - a.x, v.p.y - a.y) < EPS || Math.hypot(v.p.x - b.x, v.p.y - b.y) < EPS) continue;
            ins.push({ t, p: { x: a.x + t * dx, y: a.y + t * dy } });
          }
      ins.sort((p, q) => p.t - q.t);
      let last = a;
      for (const q of ins) {
        if (Math.hypot(q.p.x - last.x, q.p.y - last.y) > EPS) out.push(q.p);
        last = q.p;
      }
    }
    return out;
  });
}

/**
 * `voids`: regions beside the silhouette's outer ring where the frame has been cut away. An outer
 * edge inside one holds nothing, so it counts as a counter edge, not a wall.
 * `walls`: holes of the silhouette filled with glued-in L2 islands. A hole edge inside one holds the
 * piece like the frame does, so it counts as a wall.
 */
export function extractJoints(pieces: Shape[], silhouette: Shape[], voids: Shape[] = [], walls: Shape[] = []): Adjacency {
  const rings = resolveTJunctions(pieces.map((p) => p.outer));
  const segs: { a: Pt; b: Pt; piece: number }[] = [];
  const hash = new SegHash(1.5);
  rings.forEach((r, pi) => {
    for (let i = 0; i < r.length; i++) {
      const a = r[i],
        b = r[(i + 1) % r.length];
      hash.add(segs.length, a, b);
      segs.push({ a, b, piece: pi });
    }
  });
  // label each edge with the neighbouring piece (or -1)
  const labels: number[][] = rings.map(() => []);
  let si = 0;
  rings.forEach((r, pi) => {
    for (let i = 0; i < r.length; i++, si++) {
      const { a, b } = segs[si];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let best = -1,
        bd = EPS * EPS;
      for (const k of hash.query(m)) {
        const s = segs[k];
        if (s.piece === pi) continue;
        const d = segDist2(m, s.a, s.b);
        if (d <= bd) {
          bd = d;
          best = s.piece;
        }
      }
      labels[pi].push(best);
    }
  });

  // silhouette rings for wall/counter classification
  const silRings: { r: Ring; hole: boolean }[] = silhouette.flatMap((s) => [
    { r: s.outer, hole: false },
    ...s.holes.map((h) => ({ r: h, hole: true })),
  ]);
  const silHash = new SegHash(2);
  const silSegs: { a: Pt; b: Pt; hole: boolean }[] = [];
  for (const { r, hole } of silRings)
    for (let i = 0; i < r.length; i++) {
      const a = r[i],
        b = r[(i + 1) % r.length];
      silHash.add(silSegs.length, a, b);
      silSegs.push({ a, b, hole });
    }
  const classify = (m: Pt): 'wall' | 'counter' | 'none' => {
    let best: 'wall' | 'counter' | 'none' = 'none',
      bd = 0.05 * 0.05;
    for (const k of silHash.query(m)) {
      const d = segDist2(m, silSegs[k].a, silSegs[k].b);
      if (d < bd) {
        bd = d;
        best = silSegs[k].hole ? 'counter' : 'wall';
      }
    }
    if (best === 'wall' && voids.some((v) => pointInShape(m, v))) return 'counter';
    if (best === 'counter' && walls.some((v) => pointInShape(m, v))) return 'wall';
    return best;
  };

  const joints: Joint[] = [];
  const wall = pieces.map(() => 0);
  const counter = pieces.map(() => 0);
  const wallSegs: [Pt, Pt][][] = pieces.map(() => []);
  const byPiece: number[][] = pieces.map(() => []);
  const runs: (Run[] | null)[] = pieces.map(() => null);
  const pending: { pi: number; run: Run; other: number }[] = [];
  rings.forEach((r, pi) => {
    const lab = labels[pi];
    const n = r.length;
    for (let i = 0; i < n; i++) {
      if (lab[i] !== -1) continue;
      const a = r[i],
        b = r[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const c = classify({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      if (c === 'wall') {
        wall[pi] += len;
        wallSegs[pi].push([a, b]);
      } else if (c === 'counter') counter[pi] += len;
    }
    // runs of equal label (cyclic). Start at a label change.
    let start = -1;
    for (let i = 0; i < n; i++)
      if (lab[i] !== lab[(i - 1 + n) % n]) {
        start = i;
        break;
      }
    if (start < 0) {
      // whole ring has one label
      if (lab[0] > pi) {
        const pts = [...r, r[0]];
        const j: Joint = { id: joints.length, a: pi, b: lab[0], pts, length: polyLen(pts) };
        joints.push(j);
      }
      return;
    }
    const mine: Run[] = [];
    let off = 0;
    while (off < n) {
      const i0 = (start + off) % n;
      const L = lab[i0];
      const pts: Pt[] = [r[i0]];
      while (off < n && lab[(start + off) % n] === L) {
        pts.push(r[(start + off + 1) % n]);
        off++;
      }
      if (L > pi) {
        mine.push({ joint: joints.length, rev: false, pts });
        joints.push({ id: joints.length, a: pi, b: L, pts, length: polyLen(pts) });
      } else if (L >= 0) {
        const run: Run = { joint: -1, rev: false, pts };
        mine.push(run);
        pending.push({ pi, run, other: L });
      } else mine.push({ joint: -1, rev: false, pts });
    }
    runs[pi] = mine;
  });
  // match each run on the higher-numbered piece's ring to its joint (same stretch, opposite direction)
  const near = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) < 0.01;
  const hits = joints.map(() => 0);
  for (const { pi, run, other } of pending) {
    const j = joints.find(
      (k) => k.a === other && k.b === pi && near(k.pts[0], run.pts[run.pts.length - 1]) && near(k.pts[k.pts.length - 1], run.pts[0]),
    );
    if (j) {
      run.joint = j.id;
      run.rev = true;
      hits[j.id]++;
    }
  }
  const matched = hits.map((h) => h === 1);
  for (const j of joints) {
    byPiece[j.a].push(j.id);
    byPiece[j.b].push(j.id);
  }
  return { joints, wall, counter, wallSegs, byPiece, runs, matched };
}

export function polyLen(pts: Pt[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return L;
}

/** Point at arc length s along an open polyline, plus segment index. */
export function pointAt(pts: Pt[], s: number): { p: Pt; i: number } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (acc + l >= s || i === pts.length - 1) {
      const t = l > 0 ? Math.min(1, Math.max(0, (s - acc) / l)) : 0;
      return { p: { x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y) }, i };
    }
    acc += l;
  }
  return { p: pts[pts.length - 1], i: pts.length - 1 };
}

/** Sub-polyline between arc lengths s0 < s1. */
export function subPolyline(pts: Pt[], s0: number, s1: number): Pt[] {
  const out: Pt[] = [pointAt(pts, s0).p];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (acc > s0 + 1e-9 && acc < s1 - 1e-9) out.push(pts[i]);
  }
  out.push(pointAt(pts, s1).p);
  return out;
}
