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
import { connected } from './connect';

const NOMINAL_EM = 100; // mm em size used before scaling

export interface NamePlacement {
  index: number;
  shapes: Shape[];
  glyphs: GlyphShape[];
}

export interface Silhouette {
  /** union of all names, with counters as holes */
  shapes: Shape[];
  /** per-name exclusive regions (tile `shapes`) */
  regions: { name: number; shapes: Shape[] }[];
  /** glyphs in body coords, tagged with name */
  glyphs: { name: number; char: string; shapes: Shape[] }[];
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
  const mk = (i: number, dy: number): NamePlacement => {
    const dx = xFor(i);
    return {
      index: i,
      shapes: translateShapes(layouts[i].shapes, dx, dy),
      glyphs: layouts[i].glyphs.map((g) => ({ char: g.char, shapes: translateShapes(g.shapes, dx, dy) })),
    };
  };
  placed.push(mk(0, 0));
  let acc = placed[0].shapes;
  for (let i = 1; i < layouts.length; i++) {
    // Binary search the vertical offset: far = not touching; near = heavy overlap.
    const accBB = shapesBBox(acc);
    const bb = shapesBBox(layouts[i].shapes);
    const far = accBB.maxY - bb.minY + 1; // just below
    const near = accBB.maxY - bb.minY - 0.9 * (bb.maxY - bb.minY);
    let lo = near,
      hi = far; // connected at lo, not at hi (assumed)
    if (!connected(acc, mk(i, lo).shapes, neck)) {
      // fall back: overlap more aggressively by centring
      lo = accBB.minY - bb.minY;
    }
    for (let k = 0; k < 22; k++) {
      const mid = (lo + hi) / 2;
      if (connected(acc, mk(i, mid).shapes, neck)) lo = mid;
      else hi = mid;
    }
    // A little extra beyond the minimum connection gives a sturdier seam.
    const p = mk(i, lo - neck * 0.6 - extraOverlap * NOMINAL_EM);
    placed.push(p);
    acc = union(acc, p.shapes);
  }
  return placed;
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
  // Per-name exclusive regions: earlier names own overlaps.
  const regions: Silhouette['regions'] = [];
  let taken: Shape[] = [];
  for (const n of placed) {
    const s = transformShapes(n.shapes, f);
    const own = taken.length ? difference(s, taken) : s;
    regions.push({ name: n.index, shapes: own.filter((x) => shapeArea(x) > 0.05) });
    taken = taken.length ? union(taken, s) : s;
  }
  const glyphs = placed.flatMap((n) => n.glyphs.map((g) => ({ name: n.index, char: g.char, shapes: transformShapes(g.shapes, f) })));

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
