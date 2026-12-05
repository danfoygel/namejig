// Certified uniqueness: proves Hausdorff(A, M·B) > tau for every rigid motion M (optionally incl. reflections).
//
// Soundness argument (see SPEC §3 "Global uniqueness"):
//  * Invariant bounds: diameter, convex-hull width and convex-hull perimeter are invariant under rotation,
//    translation and reflection, and for compact sets H(A,B) <= d implies
//      |diam A - diam B| <= 2d,  |width A - width B| <= 2d,  |per hull A - per hull B| <= 2*pi*d.
//    Samples always include every polyline vertex, so the hulls (and these invariants) are exact.
//  * Branch-and-bound over (reflection, theta, translation): for a cell with centre motion Mc, every motion
//    in the cell moves each point of A by at most eta = rmax*dTheta/2 + halfDiag(translation box).
//    Hence h(M·A -> B) >= h(Mc·A -> B) - eta, and H >= h. A lower bound on h(Mc·A -> B) comes from a sampled
//    subset of A (max over a subset <= max over A) and a Euclidean distance field of B whose discretisation
//    error is subtracted. If H(M·A,B) <= tau then the bounding boxes of M·A and B agree within tau on every
//    side, which bounds the translations that need searching. A cell is discarded when its bound exceeds tau;
//    if a cell shrinks below etaMin without being discarded the pair is reported as a possible false fit.
import type { Pt } from './types';

export interface Sig {
  /** centred samples (relative to bbox centre) */
  xs: Float64Array;
  ys: Float64Array;
  n: number;
  cx: number;
  cy: number;
  rmax: number;
  diam: number;
  width: number;
  per: number;
  /** absolute bbox */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  df?: DistField;
  closed: boolean;
}

const SIGMA = 0.05; // sample spacing, mm
const CELL = 0.05; // distance field cell, mm

export function makeSig(poly: Pt[], closed: boolean): Sig {
  // resample including all vertices
  const pts: Pt[] = [];
  const m = poly.length;
  const segs = closed ? m : m - 1;
  for (let i = 0; i < segs; i++) {
    const a = poly[i],
      b = poly[(i + 1) % m];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const k = Math.max(1, Math.ceil(L / SIGMA));
    for (let t = 0; t < k; t++) pts.push({ x: a.x + ((b.x - a.x) * t) / k, y: a.y + ((b.y - a.y) * t) / k });
  }
  if (!closed) pts.push(poly[m - 1]);
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2;
  const n = pts.length;
  const xs = new Float64Array(n),
    ys = new Float64Array(n);
  let rmax = 0;
  // stride order so early-exit tests sample the whole outline quickly
  const stride = coprimeStride(n);
  for (let i = 0; i < n; i++) {
    const p = pts[(i * stride) % n];
    xs[i] = p.x - cx;
    ys[i] = p.y - cy;
    rmax = Math.max(rmax, Math.hypot(xs[i], ys[i]));
  }
  const hull = convexHull(pts);
  return { xs, ys, n, cx, cy, rmax, ...hullInvariants(hull), minX, minY, maxX, maxY, closed };
}

function coprimeStride(n: number): number {
  let s = Math.max(1, Math.round(n * 0.381966));
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  while (gcd(s, n) !== 1) s++;
  return s;
}

export function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function hullInvariants(h: Pt[]): { diam: number; width: number; per: number } {
  let diam = 0,
    per = 0,
    width = Infinity;
  for (let i = 0; i < h.length; i++) {
    const a = h[i],
      b = h[(i + 1) % h.length];
    per += Math.hypot(b.x - a.x, b.y - a.y);
    for (let j = i + 1; j < h.length; j++) diam = Math.max(diam, Math.hypot(h[j].x - a.x, h[j].y - a.y));
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 1e-9) continue;
    let far = 0;
    for (const q of h) far = Math.max(far, Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / L);
    width = Math.min(width, far);
  }
  if (!isFinite(width)) width = 0;
  return { diam, width, per };
}

/** Invariant lower bound on min_M H(A, M B). */
export function invariantBound(a: Sig, b: Sig): number {
  return Math.max(Math.abs(a.diam - b.diam) / 2, Math.abs(a.width - b.width) / 2, Math.abs(a.per - b.per) / (2 * Math.PI));
}

