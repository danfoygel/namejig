// Lock rule: can any piece move in the plane? (SPEC §3, "Lock rule")
//
// The pieces fill the pocket except for its open voids ("counters" here: holes too small to cut and
// glue in, and parts of the frame cut away at a thin neck; the name's other holes are glued-in gap
// parts, which hold like the wall), so a piece that can move at all can only move into one. This is checked as rigid-body mobility to first order:
// every piece gets a small in-plane velocity (slide x, slide y, turn), and every stretch of shared
// boundary forbids the two sides from pressing into each other (pocket wall: the piece may not
// press into the wall). The puzzle is locked when the only allowed motion is no motion at all.
// Knobs need no special case: a knob's undercut forbids pulling apart, so it holds by geometry.
//
// To keep it fast, rigid pairs are glued first, then bodies held by the wall (and by bodies
// already found held) are fixed one at a time; only what is left goes into small joint LPs.
import type { Pt, Ring } from '../types';
import type { Adjacency } from './joints';
import type { Knob } from './knobs';

export interface LockReport {
  ok: boolean;
  /** pieces that can slide or turn (alone or together with neighbours), i.e. into a counter */
  movable: number[];
  /** knobless joints at least minJoint long beside a movable piece: a knob there would help hold it */
  knobless: number[];
}

/** a contact sample: point on the boundary and unit normal pointing out of the body it belongs to */
interface Contact {
  p: Pt;
  n: Pt;
}

/** Motion of a body is (vx, vy, ω·L) at its reference point; L keeps turning on the same scale as sliding. */
const L = 25;
/**
 * The no-press rows get a tiny distinct slack (≈ PERTURB) so the simplex never stalls at the
 * degenerate start v = 0; a held body then reaches only ~PERTURB of motion, a free one O(1).
 * Motions below TOL (on a box of ±1) count as none; above SURE the LP can stop early.
 */
const PERTURB = 1e-9;
const TOL = 1e-5;
const SURE = 1e-3;

function signedArea(r: Ring): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j].x * r[i].y - r[i].x * r[j].y;
  return a / 2;
}

/**
 * Contact samples along a polyline that runs in the direction of its body's ring (orientation `s`).
 * The no-press condition is linear along a straight edge, so its two ends stand for all of it.
 */
function contacts(pts: Pt[], s: number, out: Contact[] = []): Contact[] {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i],
      b = pts[i + 1];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const n = { x: (s * dy) / l, y: (-s * dx) / l };
    out.push({ p: a, n }, { p: b, n });
  }
  return out;
}

/** The constraint row of one contact for a body with reference point c: row · motion ≤ 0. */
function row(k: Contact, c: Pt): [number, number, number] {
  return [k.n.x, k.n.y, ((k.p.x - c.x) * k.n.y - (k.p.y - c.y) * k.n.x) / L];
}

/**
 * Maximise obj · v subject to rows · v ≤ 0 (perturbed, see PERTURB) and -1 ≤ v ≤ 1: dense simplex
 * from v = 0, which is always feasible; steepest reduced cost, switching to Bland's rule on a long
 * degenerate run so it cannot cycle. Returns the optimum and the maximiser, or as soon as the
 * objective passes `stopAbove`.
 */
