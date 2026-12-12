// Multi-name arrangement, connectivity, sizing. Produces the puzzle silhouette in body coords
// (origin = top-left of L1, y down).
import { NOMINAL_EM, type Arrangement, type Project } from '../model';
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
import { mapOutline, type GlyphShape, type Outline, type TextLayout } from './text';
import { connector } from './connect';
import { bodies, COL, profile, profileGap } from './profile';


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
  /** exclusive regions, one per word of each name (whatever `splitWords` says): step 1 colours them */
  words: { name: number; word: number; shapes: Shape[] }[];
  /**
   * glyphs in body coords, tagged with name (in layout order: blank names are skipped), word and
   * letter index, with their outlines as nodes (for editing them by hand)
   */
  glyphs: { name: number; word: number; char: string; index: number; shapes: Shape[]; outline: Outline }[];
  /** detached small components (dots), indices into shapes */
  dotIdx: number[];
  /** where the L2 frame beside the outer ring is cut away (see buildL2): no wall there */
  voids?: Shape[];
  W: number;
  H: number;
  scale: number;
  capHeight: number;
  warnings: string[];
  /** a quick estimate of the welds and stacking (step 1, while the exact layout is computed) */
  approx?: boolean;
}

export { NOMINAL_EM };

/**
 * Stack names into one connected shape (nominal size). `fast` estimates where each name meets the
 * ones above from outline profiles instead of proving a `neck`-wide connection.
 */
export function arrange(
  layouts: TextLayout[],
  arrangement: Arrangement,
  extraOverlap: number,
  neck: number,
  slide = true,
  fast = false,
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
      glyphs: layouts[i].glyphs.map((g) => ({
        ...g,
        shapes: translateShapes(g.shapes, dx, dy),
        outline: mapOutline(g.outline, (q) => ({ x: q.x + dx, y: q.y + dy })),
      })),
    };
  };
  placed.push(mk(0, 0));
  let acc = placed[0].shapes;
  // How far a name may slide: freely when centred; only a nudge where the offset is the point
  // (stagger, cascade); not at all when flush.
  const reach = !slide ? 0 : arrangement === 'center' ? 0.35 : arrangement === 'stagger' || arrangement === 'cascade' ? 0.08 : 0;
  for (let i = 1; i < layouts.length; i++) {
    if (reach > 0) nudge[i] = bestSlide(acc, mk(i, 0).shapes, reach * maxW, neck * 1.5 + extraOverlap * NOMINAL_EM + 0.03 * NOMINAL_EM);
    const gap = fast ? profileGap(acc, mk(i, 0).shapes, neck, 'y') : NaN;
    if (!Number.isNaN(gap)) {
      placed.push(mk(i, -gap - neck * 0.6 - extraOverlap * NOMINAL_EM));
      acc = union(acc, placed[i].shapes);
      continue;
    }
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

/** Scale + position the arranged names inside the body, per sizing mode. `fast` skips the thin-neck check. */
export function sizeAndPlace(p: Project, placed: NamePlacement[], capHeightNominal: number, fast = false): Silhouette {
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
  // Exclusive regions, per name and per word: earlier ones own overlaps.
  const exclusive = (units: { name: number; word: number; shapes: Shape[] }[]) => {
    const out: Silhouette['regions'] = [];
    let taken: Shape[] = [];
    for (const u of units) {
      const s = transformShapes(u.shapes, f);
      const own = taken.length ? difference(s, taken) : s;
      out.push({ name: u.name, word: u.word, shapes: own.filter((x) => shapeArea(x) > 0.05) });
      taken = taken.length ? union(taken, s) : s;
    }
    return out;
  };
  const multiWord = placed.some((n) => new Set(n.glyphs.map((g) => g.word)).size > 1);
  const wordUnits = placed.flatMap((n) => {
    const ws = [...new Set(n.glyphs.map((g) => g.word))].sort((a, b) => a - b);
    if (ws.length < 2) return [{ name: n.index, word: -1, shapes: n.shapes }];
    return ws.map((w) => ({ name: n.index, word: w, shapes: union(n.glyphs.filter((g) => g.word === w).flatMap((g) => g.shapes)) }));
  });
  const words = exclusive(wordUnits);
  const regions = p.piecing.splitWords || !multiWord ? words : exclusive(placed.map((n) => ({ name: n.index, word: -1, shapes: n.shapes })));
  const glyphs = placed.flatMap((n) =>
    n.glyphs.map((g) => ({ name: n.index, word: g.word, char: g.char, index: g.index, shapes: transformShapes(g.shapes, f), outline: mapOutline(g.outline, f) })),
  );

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
  const opened = fast ? shapes : opening(shapes, p.piecing.minNeck);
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

  return { shapes, regions, words, glyphs, dotIdx, W, H, scale, capHeight: capHeightNominal * scale, warnings };
}

function circleRing(cx: number, cy: number, r: number) {
  const out: Pt[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}
