// Jigsaw cuts in the classic shape. Every joint becomes the familiar jigsaw edge: a gently bowed line
// with one round tab in the middle, built from three cubic Béziers. The parametrisation follows
// Draradech's jigsaw generator (https://draradech.github.io/jigsaw/, released by its author as CC0):
// tab size t ≈ 10 % of the edge, small random jitter on the bows, tab position, tab height and head lean.
// Here the tab is sized in millimetres (never thinner than the minimum neck) and placed on the joint
// between two pieces; uniqueness comes from the whole cut and is proved at run time.
import type { Pt, Shape } from '../types';
import { pointInShape, segDist2 } from '../clip';
import type { Rng } from '../rng';
import { pointAt, type Adjacency, type Joint } from './joints';

/** Classic edge parameters, all in mm, in local coords (x along the joint, y towards the receiver). */
export interface TabParams {
  /** tab unit: neck ≈ 1.2–1.9 T wide (depending on n and the edge length), tab ≈ 2.3 T tall */
  T: number;
  /** tab centre offset from the middle of the joint */
  b: number;
  /** tab height offset */
  c: number;
  /** head lean against the neck */
  d: number;
  /** head spread: the head's control points sit ±h·T from the tab centre (classic: 2) */
  h: number;
  /** head height: the head's control points sit v·T above the base (classic: 3) */
  v: number;
  /** neck pinch: the neck's control points sit ±n·T from the tab centre (classic: 1) */
  n?: number;
}

export interface CutParams {
  /** null: no tab, just the bowed edge */
  tab: TabParams | null;
  /** classic shoulder jitter: control points at 20 % and 80 % of the edge */
  a: number;
  e: number;
  /** the edge's overall bow: a cubic baseline with control points p, q at 1/3 and 2/3 of the joint */
  p: number;
  q: number;
  /** tab goes from b into a instead of a into b */
  flipSide: boolean;
}

export interface Knob {
  joint: number;
  owner: number;
  receiver: number;
  params: TabParams;
  /** tab outline, shoulder to shoulder (world coords) */
  outline: Pt[];
}

export interface Cut {
  joint: number;
  params: CutParams;
  /** the cut between the two pieces, from joint.pts[0] to joint.pts[last] */
  curve: Pt[];
  knob: Knob | null;
}

export interface KnobLimits {
  minNeck: number;
  minWall: number;
  lockMargin: number;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n: number, out: Pt[]) {
  for (let i = 1; i <= n; i++) {
    const t = i / n,
      u = 1 - t;
    const A = u * u * u,
      B = 3 * u * u * t,
      C = 3 * u * t * t,
      D = t * t * t;
    out.push({ x: A * p0.x + B * p1.x + C * p2.x + D * p3.x, y: A * p0.y + B * p1.y + C * p2.y + D * p3.y });
  }
}

/**
 * The classic edge from (0,0) to (L,0) in local coords. Returns the polyline and the index range of
 * the tab (from the middle of the first curve to the middle of the last).
 */
export function classicEdge(L: number, p: CutParams): { pts: Pt[]; k0: number; k1: number } {
  const pts: Pt[] = [{ x: 0, y: 0 }];
  const P9 = { x: L, y: 0 };
  if (!p.tab) {
    cubic(pts[0], { x: 0.2 * L, y: p.a }, { x: 0.8 * L, y: p.e }, P9, Math.max(8, Math.ceil(L / 0.4)), pts);
    return { pts, k0: -1, k1: -1 };
  }
  const { T, b, c, d, h, v } = p.tab;
  const n = p.tab.n ?? 1;
  const m = L / 2 + b;
  // shoulders 3 T either side of the tab (the classic 20 % / 80 % of the edge at t = 0.1 L), so the
  // tab keeps its shape on short edges too
  const P1 = { x: clamp(m - 3 * T, 0.04 * L, 0.2 * L), y: p.a },
    P8 = { x: clamp(m + 3 * T, 0.8 * L, 0.96 * L), y: p.e };
  const P2 = { x: m + d, y: -T + c },
    P3 = { x: m - n * T, y: T + c },
    P4 = { x: m - h * T - d, y: v * T + c },
    P5 = { x: m + h * T - d, y: v * T + c },
    P6 = { x: m + n * T, y: T + c },
    P7 = { x: m + d, y: -T + c };
  const n1 = Math.max(16, Math.ceil(L / 0.4));
  cubic(pts[0], P1, P2, P3, n1, pts);
  const k0 = Math.floor(n1 / 2);
  cubic(P3, P4, P5, P6, 40, pts);
  const k1 = pts.length - 1 + Math.ceil(n1 / 2);
  cubic(P6, P7, P8, P9, n1, pts);
  return { pts, k0, k1 };
}

