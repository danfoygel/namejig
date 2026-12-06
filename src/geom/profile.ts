// Outline profiles: the extreme boundary coordinate in each thin column. Cheap stand-ins for polygon
// clipping when only "how far apart are these two outlines" matters.
import type { Shape } from './types';
import { shapeArea } from './clip';

export const COL = 0.5; // profile column width (nominal units)

/** Ignore detached dots (i, j…) when judging where shapes meet. */
export function bodies(ss: Shape[]): Shape[] {
  const a = ss.map(shapeArea);
  const m = Math.max(0, ...a);
  return ss.filter((_, i) => a[i] >= 0.08 * m);
}

/**
 * Lowest (`bottom`) or highest (`top`) boundary y in each column x ∈ [k·COL, (k+1)·COL), keyed by k.
 * Columns the shapes don't cover are NaN.
 */
export function profile(ss: Shape[], k0: number, n: number, which: 'top' | 'bottom'): Float64Array {
  const out = new Float64Array(n).fill(NaN);
  const put = (k: number, y: number) => {
    const j = k - k0;
    if (j < 0 || j >= n) return;
    const v = out[j];
    if (Number.isNaN(v) || (which === 'top' ? y < v : y > v)) out[j] = y;
  };
  for (const s of ss)
    for (const r of [s.outer, ...s.holes])
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const a = r[j],
          b = r[i];
        const x0 = Math.min(a.x, b.x),
          x1 = Math.max(a.x, b.x);
        // sample at column centres the edge spans, plus its endpoints' columns
        for (let k = Math.floor(x0 / COL); k <= Math.floor(x1 / COL); k++) {
          const xc = Math.min(x1, Math.max(x0, (k + 0.5) * COL));
          const t = x1 > x0 ? (xc - a.x) / (b.x - a.x) : 0;
          put(k, a.y + t * (b.y - a.y));
        }
      }
  return out;
}

const swapXY = (ss: Shape[]): Shape[] =>
  ss.map((s) => ({ outer: s.outer.map((q) => ({ x: q.y, y: q.x })), holes: s.holes.map((h) => h.map((q) => ({ x: q.y, y: q.x }))) }));

/**
 * Approximate gap between `a` and `b`, where `b` lies after `a` along `axis` (right of it for 'x',
 * below it for 'y'): how far `b` must move back along the axis before the two outlines touch along
 * a stretch at least `span` long. Negative when they already overlap that much. NaN when they never
 * face each other over `span`. Dots are ignored.
 */
export function profileGap(a: Shape[], b: Shape[], span: number, axis: 'x' | 'y'): number {
  let A = bodies(a),
    B = bodies(b);
  if (axis === 'x') {
    A = swapXY(A);
    B = swapXY(B);
  }
  let lo = Infinity,
    hi = -Infinity;
  for (const s of [...A, ...B])
    for (const q of s.outer) {
      if (q.x < lo) lo = q.x;
      if (q.x > hi) hi = q.x;
    }
  if (!(hi > lo)) return NaN;
  const k0 = Math.floor(lo / COL) - 1;
  const n = Math.ceil(hi / COL) - k0 + 2;
  const bot = profile(A, k0, n, 'bottom');
  const top = profile(B, k0, n, 'top');
  const gaps: number[] = [];
  for (let j = 0; j < n; j++) {
    const g = top[j] - bot[j];
    if (!Number.isNaN(g)) gaps.push(g);
  }
  const k = Math.max(1, Math.ceil(span / COL));
  if (gaps.length < k) return NaN;
  gaps.sort((x, y) => x - y);
  return gaps[k - 1];
}