// ---------- distance field ----------

export class DistField {
  W: number;
  H: number;
  ox: number;
  oy: number;
  d: Float32Array;
  margin: number;
  err: number;
  constructor(s: Sig, margin: number) {
    this.margin = margin;
    this.ox = s.minX - margin;
    this.oy = s.minY - margin;
    this.W = Math.ceil((s.maxX - s.minX + 2 * margin) / CELL) + 1;
    this.H = Math.ceil((s.maxY - s.minY + 2 * margin) / CELL) + 1;
    const W = this.W,
      H = this.H;
    const INF = 1e20;
    const f = new Float64Array(W * H).fill(INF);
    for (let i = 0; i < s.n; i++) {
      const gx = Math.round((s.xs[i] + s.cx - this.ox) / CELL),
        gy = Math.round((s.ys[i] + s.cy - this.oy) / CELL);
      if (gx >= 0 && gy >= 0 && gx < W && gy < H) f[gy * W + gx] = 0;
    }
    edt2d(f, W, H);
    this.d = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) this.d[i] = Math.sqrt(f[i]) * CELL;
    // d(p, curve) >= DF(node nearest p) - (sigma/2 + node snap of samples + node snap of p)
    this.err = SIGMA / 2 + CELL * Math.SQRT2;
  }
  /** Lower bound on the distance from (x,y) to the curve. */
  lower(x: number, y: number): number {
    const gx = Math.round((x - this.ox) / CELL),
      gy = Math.round((y - this.oy) / CELL);
    if (gx < 0 || gy < 0 || gx >= this.W || gy >= this.H) {
      const dx = Math.max(this.ox - x, 0, x - (this.ox + (this.W - 1) * CELL));
      const dy = Math.max(this.oy - y, 0, y - (this.oy + (this.H - 1) * CELL));
      return this.margin - this.err + Math.hypot(dx, dy);
    }
    return this.d[gy * this.W + gx] - this.err;
  }
}