/** Widths of a tab along y: neck (narrowest below the head) and head (widest). Baseline y = 0. */
export function knobWidths(local: Pt[]): { neck: number; head: number; top: number } {
  const ring = local;
  let top = 0;
  for (const p of ring) top = Math.max(top, p.y);
  const widthAt = (y: number) => {
    const xs: number[] = [];
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i],
        b = ring[i + 1];
      if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
    if (xs.length < 2) return 0;
    return Math.max(...xs) - Math.min(...xs);
  };
  let neck = Infinity,
    head = 0,
    yNeck = 0;
  for (let i = 1; i < 40; i++) {
    const y = (top * i) / 40;
    const w = widthAt(y);
    if (y < top * 0.55 && w < neck && w > 0) {
      neck = w;
      yNeck = y;
    }
  }
  for (let i = 1; i < 40; i++) {
    const y = yNeck + ((top - yNeck) * i) / 40;
    head = Math.max(head, widthAt(y));
  }
  return { neck, head, top };
}

/** Tab section of a classic edge, shifted so its baseline is y = 0, for width checks. */
function tabSection(e: { pts: Pt[]; k0: number; k1: number }, c: number): Pt[] {
  return e.pts.slice(e.k0, e.k1 + 1).map((q) => ({ x: q.x, y: q.y - c }));
}

// Tab shape ranges. A slightly pinched neck (n < 1) under a wide head spread gives the round,
// bulbous head of a real puzzle tab and locks at a smaller size than the classic n = 1.
const N_MIN = 0.8,
  N_MAX = 1,
  H_MIN = 2.0,
  H_MAX = 2.5,
  V_MIN = 2.5,
  V_MAX = 3.1;
const NECK_SLACK = 1.06,
  LOCK_SLACK = 1.12;

/** Sideways reach of the tab (above the base) from the tab centre. */
function tabReach(e: { pts: Pt[]; k0: number; k1: number }, m: number, c: number): number {
  let r = 0;
  for (let i = e.k0; i <= e.k1; i++) if (e.pts[i].y - c > 0.3) r = Math.max(r, Math.abs(e.pts[i].x - m));
  return r;
}

type TabShape = Omit<TabParams, 'T' | 'b' | 'c' | 'd'> & { cf: number; df: number };
const shapeAt = (s: TabShape, T: number): TabParams => ({ T, b: 0, c: s.cf * T, d: s.df * T, h: s.h, v: s.v, n: s.n });

/**
 * Smallest tab unit for this tab shape on an edge of length L whose neck and head overhang meet
 * the limits (with a little slack for the bow), and the tab's reach per unit T at that size.
 * The shape depends on L (the shoulders sit at 20 % and 80 % of the edge), so it is measured.
 */
export function minTabUnit(lim: KnobLimits, L: number, s: TabShape): { T: number; reachPerT: number } {
  const measure = (T: number) => {
    const p = shapeAt(s, T);
    const e = classicEdge(L, { tab: p, a: 0, e: 0, p: 0, q: 0, flipSide: false });
    const w = knobWidths(tabSection(e, p.c));
    return { r: Math.max((lim.minNeck * NECK_SLACK) / w.neck, (lim.lockMargin * LOCK_SLACK) / Math.max(1e-6, w.head - w.neck)), reach: tabReach(e, L / 2, p.c) };
  };
  let T = 2.5;
  let m = measure(T);
  for (let it = 0; it < 6 && Math.abs(m.r - 1) > 0.005; it++) {
    T *= m.r;
    m = measure(T);
  }
  for (let it = 0; it < 6 && m.r > 1; it++) {
    T *= 1.02 * m.r;
    m = measure(T);
  }
  return { T, reachPerT: m.reach / T };
}

