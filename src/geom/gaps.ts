// Gaps: the holes of the silhouette, both the spaces between letters and the counters inside one
// (O, A, e…). They are cut from L2 stock and glued into the pocket, so they hold the pieces around
// them like the frame does. (A letter's bays cut off at a thin neck stay empty: see buildL2.)
import type { Pt, Shape } from './types';
import { cleanShapes, difference, intersect, offset, opening, pointInShape, shapeArea, shapesBBox } from './clip';
import { interiorPoint } from './connect';

export interface GapInfo {
  /** the island as cut, with the pocket clearance all round */
  shape: Shape;
  w: number;
  h: number;
  /**
   * Width of the narrowest neck: the thinnest material holding two parts of the island together
   * (null when nothing narrower than its thickest part joins two parts).
   */
  neck: number | null;
  /** where that neck is */
  neckAt: Pt | null;
  /** its thickest part: the widest disc that fits */
  thick: number;
  /**
   * A space the letters enclose: cut in place from the scrap that L2's pocket cut leaves (see
   * `scrapCuts`), so it is not nested on its own. (A part of the frame cut off between letters is.)
   */
  inPocket?: boolean;
  /** a counter: a hole inside one letter (else a space between letters) */
  inLetter?: boolean;
}

/** Islands smaller than this (mm²) are too small to cut and glue: they stay empty. */
export const MIN_AREA = 1;

/**
 * The holes of `silhouette` that lie inside no glyph's outline (a counter of one letter lies inside
 * that letter's outer ring).
 */
export function betweenLetterGaps(silhouette: Shape[], glyphs: Shape[][]): Shape[] {
  return splitHoles(silhouette, glyphs).between;
}

/** The holes of `silhouette`, split into the gaps between letters and the counters of one letter. */
export function splitHoles(silhouette: Shape[], glyphs: Shape[][]): { between: Shape[]; counters: Shape[] } {
  const outlines = glyphs.flatMap((g) => g.map((s) => ({ outer: s.outer, holes: [] as Pt[][] })));
  const between: Shape[] = [];
  const counters: Shape[] = [];
  for (const s of silhouette)
    for (const h of s.holes) {
      const hole: Shape = { outer: h, holes: [] };
      const p = interiorPoint(hole);
      (outlines.some((o) => pointInShape(p, o)) ? counters : between).push(hole);
    }
  return { between, counters };
}

/** How many of `glyphs` come within `reach` of `region` (a bay of one letter borders just that one). */
export function glyphsBeside(region: Shape, glyphs: Shape[][], reach: number): number {
  const b = shapesBBox([region]);
  const grown = offset([region], reach);
  return glyphs.filter((g) => {
    const gb = shapesBBox(g);
    if (gb.minX > b.maxX + reach || gb.maxX < b.minX - reach || gb.minY > b.maxY + reach || gb.maxY < b.minY - reach) return false;
    return intersect(grown, g).some((x) => shapeArea(x) > 0.02);
  }).length;
}

/**
 * The gap islands as cut (the gaps less `clearance` all round, outside corners rounded to `radius`),
 * with their size and narrowest neck.
 */
export function gapIslands(gaps: Shape[], clearance: number, radius = 0): GapInfo[] {
  return describeGaps(roundTips(offset(gaps, -clearance), radius));
}

/**
 * Rounds the outside corners of each island to radius `r` (a morphological opening), so a gap part has
 * no sharp tip to snap off. An island too thin for that radius somewhere (the opening would split it
 * or wear it away) takes the largest of r/2, r/4, … that keeps it whole; under 0.05 mm it stays sharp.
 */
export function roundTips(islands: Shape[], r: number): Shape[] {
  if (!(r > 0)) return islands;
  return islands.map((s) => {
    for (let q = r; q >= 0.05; q /= 2) {
      const o = opening([s], 2 * q).filter((c) => shapeArea(c) > 1e-3);
      if (o.length === 1 && o[0].holes.length === s.holes.length) return o[0];
    }
    return s;
  });
}

/** Islands with their size and narrowest neck (those too small to cut are left out). */
export function describeGaps(islands: Shape[]): GapInfo[] {
  return islands.filter((s) => shapeArea(s) >= MIN_AREA).map((shape) => {
    const b = shapesBBox([shape]);
    return { shape, w: b.maxX - b.minX, h: b.maxY - b.minY, ...neckOf(shape) };
  });
}

/**
 * The narrowest neck of a shape (a gap island, or a puzzle piece), by morphological opening: an opening at width w keeps only what a
 * disc of diameter w can reach, so it splits the shape at its first neck narrower than w, while
 * thin tips (which join nothing) just shrink away. The first w at which the opening falls apart is
 * the neck; the w at which it vanishes is the shape's thickness.
 */
export function neckOf(shape: Shape): { neck: number | null; neckAt: Pt | null; thick: number } {
  const tol = 0.02;
  const s = cleanShapes([shape], tol);
  const open = (w: number) => opening(s, w, tol).filter((c) => shapeArea(c) > 1e-4);
  // thickness: the opening is empty past it (and shrinks monotonically, so bisect)
  const b = shapesBBox(s);
  let lo = 0,
    hi = Math.min(b.maxX - b.minX, b.maxY - b.minY) + 0.1;
  for (let i = 0; i < 14 && hi - lo > 0.01; i++) {
    const m = (lo + hi) / 2;
    if (open(m).length) lo = m;
    else hi = m;
  }
  const thick = lo;
  // neck: the first width at which the opening is in two or more parts (scan, then bisect)
  const step = Math.max(0.1, thick / 30);
  let prev = 0;
  for (let w = step; w < thick; w += step) {
    if (open(w).length < 2) {
      prev = w;
      continue;
    }
    let a = prev,
      z = w;
    while (z - a > 0.01) {
      const m = (a + z) / 2;
      if (open(m).length >= 2) z = m;
      else a = m;
    }
    return { neck: z, neckAt: neckPoint(open(a), open(z + 0.01)), thick };
  }
  return { neck: null, neckAt: null, thick };
}

/** Where the opening `before` lost the material that joined the parts of `after`: the neck. */
function neckPoint(before: Shape[], after: Shape[]): Pt | null {
  const lost = difference(before, after).filter((c) => shapeArea(c) > 1e-6);
  if (!lost.length) return null;
  // the lost bit between two parts touches both; tips shaved off the ends touch only one
  const touches = (c: Shape, part: Shape) => intersect(offset([c], 0.05), [part]).some((x) => shapeArea(x) > 1e-6);
  const best = lost.find((c) => after.filter((part) => touches(c, part)).length >= 2) ?? lost.reduce((m, c) => (shapeArea(c) > shapeArea(m) ? c : m));
  return interiorPoint(best);
}
