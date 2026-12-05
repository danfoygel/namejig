// Parametric, deliberately asymmetric jigsaw knobs placed on joints.
import type { Pt, Shape } from '../types';
import { pointInShape, segDist2 } from '../clip';
import type { Rng } from '../rng';
import { pointAt, subPolyline, type Joint } from './joints';

export interface KnobParams {
  neck: number; // n
  fillet: number; // f
  stem: number; // neck height before the head undercut
  /** head half-widths left/right of its centre, and heights above/below its centre */
  aL: number;
  aR: number;
  bT: number;
  bB: number;
  lean: number; // head shift along u
  tilt: number; // radians
  /** superellipse exponent of the head: 2 = oval, larger = squarer */
  sq: number;
  /** extra lean of the left/right neck flank at the top (asymmetry) */
  dL: number;
  dR: number;
  pos: number; // offset of base centre from joint centre, fraction of length
  flipSide: boolean; // knob goes from b into a instead of a into b
}

export interface Knob {
  joint: number;
  owner: number;
  receiver: number;
  params: KnobParams;
  /** outline from base-left to base-right (world coords), endpoints on the joint */
  outline: Pt[];
  /** closed knob region: outline + joint path back */
  region: Pt[];
  /** full cut curve between the two pieces (joint with the knob substituted) */
  curve: Pt[];
  /** arc-length window on the joint covered by the knob base */
  s0: number;
  s1: number;
  /** base window is straight, so the region is exactly the library shape */
  exact: boolean;
  /** library index, if drawn from the certified library */
  lib?: number;
}

export interface KnobLimits {
  minNeck: number;
  minWall: number;
  lockMargin: number;
}

const BETA = (35 * Math.PI) / 180;