/** Felzenszwalb-Huttenlocher exact squared EDT (in cell units^2). */
function edt1d(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}
function edt2d(g: Float64Array, W: number, H: number) {
  const N = Math.max(W, H);
  const f = new Float64Array(N),
    out = new Float64Array(N),
    v = new Int32Array(N),
    z = new Float64Array(N + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = g[y * W + x];
    edt1d(f, H, out, v, z);
    for (let y = 0; y < H; y++) g[y * W + x] = out[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    edt1d(f, W, out, v, z);
    for (let x = 0; x < W; x++) g[y * W + x] = out[x];
  }
}

// ---------- branch and bound ----------

export interface Witness {
  reflect: boolean;
  theta: number;
  tx: number;
  ty: number;
  eta: number;
}

export interface BnbStats {
  evals: number;
}

const ETA_MIN = 0.04;
const EVAL_BUDGET = 60000;
const DF_MARGIN = 3;

function df(s: Sig): DistField {
  if (!s.df) s.df = new DistField(s, DF_MARGIN);
  return s.df;
}

/**
 * Prove h(M·A -> B) > tau (hence H(M·A, B) > tau) for every motion M with the given reflection flags.
 * Returns null when proved, or a witness motion where it could not be proved.
 */
export function proveDirected(A: Sig, B: Sig, tau: number, reflections: boolean[], stats: BnbStats): Witness | null {
  const D = df(B);
  const rx = new Float64Array(A.n),
    ry = new Float64Array(A.n);
  interface Cell {
    t0: number;
    t1: number;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    wit: number;
  }
  const budget = stats.evals + EVAL_BUDGET;
  for (const refl of reflections) {
    const sgn = refl ? -1 : 1;
    const stack: Cell[] = [];
    const K = 32;
    for (let k = 0; k < K; k++)
      stack.push({ t0: (k / K) * 2 * Math.PI, t1: ((k + 1) / K) * 2 * Math.PI, x0: -Infinity, x1: Infinity, y0: -Infinity, y1: Infinity, wit: 0 });
    while (stack.length) {
      const c = stack.pop()!;
      const tc = (c.t0 + c.t1) / 2;
      const etaR = (A.rmax * (c.t1 - c.t0)) / 2;
      const co = Math.cos(tc),
        si = Math.sin(tc);
      let mnx = Infinity,
        mxx = -Infinity,
        mny = Infinity,
        mxy = -Infinity;
      for (let i = 0; i < A.n; i++) {
        const x = A.xs[i] * sgn,
          y = A.ys[i];
        const X = co * x - si * y,
          Y = si * x + co * y;
        rx[i] = X;
        ry[i] = Y;
        if (X < mnx) mnx = X;
        if (X > mxx) mxx = X;
        if (Y < mny) mny = Y;
        if (Y > mxy) mxy = Y;
      }
      // translation (of A's centre) allowed by the bbox condition
      const slack = tau + etaR;
      let x0 = Math.max(B.minX - mnx, B.maxX - mxx) - slack,
        x1 = Math.min(B.minX - mnx, B.maxX - mxx) + slack;
      let y0 = Math.max(B.minY - mny, B.maxY - mxy) - slack,
        y1 = Math.min(B.minY - mny, B.maxY - mxy) + slack;
      x0 = Math.max(x0, c.x0);
      x1 = Math.min(x1, c.x1);
      y0 = Math.max(y0, c.y0);
      y1 = Math.min(y1, c.y1);
      if (x0 > x1 || y0 > y1) continue;
      const etaT = Math.hypot(x1 - x0, y1 - y0) / 2;
      const eta = etaR + etaT;
      const txc = (x0 + x1) / 2,
        tyc = (y0 + y1) / 2;
      stats.evals++;
      // Budget exhausted: report "not proved" (conservative, never a false proof).
      if (stats.evals > budget) return { reflect: refl, theta: tc, tx: (x0 + x1) / 2, ty: (y0 + y1) / 2, eta: Infinity };
      const thr = tau + eta;
      let pruned = -1;
      // witness point first, then all
      const w = c.wit;
      if (D.lower(rx[w] + txc, ry[w] + tyc) > thr) pruned = w;
      else
        for (let i = 0; i < A.n; i++) {
          if (D.lower(rx[i] + txc, ry[i] + tyc) > thr) {
            pruned = i;
            break;
          }
        }
      if (pruned >= 0) continue;
      if (eta < ETA_MIN) return { reflect: refl, theta: tc, tx: txc, ty: tyc, eta };
      if (etaR >= etaT) {
        const tm = (c.t0 + c.t1) / 2;
        stack.push({ t0: c.t0, t1: tm, x0, x1, y0, y1, wit: 0 }, { t0: tm, t1: c.t1, x0, x1, y0, y1, wit: 0 });
      } else if (x1 - x0 >= y1 - y0) {
        const xm = (x0 + x1) / 2;
        stack.push({ ...c, x0, x1: xm, y0, y1 }, { ...c, x0: xm, x1, y0, y1 });
      } else {
        const ym = (y0 + y1) / 2;
        stack.push({ ...c, x0, x1, y0, y1: ym }, { ...c, x0, x1, y0: ym, y1 });
      }
    }
  }
  return null;
}

export type ProofMethod = 'invariant' | 'bnb';

export interface PairResult {
  ok: boolean;
  method: ProofMethod;
  bound?: number;
  witness?: Witness;
}

/** Prove min over motions of H(A, M B) > tau. */
export function provePair(A: Sig, B: Sig, tau: number, withReflection: boolean, stats: BnbStats): PairResult {
  const ib = invariantBound(A, B);
  if (ib > tau) return { ok: true, method: 'invariant', bound: ib };
  const refl = withReflection ? [false, true] : [false];
  const w1 = proveDirected(A, B, tau, refl, stats);
  if (!w1) return { ok: true, method: 'bnb' };
  const w2 = proveDirected(B, A, tau, refl, stats);
  if (!w2) return { ok: true, method: 'bnb' };
  return { ok: false, method: 'bnb', witness: w1 };
}

/** Prove a shape is not within tau of any mirror image of itself. */
export function proveChiral(A: Sig, tau: number, stats: BnbStats): PairResult {
  const w = proveDirected(A, A, tau, [true], stats);
  return w ? { ok: false, method: 'bnb', witness: w } : { ok: true, method: 'bnb' };
}