export function maxMotion(rows: ArrayLike<number>[], nv: number, obj: ArrayLike<number>, stopAbove = Infinity): { value: number; v: number[] } {
  // x = [v+, v-] ≥ 0; constraints [r, -r] x ≤ 0 and x ≤ 1
  const n = 2 * nv;
  const m = rows.length + n;
  const W = n + 1;
  const D = new Float64Array((m + 1) * W);
  rows.forEach((r, i) => {
    for (let k = 0; k < nv; k++) {
      D[i * W + k] = r[k];
      D[i * W + nv + k] = -r[k];
    }
    D[i * W + n] = PERTURB * (1 + ((i * 0.6180339887) % 1));
  });
  for (let k = 0; k < n; k++) {
    D[(rows.length + k) * W + k] = 1;
    D[(rows.length + k) * W + n] = 1;
  }
  for (let k = 0; k < nv; k++) {
    D[m * W + k] = -obj[k];
    D[m * W + nv + k] = obj[k];
  }
  const B = Int32Array.from({ length: m }, (_, i) => n + i);
  const N = Int32Array.from({ length: n }, (_, j) => j);
  const EPS = 1e-11;
  let stall = 0;
  for (let it = 0; it < 200000; it++) {
    // entering: most negative reduced cost, or the smallest index once stalled (Bland)
    let s = -1;
    const bland = stall > 50;
    for (let j = 0; j < n; j++) {
      const c = D[m * W + j];
      if (c < -EPS && (s < 0 || (bland ? N[j] < N[s] : c < D[m * W + s]))) s = j;
    }
    if (s < 0) break;
    // leaving: minimum ratio, ties to the smallest basis index
    let r = -1,
      best = Infinity;
    for (let i = 0; i < m; i++) {
      const a = D[i * W + s];
      if (a <= EPS) continue;
      const q = D[i * W + n] / a;
      if (q < best - 1e-18 || (q <= best + 1e-18 && r >= 0 && B[i] < B[r])) {
        best = q;
        r = i;
      }
    }
    if (r < 0) return { value: Infinity, v: new Array(nv).fill(0) }; // cannot happen inside the box
    const inv = 1 / D[r * W + s];
    for (let i = 0; i <= m; i++) {
      if (i === r) continue;
      const f = D[i * W + s] * inv;
      if (f === 0) continue;
      for (let j = 0; j < W; j++) if (j !== s) D[i * W + j] -= D[r * W + j] * f;
      D[i * W + s] = -f;
    }
    for (let j = 0; j < W; j++) if (j !== s) D[r * W + j] *= inv;
    D[r * W + s] = inv;
    const t = B[r];
    B[r] = N[s];
    N[s] = t;
    stall = best > 1e-15 ? 0 : stall + 1;
    if (D[m * W + n] > stopAbove) break;
    if (it === 199999) return { value: Infinity, v: new Array(nv).fill(0) }; // give up: report as movable
  }
  const x = new Array(n).fill(0);
  for (let i = 0; i < m; i++) if (B[i] < n) x[B[i]] = D[i * W + n];
  return { value: D[m * W + n], v: Array.from({ length: nv }, (_, k) => x[k] - x[nv + k]) };
}

/** Can a single body with these constraint rows (3 columns) move at all? */
function canMove(rows: ArrayLike<number>[]): boolean {
  if (rows.length < 3) return true;
  for (let k = 0; k < 3; k++)
    for (const sg of [1, -1]) {
      const obj = [0, 0, 0];
      obj[k] = sg;
      if (maxMotion(rows, 3, obj, SURE).value > TOL) return true;
    }
  return false;
}

function dedupe(rows: number[][]): number[][] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = r.map((x) => Math.round(x * 1e7)).join(',');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Lock check over the final cut curves. `rings` are the pieces' outlines (for orientation and
 * reference points), `cuts[j]` the cut curve of joint j running along piece a's ring.
 */