/**
 * Shortest joint that gets a knob: the widest of the regular tab shapes (the corners of the neck
 * pinch and head spread ranges) at the smallest size its neck and lock margin allow, with minWall
 * of acrylic either side. There is no fixed floor: the three limits alone decide. Which shape is
 * widest depends on which limit binds: a wide head when the neck does, a narrow head (little
 * natural overhang) when the lock margin does.
 * A tab's shape depends on the joint's length, so each length is found by fixed-point iteration.
 */
export function minKnobJoint(lim: KnobLimits): number {
  let worst = 0;
  for (const n of [N_MIN, N_MAX])
    for (const h of [H_MIN, H_MAX]) {
      const s: TabShape = { n, h, v: (V_MIN + V_MAX) / 2, cf: 0, df: 0 };
      let L = 10;
      for (let it = 0; it < 8; it++) {
        const { T, reachPerT } = minTabUnit(lim, L, s);
        const next = 2 * reachPerT * T + 2 * lim.minWall;
        const done = Math.abs(next - L) < 0.01;
        L = next;
        if (done) break;
      }
      worst = Math.max(worst, L);
    }
  return worst;
}

export function drawCut(rng: Rng, lim: KnobLimits, L: number, withTab: boolean, effort = 0): CutParams {
  // The classic generator's jitter (±4 %) is too slight to tell cuts apart at τ = 0.75 mm: the tab
  // alone, at the size the minimum neck forces, varies too little. So each edge also bows as a whole,
  // like the curved edges of a real puzzle: one smooth C or S curve (up to about ±15 % of the edge),
  // with the classic edge laid along it.
  const jit = 0.03 * L;
  const a = rng.range(-jit, jit),
    e = rng.range(-jit, jit);
  const bow = 0.2 * L * (1 - 0.4 * effort);
  const p = rng.range(-bow, bow),
    q = rng.range(-bow, bow);
  const flipSide = rng.next() < 0.5;
  if (!withTab) return { tab: null, a: 0, e: 0, p: p * 0.6, q: q * 0.6, flipSide };
  // later attempts also try squatter, more compact tabs (straighter neck, narrower head spread), for
  // short joints and thin pieces that cannot take a full-size one
  const sq = Math.min(1, effort);
  const shape: TabShape = {
    n: rng.range(N_MIN + (N_MAX - N_MIN) * 0.7 * sq, N_MAX),
    h: rng.range(H_MIN, H_MAX - (H_MAX - H_MIN) * 0.7 * sq),
    v: rng.range(V_MIN - 0.5 * sq, V_MAX - 0.7 * sq),
    cf: rng.range(-0.4, 0.4 - 0.5 * sq),
    df: rng.range(-0.2, 0.2),
  };
  const { T: Tmin, reachPerT } = minTabUnit(lim, L, shape);
  // Tab sizes vary from the minimum up to 2.2× it, within the room the edge has (later attempts use
  // smaller tabs), and the tab sits anywhere from 30 % to 70 % along the edge. Size is what tells cuts
  // apart best: on a 23 mm joint this gives ~85 provably distinct cuts, against ~26 with 1.4× and
  // the classic 40–60 % placement (mirror images count as the same cut, so only |offset| helps).
  const Tfit = (L / 2 - 0.5 - lim.minWall) / reachPerT;
  const Ttop = Math.max(Tmin, Math.min(Tfit, Math.max(2.2 * Tmin, 0.13 * L) * (1 - 0.4 * effort)));
  const T = rng.range(Tmin, Ttop);
  // tabs sit visibly off-centre where there is room: a cut must not match its own mirror image (a
  // flipped piece); on short edges the lean, shoulders and bow carry the asymmetry and the proof decides
  const room = Math.max(0, L / 2 - reachPerT * T - lim.minWall);
  const off = Math.min(room, Math.max(1.1, rng.range(0.04, 0.2) * L));
  return { tab: { ...shapeAt(shape, T), b: rng.sign() * off }, a, e, p, q, flipSide };
}