function chaikin(pts: Pt[], iters: number): Pt[] {
  let cur = pts;
  for (let k = 0; k < iters; k++) {
    const out: Pt[] = [cur[0]];
    for (let i = 0; i + 1 < cur.length; i++) {
      const a = cur[i],
        b = cur[i + 1];
      out.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y }, { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

/** Knob outline in local coords (u along chord, v into the receiver), from (-h,0) to (h,0). */
export function localOutline(k: KnobParams, h: number): Pt[] {
  const n = k.neck;
  const cx = k.lean,
    cy = k.stem + k.bB * Math.sin(BETA);
  const ct = Math.cos(k.tilt),
    st = Math.sin(k.tilt);
  const ell: Pt[] = [];
  const N = 24;
  for (let i = 0; i <= N; i++) {
    const phi = Math.PI + BETA - (i / N) * (Math.PI + 2 * BETA);
    const c0 = Math.cos(phi),
      s0 = Math.sin(phi);
    const e = 2 / (k.sq ?? 2);
    const c = Math.sign(c0) * Math.abs(c0) ** e,
      sn = Math.sign(s0) * Math.abs(s0) ** e;
    const ex = (c >= 0 ? k.aR : k.aL) * c,
      ey = (sn >= 0 ? k.bT : k.bB) * sn;
    ell.push({ x: cx + ct * ex - st * ey, y: cy + st * ex + ct * ey });
  }
  const ctrl: Pt[] = [
    { x: -h, y: 0 },
    { x: -n / 2, y: 0 },
    { x: -n / 2 + k.dL, y: k.stem },
    ...ell,
    { x: n / 2 + k.dR, y: k.stem },
    { x: n / 2, y: 0 },
    { x: h, y: 0 },
  ];
  return chaikin(ctrl, 3);
}

/** Widths of the knob along v: neck (narrowest below the head) and head (widest). */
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

export function drawParams(rng: Rng, lim: KnobLimits, jointLen: number): KnobParams {
  const k = Math.max(0.75, Math.min(1.6, jointLen / 16));
  const neck = Math.max(lim.minNeck, rng.range(lim.minNeck, lim.minNeck + 1.8) * Math.min(1.15, k));
  // Guaranteed handedness: the head is shifted, wider on one side and tilted the same way.
  const hand = rng.sign();
  const aBig = neck / 2 + rng.range(1.6, 3.0) * k;
  const aSmall = Math.max(neck / 2 + 0.8, aBig - rng.range(0.7, 1.5) * k);
  const aL = hand > 0 ? aSmall : aBig;
  const aR = hand > 0 ? aBig : aSmall;
  const bT = rng.range(1.4, 3.8) * k;
  const bB = rng.range(1.0, 2.4) * Math.min(1.2, k);
  const stem = Math.max(lim.minWall + 0.3, rng.range(lim.minWall + 0.3, lim.minWall + 1.8) * Math.min(1.2, k));
  const lean = hand * rng.range(0.6, 1.7) * k;
  return {
    neck,
    fillet: 0.8,
    stem,
    aL,
    aR,
    bT,
    bB,
    lean,
    tilt: -hand * rng.range(0.08, 0.32),
    sq: rng.next() < 0.5 ? 2 : rng.range(2, 4),
    dL: rng.range(-0.5, 0.9) + lean * 0.2,
    dR: rng.range(-0.9, 0.5) + lean * 0.2,
    pos: rng.sign() * rng.range(0.04, 0.22),
    flipSide: rng.next() < 0.5,
  };
}

export function shrinkParams(p: KnobParams, lim: KnobLimits, f: number): KnobParams {
  const neck = Math.max(lim.minNeck, p.neck * f);
  return {
    ...p,
    neck,
    aL: Math.max(neck / 2 + 0.8, p.aL * f),
    aR: Math.max(neck / 2 + 0.8, p.aR * f),
    bT: Math.max(1.2, p.bT * f),
    bB: Math.max(0.9, p.bB * f),
    lean: p.lean * f,
    pos: p.pos * f,
  };
}

export const knobReject: Record<string, number> = {};
const rej = (r: string) => ((knobReject[r] = (knobReject[r] ?? 0) + 1), null);

/** Build a knob on a joint. Returns null if it does not fit the joint geometry. */
export function buildKnob(j: Joint, params0: KnobParams, pieces: Shape[], lim: KnobLimits, fixed = false): Knob | null {
  let params = params0;
  // keep the head (plus wall) within the joint length by limiting the off-centre shift
  const reach = Math.max(params.aL, params.aR) + Math.abs(params.lean) + lim.minWall + 0.3;
  const maxOff = j.length / 2 - reach;
  if (maxOff < 0) {
    if (fixed) return rej('short');
    const f = (j.length / 2 - lim.minWall - 0.3) / (reach - lim.minWall - 0.3);
    if (f < 0.6) return rej('short');
    params = shrinkParams(params, lim, f);
  }
  const off = Math.max(0, Math.min(Math.abs(params.pos) * j.length, Math.max(0, maxOff)));
  params = { ...params, pos: (Math.sign(params.pos) * off) / j.length };
  if (!fixed) {
    let w0 = knobWidths(localOutline(params, params.neck / 2 + 2 * params.fillet));
    for (let it = 0; it < 3 && w0.neck < lim.minNeck; it++) {
      params = { ...params, neck: params.neck + (lim.minNeck - w0.neck) + 0.05 };
      w0 = knobWidths(localOutline(params, params.neck / 2 + 2 * params.fillet));
    }
  }
  const owner = params.flipSide ? j.b : j.a;
  const receiver = params.flipSide ? j.a : j.b;
  const L = j.length;
  const hb = params.neck / 2 + 2 * params.fillet;
  // Choose the base centre: the straight stretch of the joint nearest the requested position.
  const want = L / 2 + params.pos * L;
  const reachW = hb + 0.6;
  let sc = NaN,
    bestD = Infinity;
  if (j.pts.length <= 2) sc = want;
  else
    for (let t = reachW; t <= L - reachW; t += 0.5) {
      if (Math.abs(t - want) >= bestD) continue;
      if (straightness(j.pts, t - reachW, t + reachW) < 0.25) {
        bestD = Math.abs(t - want);
        sc = t;
      }
    }
  if (!isFinite(sc)) return rej('bend');
  const s0 = sc - hb,
    s1 = sc + hb;
  if (s0 < 0.5 || s1 > L - 0.5) return rej('ends');
  const P0 = pointAt(j.pts, s0).p,
    P1 = pointAt(j.pts, s1).p;
  const cx = (P0.x + P1.x) / 2,
    cy = (P0.y + P1.y) / 2;
  const h = Math.hypot(P1.x - P0.x, P1.y - P0.y) / 2;
  if (h < hb * 0.8) return rej('bend'); // joint bends sharply here
  const ux = (P1.x - P0.x) / (2 * h),
    uy = (P1.y - P0.y) / (2 * h);
  let vx = -uy,
    vy = ux;
  const R = pieces[receiver];
  // v must point into the receiver
  const probe = { x: cx + vx * 0.3, y: cy + vy * 0.3 };
  if (!pointInShape(probe, R)) {
    vx = -vx;
    vy = -vy;
    if (!pointInShape({ x: cx + vx * 0.3, y: cy + vy * 0.3 }, R)) return rej('side');
  }
  const local = localOutline(params, h);
  const w = knobWidths(local);
  if (w.neck < lim.minNeck - 0.05) return rej('neck');
  if (w.head - w.neck < lim.lockMargin) return rej('lock');
  const toW = (p: Pt): Pt => ({ x: cx + p.x * ux + p.y * vx, y: cy + p.x * uy + p.y * vy });
  const outline = local.map(toW);
  outline[0] = P0;
  outline[outline.length - 1] = P1;

  // Clearance to the receiver's boundary, excluding the joint window under the knob base.
  const ring = R.outer;
  const obstacles: [Pt, Pt][] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // projection onto the local frame: skip edges lying on the base window
    const mu = (m.x - cx) * ux + (m.y - cy) * uy,
      mv = (m.x - cx) * vx + (m.y - cy) * vy;
    if (Math.abs(mv) < 0.02 && Math.abs(mu) <= h + 0.01) continue;
    obstacles.push([a, b]);
  }
  const wall2 = lim.minWall * lim.minWall;
  for (let i = 1; i < outline.length - 1; i++) {
    const lp = local[i];
    if (lp.y < 0.05) continue;
    const p = outline[i];
    if (!pointInShape(p, R)) return rej('outside');
    // neck flanks near the base are legitimately close to the joint line itself (outside the window)
    const nearBase = lp.y < params.stem && Math.abs(lp.x) <= h + 0.05;
    for (const [a, b] of obstacles) {
      const d2 = segDist2(p, a, b);
      if (d2 < wall2) {
        if (nearBase && segOnLine(a, b, cx, cy, vx, vy)) continue;
        return rej(segOnLine(a, b, cx, cy, vx, vy) ? 'wall-joint' : 'wall');
      }
    }
  }
  // the base window itself
  const back = subPolyline(j.pts, s0, s1).reverse();
  const region = [...outline, ...back.slice(1, -1)];
  const before = subPolyline(j.pts, 0, s0);
  const after = subPolyline(j.pts, s1, L);
  const curve = [...before.slice(0, -1), ...outline, ...after.slice(1)];
  const exact = straightness(j.pts, s0, s1) < 0.005;
  return { joint: j.id, owner, receiver, params, outline, region, curve, s0, s1, exact };
}

/** Max deviation of the joint between arc lengths a..b from the chord joining those two points. */
function straightness(pts: Pt[], a: number, b: number): number {
  const sub = subPolyline(pts, Math.max(0, a), b);
  const p = sub[0],
    q = sub[sub.length - 1];
  const L = Math.hypot(q.x - p.x, q.y - p.y);
  if (L < 1e-9) return Infinity;
  let m = 0;
  for (const r of sub) m = Math.max(m, Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) / L);
  return m;
}

function segOnLine(a: Pt, b: Pt, cx: number, cy: number, vx: number, vy: number): boolean {
  const da = (a.x - cx) * vx + (a.y - cy) * vy;
  const db = (b.x - cx) * vx + (b.y - cy) * vy;
  return Math.abs(da) < 0.02 && Math.abs(db) < 0.02;
}

/** Minimum distance between two knob outlines (sampled). */
export function outlineDistance(a: Pt[], b: Pt[]): number {
  const ba = bbox(a),
    bb = bbox(b);
  const gap = Math.max(ba[0] - bb[2], bb[0] - ba[2], ba[1] - bb[3], bb[1] - ba[3]);
  if (gap > 3) return gap;
  let best = Infinity;
  for (const p of a)
    for (let i = 0; i + 1 < b.length; i++) {
      const d = segDist2(p, b[i], b[i + 1]);
      if (d < best) best = d;
    }
  return Math.sqrt(best);
}

function bbox(a: Pt[]): [number, number, number, number] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of a) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return [x0, y0, x1, y1];
}