export function lockRule(adj: Adjacency, rings: Ring[], cuts: Pt[][], knobs: (Knob | null)[], minJoint = 0): LockReport {
  const n = rings.length;
  const sign = rings.map((r) => (signedArea(r) >= 0 ? 1 : -1));
  const centre = rings.map((r) => {
    let x = 0,
      y = 0;
    for (const p of r) {
      x += p.x;
      y += p.y;
    }
    return { x: x / Math.max(1, r.length), y: y / Math.max(1, r.length) };
  });
  const wallC = rings.map((_, i) => {
    const out: Contact[] = [];
    for (const [a, b] of adj.wallSegs[i] ?? []) contacts([a, b], sign[i], out);
    return out;
  });
  // per joint: contacts with normals pointing out of piece a
  const jointC = adj.joints.map((j) => contacts(cuts[j.id] ?? j.pts, sign[j.a]));

  // 1. glue pairs that a joint alone holds rigidly together (a knob does)
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const j of adj.joints) {
    if (!knobs[j.id] || !jointC[j.id].length) continue; // without an undercut the two can always pull apart
    const c = centre[j.a];
    if (!canMove(dedupe(jointC[j.id].map((k) => row(k, c))))) parent[find(j.a)] = find(j.b);
  }
  const bodyOf = Array.from({ length: n }, (_, i) => find(i));
  const bodies = [...new Set(bodyOf)];
  const bi = new Map(bodies.map((b, k) => [b, k]));
  const body = bodyOf.map((b) => bi.get(b)!);
  const K = bodies.length;
  const bc = Array.from({ length: K }, () => ({ x: 0, y: 0, c: 0 }));
  for (let i = 0; i < n; i++) {
    const q = bc[body[i]];
    q.x += centre[i].x;
    q.y += centre[i].y;
    q.c++;
  }
  const bref = bc.map((q) => ({ x: q.x / q.c, y: q.y / q.c }));
  const wallRows: number[][][] = Array.from({ length: K }, () => []);
  for (let i = 0; i < n; i++) for (const k of wallC[i]) wallRows[body[i]].push(row(k, bref[body[i]]));
  // contacts between different bodies, each seen from both sides
  const links: { a: number; b: number; ra: number[]; rb: number[] }[] = [];
  const linksOf: number[][] = Array.from({ length: K }, () => []);
  for (const j of adj.joints) {
    const A = body[j.a],
      Bd = body[j.b];
    if (A === Bd) continue;
    for (const k of jointC[j.id]) {
      // A may not press into B: (u_A - u_B) · n ≤ 0
      const ra = row(k, bref[A]);
      const rb = row(k, bref[Bd]).map((x) => -x);
      linksOf[A].push(links.length);
      linksOf[Bd].push(links.length);
      links.push({ a: A, b: Bd, ra, rb });
    }
  }
  const rowsFor = (b: number, held: (o: number) => boolean): number[][] => {
    const rs = [...wallRows[b]];
    for (const li of linksOf[b]) {
      const l = links[li];
      const other = l.a === b ? l.b : l.a;
      if (!held(other)) continue;
      // with the other side still, only this side's part of the row remains
      rs.push(l.a === b ? l.ra : l.rb);
    }
    return dedupe(rs);
  };

  // 2. fix bodies held still by the wall and by bodies already fixed
  const fixed = new Uint8Array(K);
  const moving = new Uint8Array(K);
  const queued = new Uint8Array(K);
  const settle = (start: number[]) => {
    const queue = start.filter((b) => !fixed[b] && !moving[b]);
    for (const b of queue) queued[b] = 1;
    while (queue.length) {
      const b = queue.shift()!;
      queued[b] = 0;
      if (fixed[b] || canMove(rowsFor(b, (o) => fixed[o] === 1))) continue;
      fixed[b] = 1;
      for (const li of linksOf[b]) {
        const o = links[li].a === b ? links[li].b : links[li].a;
        if (!fixed[o] && !moving[o] && !queued[o]) {
          queued[o] = 1;
          queue.push(o);
        }
      }
    }
  };
  settle(bodies.map((_, b) => b));

  // 3. a body that can move with everything around it held still is movable
  for (let b = 0; b < K; b++) if (!fixed[b] && canMove(rowsFor(b, () => true))) moving[b] = 1;

  // 4. the rest could only move together with others. Take them one at a time, over the bodies
  // still free around them; one proved still is fixed, which may let step 2 fix its neighbours.
  for (let b0 = 0; b0 < K; b0++) {
    if (fixed[b0] || moving[b0]) continue;
    const comp = [b0];
    const col = new Map([[b0, 0]]);
    for (let q = 0; q < comp.length; q++)
      for (const li of linksOf[comp[q]]) {
        const o = links[li].a === comp[q] ? links[li].b : links[li].a;
        if (!fixed[o] && !col.has(o)) {
          col.set(o, 3 * comp.length);
          comp.push(o);
        }
      }
    const nv = 3 * comp.length;
    const rows: number[][] = [];
    const put = (parts: [number, number[]][]) => {
      const r = new Array(nv).fill(0);
      for (const [b, rr] of parts) for (let k = 0; k < 3; k++) r[col.get(b)! + k] += rr[k];
      rows.push(r);
    };
    for (const b of comp) for (const r of wallRows[b]) put([[b, r]]);
    const seen = new Set<number>();
    for (const b of comp)
      for (const li of linksOf[b]) {
        if (seen.has(li)) continue;
        seen.add(li);
        const l = links[li];
        const fa = col.has(l.a),
          fb = col.has(l.b);
        if (fa && fb) put([[l.a, l.ra], [l.b, l.rb]]);
        else if (fa) put([[l.a, l.ra]]);
        else if (fb) put([[l.b, l.rb]]);
      }
    const R = dedupe(rows);
    let moved = false;
    for (let k = 0; k < 3 && !moved; k++)
      for (const sg of [1, -1]) {
        const obj = new Array(nv).fill(0);
        obj[k] = sg;
        const { value, v } = maxMotion(R, nv, obj, SURE);
        if (value <= TOL) continue;
        // everything that clearly moves in this motion is movable (the rest gets its own turn)
        for (const o of comp) if (Math.max(...[0, 1, 2].map((t) => Math.abs(v[col.get(o)! + t]))) > SURE) moving[o] = 1;
        moving[b0] = 1;
        moved = true;
        break;
      }
    if (!moved) {
      fixed[b0] = 1;
      settle(linksOf[b0].map((li) => (links[li].a === b0 ? links[li].b : links[li].a)));
    }
  }

  const movable: number[] = [];
  for (let i = 0; i < n; i++) if (moving[body[i]]) movable.push(i);
  const mv = new Set(movable);
  const knobless = adj.joints.filter((j) => !knobs[j.id] && j.length >= minJoint && (mv.has(j.a) || mv.has(j.b))).map((j) => j.id);
  return { ok: movable.length === 0, movable, knobless };
}