// ---------- base path: the joint, resampled and (if bent) smoothed ----------

interface Base {
  P: Pt[];
  N: Pt[];
  ds: number;
  L: number;
}

function resample(pts: Pt[], step: number): Pt[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const L = cum[cum.length - 1];
  const m = Math.max(2, Math.ceil(L / step));
  const out: Pt[] = [];
  let j = 1;
  for (let i = 0; i <= m; i++) {
    const s = (L * i) / m;
    while (j < pts.length - 1 && cum[j] < s) j++;
    const l = cum[j] - cum[j - 1];
    const t = l > 0 ? clamp((s - cum[j - 1]) / l, 0, 1) : 0;
    out.push({ x: pts[j - 1].x + t * (pts[j].x - pts[j - 1].x), y: pts[j - 1].y + t * (pts[j].y - pts[j - 1].y) });
  }
  out[0] = pts[0];
  out[m] = pts[pts.length - 1];
  return out;
}

function basePath(pts: Pt[], smooth = true): Base {
  let P = resample(pts, 0.25);
  if (smooth && pts.length > 2) {
    // smooth bends (Laplacian, end points fixed), then make the spacing uniform again
    for (let it = 0; it < 80; it++) {
      const Q = P.slice();
      for (let i = 1; i + 1 < P.length; i++) Q[i] = { x: 0.5 * P[i].x + 0.25 * (P[i - 1].x + P[i + 1].x), y: 0.5 * P[i].y + 0.25 * (P[i - 1].y + P[i + 1].y) };
      P = Q;
    }
    P = resample(P, 0.25);
  }
  const m = P.length - 1;
  let L = 0;
  for (let i = 1; i <= m; i++) L += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y);
  const N = P.map((_, i) => {
    const a = P[Math.max(0, i - 1)],
      b = P[Math.min(m, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
  });
  return { P, N, ds: L / m, L };
}

/** Largest curvature magnitude of the base within ±r of arc length U (from the turn of its normal). */
/**
 * Largest curvature near U that pinches a tab laid on side `side` of the base (in units of N).
 * With N = t rotated +90° and t turning at rate k, the point P + s·N moves at (1 − s·k) times the
 * base speed: widths at height y on side `side` scale by 1 − side·k·y. Bending the other way widens
 * the tab (neck and head overhang both grow), so only side·k > 0 counts.
 */
function curvatureAt(b: Base, U: number, r: number, side: number): number {
  let k = 0;
  const step = Math.max(0.5, r / 4);
  for (let u = Math.max(0, U - r); u + step <= Math.min(b.L, U + r) + 1e-9; u += step) {
    const n0 = baseAt(b, u).n,
      n1 = baseAt(b, u + step).n;
    k = Math.max(k, (side * Math.atan2(n0.x * n1.y - n0.y * n1.x, n0.x * n1.x + n0.y * n1.y)) / step);
  }
  return k;
}

function baseAt(b: Base, U: number): { p: Pt; n: Pt } {
  const f = clamp(U / b.ds, 0, b.P.length - 1);
  const i = Math.min(b.P.length - 2, Math.floor(f));
  const t = f - i;
  const p = { x: b.P[i].x + t * (b.P[i + 1].x - b.P[i].x), y: b.P[i].y + t * (b.P[i + 1].y - b.P[i].y) };
  const nx = b.N[i].x + t * (b.N[i + 1].x - b.N[i].x),
    ny = b.N[i].y + t * (b.N[i + 1].y - b.N[i].y);
  const l = Math.hypot(nx, ny) || 1;
  return { p, n: { x: nx / l, y: ny / l } };
}

// ---------- obstacle grid ----------

class SegGrid {
  private cell: number;
  private map = new Map<number, number[]>();
  private segs: [Pt, Pt][] = [];
  constructor(cell: number) {
    this.cell = cell;
  }
  private key(x: number, y: number) {
    return (x + 50000) * 100003 + (y + 50000);
  }
  add(a: Pt, b: Pt) {
    const id = this.segs.length;
    this.segs.push([a, b]);
    const c = this.cell;
    for (let y = Math.floor(Math.min(a.y, b.y) / c); y <= Math.floor(Math.max(a.y, b.y) / c); y++)
      for (let x = Math.floor(Math.min(a.x, b.x) / c); x <= Math.floor(Math.max(a.x, b.x) / c); x++) {
        const k = this.key(x, y);
        const l = this.map.get(k);
        if (l) l.push(id);
        else this.map.set(k, [id]);
      }
    return id;
  }
  addPolyline(pts: Pt[]) {
    for (let i = 0; i + 1 < pts.length; i++) this.add(pts[i], pts[i + 1]);
  }
  /** Does segment `id` properly cross any other segment that is not its neighbour in the list? */
  crossesOther(id: number): boolean {
    const [a, b] = this.segs[id];
    const c = this.cell;
    const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    for (let y = Math.floor(Math.min(a.y, b.y) / c); y <= Math.floor(Math.max(a.y, b.y) / c); y++)
      for (let x = Math.floor(Math.min(a.x, b.x) / c); x <= Math.floor(Math.max(a.x, b.x) / c); x++)
        for (const k of this.map.get(this.key(x, y)) ?? []) {
          if (Math.abs(k - id) < 2) continue;
          const [p, q] = this.segs[k];
          if (o(a, b, p) * o(a, b, q) < 0 && o(p, q, a) * o(p, q, b) < 0) return true;
        }
    return false;
  }
  /** min(cap, distance to the nearest segment accepted by `keep`) */
  dist(p: Pt, cap: number, keep?: (id: number) => boolean): number {
    const c = this.cell;
    let best = cap * cap;
    const seen = new Set<number>();
    for (let y = Math.floor((p.y - cap) / c); y <= Math.floor((p.y + cap) / c); y++)
      for (let x = Math.floor((p.x - cap) / c); x <= Math.floor((p.x + cap) / c); x++)
        for (const id of this.map.get(this.key(x, y)) ?? []) {
          if (seen.has(id)) continue;
          seen.add(id);
          if (keep && !keep(id)) continue;
          const d = segDist2(p, this.segs[id][0], this.segs[id][1]);
          if (d < best) best = d;
        }
    return Math.sqrt(best);
  }
}

// ---------- cut context: current cut of every joint ----------

export class CutContext {
  readonly adj: Adjacency;
  readonly raw: Shape[];
  readonly lim: KnobLimits;
  /** current cut curve per joint (initially the straight joint) */
  readonly cur: Pt[][];
  /** closed rings every cut must keep clear of, like any edge (hanging holes through the border) */
  keepOut: Pt[][];
  constructor(adj: Adjacency, raw: Shape[], lim: KnobLimits, keepOut: Pt[][] = []) {
    this.adj = adj;
    this.raw = raw;
    this.lim = lim;
    this.cur = adj.joints.map((j) => j.pts);
    this.keepOut = keepOut;
  }
  /** Boundary of pieces a and b except joint `skip`, as a segment grid. */
  obstacles(a: number, b: number, skip: number): SegGrid {
    const g = new SegGrid(2);
    for (const pc of [a, b])
      for (const run of this.adj.runs[pc] ?? []) {
        if (run.joint === skip) continue;
        if (run.joint >= 0 && pc === b && this.adj.joints[run.joint].a === a) continue; // shared with a: added once
        g.addPolyline(run.joint >= 0 ? this.cur[run.joint] : run.pts);
      }
    for (const r of this.keepOut) g.addPolyline([...r, r[0]]);
    return g;
  }
}

export const knobReject: Record<string, number> = {};
const rej = (r: string) => ((knobReject[r] = (knobReject[r] ?? 0) + 1), null);

/** Build the cut for a joint. Returns null if it does not fit the pieces with the required walls. */
export function buildCut(j: Joint, params: CutParams, ctx: CutContext): Cut | null {
  const { raw } = ctx;
  const closed = Math.hypot(j.pts[0].x - j.pts[j.pts.length - 1].x, j.pts[0].y - j.pts[j.pts.length - 1].y) < 1e-6;
  if (closed || !ctx.adj.runs[j.a] || !ctx.adj.runs[j.b] || !ctx.adj.matched[j.id]) return rej('rigid');
  const base0 = basePath(j.pts);
  const L0 = base0.L;

  // which side of the joint (along +N) piece b lies on
  const A = raw[j.a],
    B = raw[j.b];
  let sideB = 0;
  for (const U of [L0 / 2, L0 / 3, (2 * L0) / 3])
    for (const d of [0.3, 0.1, 0.03]) {
      if (sideB) break;
      const { p, n } = baseAt(base0, U);
      const plus = { x: p.x + d * n.x, y: p.y + d * n.y },
        minus = { x: p.x - d * n.x, y: p.y - d * n.y };
      if (pointInShape(plus, B) && pointInShape(minus, A)) sideB = 1;
      else if (pointInShape(minus, B) && pointInShape(plus, A)) sideB = -1;
    }
  if (!sideB) return rej('side');

  // A joint with a corner in it (left by a merge) is first cut straight across from end to end, like
  // the edges of a real puzzle; only if that does not fit does the cut follow the smoothed bend.
  const P = j.pts[0],
    Q = j.pts[j.pts.length - 1];
  const cl = Math.hypot(Q.x - P.x, Q.y - P.y);
  let dev = 0;
  for (const r of j.pts) dev = Math.max(dev, Math.abs((Q.x - P.x) * (r.y - P.y) - (Q.y - P.y) * (r.x - P.x)) / cl);
  if (dev > 0.05) {
    const c = layCut(j, params, ctx, basePath([P, Q]), sideB);
    if (c) return c;
  }
  return layCut(j, params, ctx, base0, sideB);
}

/** Lay the bowed classic edge along `base0` (the joint or its chord) and check it fits. */
function layCut(j: Joint, params: CutParams, ctx: CutContext, base0: Base, sideB: number): Cut | null {
  const { lim, raw } = ctx;
  const L0 = base0.L;
  const A = raw[j.a],
    B = raw[j.b];

  // the bowed baseline: a smooth cubic off the joint, then re-parametrised by arc length
  const bowBase = (scale: number): Base => {
    const local: Pt[] = [{ x: 0, y: 0 }];
    cubic(local[0], { x: L0 / 3, y: params.p * scale }, { x: (2 * L0) / 3, y: params.q * scale }, { x: L0, y: 0 }, Math.max(16, Math.ceil(L0 / 0.25)), local);
    const world = local.map((q) => {
      const { p, n } = baseAt(base0, clamp(q.x, 0, L0));
      return { x: p.x + q.y * n.x, y: p.y + q.y * n.y };
    });
    world[0] = j.pts[0];
    world[world.length - 1] = j.pts[j.pts.length - 1];
    return basePath(world, false);
  };

  const tab = params.tab;
  const owner = params.flipSide ? j.b : j.a;
  const receiver = params.flipSide ? j.a : j.b;
  // local +y points to the receiver: +N if that is b's side
  const sgn = receiver === j.b ? sideB : -sideB;
  // Lay the edge on the bowed baseline. If the bow's curvature at the tab would pinch the neck or the
  // head's overhang below the limits, flatten the bow just enough (laid along a curve of curvature κ,
  // a width at height y scales by 1 ∓ κy).
  let base = bowBase(1);
  let edge = classicEdge(base.L, params);
  if (tab) {
    let ok = false;
    for (let it = 0, scale = 1; it < 4 && !ok; it++) {
      if (it) {
        base = bowBase(scale);
        edge = classicEdge(base.L, params);
      }
      const L = base.L;
      // quick reject: the head would come too close to the joint's ends (the wall checks below are exact)
      if (L / 2 - Math.abs(tab.b) < tabReach(edge, L / 2 + tab.b, tab.c) + 0.5 * lim.minWall) return rej('short');
      const w = knobWidths(tabSection(edge, tab.c));
      const yNeck = 1.3 * (tab.T + Math.abs(tab.c)),
        yHead = (tab.v - 0.6) * tab.T + Math.abs(tab.c);
      // largest curvature the tab tolerates
      const kNeck = (1 - (lim.minNeck - 0.05) / w.neck) / yNeck;
      const kLock = (w.head - w.neck - lim.lockMargin) / Math.max(1e-9, w.head * yHead - w.neck * yNeck);
      const kMax = Math.min(kNeck, kLock);
      if (kMax <= 0) return rej(kNeck <= 0 ? 'neck' : 'lock');
      const kappa = curvatureAt(base, L / 2 + tab.b, tab.h * tab.T, sgn);
      if (kappa <= kMax) ok = true;
      else scale = it === 2 ? 0 : scale * Math.min(0.9, (0.85 * kMax) / kappa);
    }
    if (!ok) return rej('bend');
  }
  const L = base.L;
  const W = (U: number, v: number): Pt => {
    const { p, n } = baseAt(base, U);
    return { x: p.x + v * n.x, y: p.y + v * n.y };
  };
  const pts = edge.pts.map((q, i) => ({ p: W(clamp(q.x, 0, L), sgn * q.y), U: clamp(q.x, 0, L), inTab: i >= edge.k0 && i <= edge.k1 && Math.abs(q.y) > 0.3 }));
  pts[0].p = j.pts[0];
  pts[pts.length - 1].p = j.pts[j.pts.length - 1];
  const knob: Knob | null = tab ? { joint: j.id, owner, receiver, params: tab, outline: pts.slice(edge.k0, edge.k1 + 1).map((q) => q.p) } : null;

  // --- validity ---
  const wall = lim.minWall;
  const obs = ctx.obstacles(j.a, j.b, j.id);
  const jointGrid = new SegGrid(2);
  jointGrid.addPolyline(j.pts);
  for (let i = 1; i + 1 < pts.length; i++) {
    const { p, U, inTab } = pts[i];
    // stays inside the two pieces
    if (!pointInShape(p, A) && !pointInShape(p, B) && jointGrid.dist(p, 0.02) >= 0.02) return rej('outside');
    // keeps a wall to every other edge of both pieces; near the joint's ends, no closer than the joint itself was
    const dc = obs.dist(p, wall);
    if (dc >= wall) continue;
    if (inTab) return rej('wall-knob');
    // reference: the original joint at the same fraction of its length (not the smoothed base)
    const db = obs.dist(pointAt(j.pts, (U / L) * j.length).p, wall / 0.75);
    if (dc < Math.min(wall, 0.75 * db) - 1e-6) return rej('wall');
  }
  // self-clearance: parts of the curve far apart along it stay a wall apart (socket lips, neck)
  const curve = pts.map((q) => q.p);
  const arc = [0];
  for (let i = 1; i < curve.length; i++) arc.push(arc[i - 1] + Math.hypot(curve[i].x - curve[i - 1].x, curve[i].y - curve[i - 1].y));
  const self = new SegGrid(2);
  for (let i = 0; i + 1 < curve.length; i++) self.add(curve[i], curve[i + 1]);
  for (let i = 0; i + 1 < curve.length; i++) if (self.crossesOther(i)) return rej('loop');
  const sep = Math.PI * wall;
  for (let i = 0; i < curve.length; i++) {
    const d = self.dist(curve[i], wall * 0.98, (id) => Math.abs(arc[id] - arc[i]) > sep && Math.abs(arc[id + 1] - arc[i]) > sep);
    if (d < wall * 0.98) return rej('self');
  }
  return { joint: j.id, params, curve, knob };
}
