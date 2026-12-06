// Multi-name arrangement, connectivity, sizing. Produces the puzzle silhouette in body coords
// (origin = top-left of L1, y down).
import type { Arrangement, Project } from '../model';
import type { Pt, Shape } from './types';
import {
  difference,
  intersect,
  offset,
  opening,
  shapeArea,
  shapesArea,
  shapesBBox,
  transformShapes,
  translateShapes,
  union,
} from './clip';
import type { GlyphShape, TextLayout } from './text';
import { connector } from './connect';

const NOMINAL_EM = 100; // mm em size used before scaling

export interface NamePlacement {
  index: number;
  shapes: Shape[];
  glyphs: GlyphShape[];
}

export interface Silhouette {
  /** union of all names, with counters as holes */
  shapes: Shape[];
  /**
   * Exclusive regions that tile `shapes`, pieced independently: one per name, or one per word of
   * each name when `piecing.splitWords` is on (`word` is the word's index within its name, or -1
   * for a whole name).
   */
  regions: { name: number; word: number; shapes: Shape[] }[];
  /** glyphs in body coords, tagged with name and word */
  glyphs: { name: number; word: number; char: string; shapes: Shape[] }[];
  /** detached small components (dots), indices into shapes */
  dotIdx: number[];
  W: number;
  H: number;
  scale: number;
  capHeight: number;
  warnings: string[];
}

export { NOMINAL_EM };

/** Stack names into one connected shape (nominal size). */
export function arrange(
  layouts: TextLayout[],
  arrangement: Arrangement,
  extraOverlap: number,
  neck: number,
  slide = true,
): NamePlacement[] {
  const placed: NamePlacement[] = [];
  if (!layouts.length) return placed;
  const widths = layouts.map((l) => {
    const b = shapesBBox(l.shapes);
    return { w: b.maxX - b.minX, minX: b.minX };
  });
  const maxW = Math.max(...widths.map((w) => w.w));
  const xFor = (i: number): number => {
    const { w, minX } = widths[i];
    let left: number;
    switch (arrangement) {
      case 'left':
        left = 0;
        break;
      case 'right':
        left = maxW - w;
        break;
      case 'stagger':
        left = (maxW - w) / 2 + (i % 2 === 0 ? -1 : 1) * Math.min(0.12 * maxW, (maxW - w) / 2 + 0.1 * w);
        break;
      case 'cascade':
        left = i * 0.18 * w;
        break;
      default:
        left = (maxW - w) / 2;
    }
    return left - minX;
  };
  // Per-name horizontal nudge chosen to maximise contact with the names above.
  const nudge = layouts.map(() => 0);
  const mk = (i: number, dy: number): NamePlacement => {
    const dx = xFor(i) + nudge[i];
    return {
      index: i,
      shapes: translateShapes(layouts[i].shapes, dx, dy),
      glyphs: layouts[i].glyphs.map((g) => ({ char: g.char, word: g.word, shapes: translateShapes(g.shapes, dx, dy) })),
    };
  };
  placed.push(mk(0, 0));
  let acc = placed[0].shapes;
  // How far a name may slide: freely when centred; only a nudge where the offset is the point
  // (stagger, cascade); not at all when flush.
  const reach = !slide ? 0 : arrangement === 'center' ? 0.35 : arrangement === 'stagger' || arrangement === 'cascade' ? 0.08 : 0;
  for (let i = 1; i < layouts.length; i++) {
    if (reach > 0) nudge[i] = bestSlide(acc, mk(i, 0).shapes, reach * maxW, neck * 1.5 + extraOverlap * NOMINAL_EM + 0.03 * NOMINAL_EM);
    // Binary search the vertical offset: far = not touching; near = heavy overlap.
    const accBB = shapesBBox(acc);
    const bb = shapesBBox(layouts[i].shapes);
    const far = accBB.maxY - bb.minY + 1; // just below
    const near = accBB.maxY - bb.minY - 0.9 * (bb.maxY - bb.minY);
    let lo = near,
      hi = far; // connected at lo, not at hi (assumed)
    const joins = connector(acc, mk(i, 0).shapes, neck);
    if (!joins(0, lo)) {
      // fall back: overlap more aggressively by centring
      lo = accBB.minY - bb.minY;
    }
    for (let k = 0; k < 22; k++) {
      const mid = (lo + hi) / 2;
      if (joins(0, mid)) lo = mid;
      else hi = mid;
    }
    // A little extra beyond the minimum connection gives a sturdier seam.
    const p = mk(i, lo - neck * 0.6 - extraOverlap * NOMINAL_EM);
    placed.push(p);
    acc = union(acc, p.shapes);
  }
  return placed;
}

const COL = 0.5; // profile column width (nominal units)

/** Ignore detached dots (i, j…) when judging where names meet. */
function bodies(ss: Shape[]): Shape[] {
  const a = ss.map(shapeArea);
  const m = Math.max(0, ...a);
  return ss.filter((_, i) => a[i] >= 0.08 * m);
}

/**
 * Lowest (`bottom`) or highest (`top`) boundary y in each column x ∈ [k·COL, (k+1)·COL), keyed by k.
 * Columns the shapes don't cover are NaN.
 */
function profile(ss: Shape[], k0: number, n: number, which: 'top' | 'bottom'): Float64Array {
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

/**
 * Horizontal offset for `next` (placed below `above`) that maximises how much of its top edge
 * meets the bottom edge of `above`. Raw contact at a shift = area between the two outlines within
 * `depth` of their first touching point (≈ depth × contact width), so a name that can drop past a
 * tall letter and rest on a run of lower ones scores well. It is divided by the stack's resulting
 * width, since a wider stack is scaled down to fit. Near-ties go to the smallest move.
 */
function bestSlide(above: Shape[], next: Shape[], reach: number, depth: number): number {
  const A = bodies(above),
    N = bodies(next);
  const ab = shapesBBox(above),
    nb = shapesBBox(next);
  const k0 = Math.floor((Math.min(ab.minX, nb.minX) - reach) / COL) - 1;
  const n = Math.ceil((Math.max(ab.maxX, nb.maxX) + reach) / COL) - k0 + 2;
  const B = profile(A, k0, n, 'bottom');
  const T = profile(N, k0, n, 'top');
  const sReach = Math.floor(reach / COL);
  const scores: number[] = [];
  let best = 0;
  for (let s = -sReach; s <= sReach; s++) {
    // gap(j) = how far `next` would have to rise for column j to touch `above`
    let gmin = Infinity;
    for (let j = Math.max(0, s); j < Math.min(n, n + s); j++) {
      const g = T[j - s] - B[j];
      if (g < gmin) gmin = g; // NaN compares false: uncovered columns drop out
    }
    let score = 0;
    if (gmin < Infinity)
      for (let j = Math.max(0, s); j < Math.min(n, n + s); j++) {
        const pen = depth - (T[j - s] - B[j] - gmin);
        if (pen > 0) score += pen * COL;
      }
    const width = Math.max(ab.maxX, nb.maxX + s * COL) - Math.min(ab.minX, nb.minX + s * COL);
    score /= width;
    scores.push(score);
    best = Math.max(best, score);
  }
  if (best <= 0) return 0;
  let pick = 0,
    pickD = Infinity;
  scores.forEach((sc, i) => {
    const s = i - sReach;
    if (sc >= 0.95 * best && Math.abs(s) < pickD) {
      pickD = Math.abs(s);
      pick = s;
    }
  });
  return pick * COL;
}

export interface SizedLayout {
  sil: Silhouette;
}

/** Scale + position the arranged names inside the body, per sizing mode. */
export function sizeAndPlace(p: Project, placed: NamePlacement[], capHeightNominal: number): Silhouette {
  const warnings: string[] = [];
  const all = union(placed.flatMap((n) => n.shapes));
  const bb = shapesBBox(all);
  const w0 = bb.maxX - bb.minX,
    h0 = bb.maxY - bb.minY;
  const { side, top, bottom } = p.margins;
  let scale: number, W: number, H: number;
  switch (p.sizing.mode) {
    case 'capHeight':
      scale = p.sizing.capHeight / capHeightNominal;
      W = w0 * scale + 2 * side;
      H = h0 * scale + top + bottom;
      break;
    case 'panel': {
      W = p.sizing.width;
      H = p.sizing.height;
      scale = Math.min((W - 2 * side) / w0, (H - top - bottom) / h0);
      break;
    }
    default:
      W = p.sizing.width;
      scale = (W - 2 * side) / w0;
      H = h0 * scale + top + bottom;
  }
  if (!(scale > 0) || !isFinite(scale)) scale = 1;
  const ox = (W - w0 * scale) / 2 - bb.minX * scale;
  const oy = top + (H - top - bottom - h0 * scale) / 2 - bb.minY * scale;
  const f = (q: Pt): Pt => ({ x: q.x * scale + ox, y: q.y * scale + oy });

  const shapes = transformShapes(all, f);
  // Exclusive regions, per name or per word: earlier ones own overlaps.
  const units: { name: number; word: number; shapes: Shape[] }[] = [];
  for (const n of placed) {
    const words = [...new Set(n.glyphs.map((g) => g.word))].sort((a, b) => a - b);
    if (!p.piecing.splitWords || words.length < 2) units.push({ name: n.index, word: -1, shapes: n.shapes });
    else for (const w of words) units.push({ name: n.index, word: w, shapes: union(n.glyphs.filter((g) => g.word === w).flatMap((g) => g.shapes)) });
  }
  const regions: Silhouette['regions'] = [];
  let taken: Shape[] = [];
  for (const u of units) {
    const s = transformShapes(u.shapes, f);
    const own = taken.length ? difference(s, taken) : s;
    regions.push({ name: u.name, word: u.word, shapes: own.filter((x) => shapeArea(x) > 0.05) });
    taken = taken.length ? union(taken, s) : s;
  }
  const glyphs = placed.flatMap((n) => n.glyphs.map((g) => ({ name: n.index, word: g.word, char: g.char, shapes: transformShapes(g.shapes, f) })));

  // Components: largest is the body; small ones are dots. Big extra components = not welded.
  const areas = shapes.map(shapeArea);
  const maxA = Math.max(...areas);
  const dotIdx: number[] = [];
  areas.forEach((a, i) => {
    if (a === maxA) return;
    if (a < 0.08 * maxA) dotIdx.push(i);
    else warnings.push('The name is not one connected shape: tighten the letter spacing (more negative tracking).');
  });

  // Thin necks: compare against an opening at the minimum neck width.
  const opened = opening(shapes, p.piecing.minNeck);
  const lost = shapesArea(shapes) - shapesArea(opened);
  if (opened.length > shapes.length || lost > 0.03 * shapesArea(shapes))
    warnings.push(
      `Some strokes or joints are thinner than the minimum neck (${p.piecing.minNeck} mm). Tighten tracking, use a heavier font, or enlarge.`,
    );

  // Hanging holes vs name.
  const { dia, insetX, insetY } = p.frame.holes;
  const holeClear = offset(
    [
      { outer: circleRing(insetX, insetY, dia / 2 + 2), holes: [] },
      { outer: circleRing(W - insetX, insetY, dia / 2 + 2), holes: [] },
    ],
    0,
  );
  if (intersect(holeClear, shapes).length) warnings.push('A hanging hole is too close to the name: increase the top/side margin.');

  return { shapes, regions, glyphs, dotIdx, W, H, scale, capHeight: capHeightNominal * scale, warnings };
}

function circleRing(cx: number, cy: number, r: number) {
  const out: Pt[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}
