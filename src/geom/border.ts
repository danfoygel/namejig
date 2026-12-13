// L4 border: a band of jigsaw pieces glued round the front of the cover, flush with its outer edge.
import type { Project } from '../model';
import type { Pt, Shape } from './types';
import type { Silhouette } from './layout';
import { difference, intersect, rect, shapesArea, union } from './clip';
import { Rng } from './rng';
import { extractJoints } from './piecing/joints';
import type { Segmentation } from './piecing';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BorderGeom {
  /** the band: the cover's outline less the window inside it */
  ring: Shape;
  /** the window inside the band, in body coords */
  inner: Box;
  /** the hanging holes (they go through every layer, the border included) */
  holes: Shape[];
  /** the hole centres (with `holes`) */
  pins: Pt[];
  /** the band's cover rectangle and width */
  cover: Box;
  width: number;
  /** the band as a silhouette of its own, for the piecing engine (`name` is its index among the pieces' names) */
  sil: Silhouette;
}

/**
 * The border band for a cover `cover` (body coords), or a reason it can't be built. Both edges of the
 * band are walls for the lock rule: the border is glued to the cover, so no piece can move.
 */
export function borderGeom(p: Project, cover: Box, holes: Shape[], holeCentres: Pt[], name: number): BorderGeom | string {
  const b = p.border.width;
  if (!(b > 0)) return 'The border width must be more than 0.';
  const inner: Box = { x: cover.x + b, y: cover.y + b, w: cover.w - 2 * b, h: cover.h - 2 * b };
  if (inner.w < b || inner.h < b) return `The border (${b.toFixed(1)} mm) is too wide for the ${cover.w.toFixed(0)} × ${cover.h.toFixed(0)} mm cover.`;
  const outer = rect(cover.x, cover.y, cover.w, cover.h);
  const win = rect(inner.x, inner.y, inner.w, inner.h);
  const ring: Shape = { outer: outer.outer, holes: [[...win.outer].reverse()] };
  // the window's edge is glued down like the outer edge, so treat it as a wall (not a counter)
  const e = 0.5;
  const walls = difference([rect(inner.x - e, inner.y - e, inner.w + 2 * e, inner.h + 2 * e)], [rect(inner.x + e, inner.y + e, inner.w - 2 * e, inner.h - 2 * e)]);
  const on = holes.map((h, i) => ({ h, c: holeCentres[i] })).filter(({ h }) => shapesArea(intersect([h], [ring])) > 1e-6);
  const sil: Silhouette = {
    shapes: [ring],
    regions: [{ name, word: -1, shapes: [ring] }],
    words: [{ name, word: -1, shapes: [ring] }],
    glyphs: [],
    dotIdx: [],
    walls,
    keepOut: on.map((x) => x.h),
    W: cover.w,
    H: cover.h,
    scale: 1,
    capHeight: 0,
    warnings: [],
  };
  return { ring, inner, holes: on.map((x) => x.h), pins: on.map((x) => x.c), cover, width: b, sil };
}

/**
 * Step 2 for the border: a corner piece at each corner and the sides cut straight across, like the
 * frame of a real jigsaw. A side piece's depth is the border width; its length along the side is
 * about the names' piece size `size`, the cuts jittered by `seed`. No cut comes within `clear` of a hanging hole (`r` its radius): a corner
 * piece grows along its side to take a hole, and a cut along a side steps round one.
 */
export function segmentBorder(g: BorderGeom, size: number, seed: number, minWall: number, holeR: number): Segmentation {
  const { cover: c, width: b } = g;
  const rng = new Rng(seed * 6007 + 11);
  // a cut may not pass within this of a hole's centre (room for the bow and the knob to clear it)
  const clear = holeR + minWall + 2.5;
  const x0 = c.x,
    x1 = c.x + c.w,
    y0 = c.y,
    y1 = c.y + c.h;
  // each side's band: `hit(t)` if a cut across it at t (x on top and bottom, y on the sides) meets a hole
  type Side = { hit: (t: number) => boolean };
  const across = (axis: 'x' | 'y', from: number, to: number) => (t: number) =>
    g.pins.some((q) => {
      const along = axis === 'x' ? q.x : q.y,
        off = axis === 'x' ? q.y : q.x;
      return Math.abs(along - t) < clear && off > from - clear && off < to + clear;
    });
  const top: Side = { hit: across('x', y0, y0 + b) };
  const bottom: Side = { hit: across('x', y1 - b, y1) };
  const left: Side = { hit: across('y', x0, x0 + b) };
  const right: Side = { hit: across('y', x1 - b, x1) };
  // corner pieces: b square, grown along a side until their edge clears every hole
  const grow = (s: Side, from: number, dir: 1 | -1) => {
    let t = from + dir * b;
    for (let k = 0; k < 200 && s.hit(t); k++) t += dir * 0.5;
    return t;
  };
  const tl = { x: grow(top, x0, 1), y: grow(left, y0, 1) };
  const tr = { x: grow(top, x1, -1), y: grow(right, y0, 1) };
  const bl = { x: grow(bottom, x0, 1), y: grow(left, y1, -1) };
  const br = { x: grow(bottom, x1, -1), y: grow(right, y1, -1) };
  // cut positions along a side from a to z: about `size` apart, jittered, stepped clear of holes
  const cuts = (s: Side, a: number, z: number): number[] => {
    const L = z - a;
    if (L <= 0) return [];
    const n = Math.max(1, Math.round(L / size));
    const step = L / n;
    const out: number[] = [];
    for (let k = 1; k < n; k++) {
      let t = a + step * k + rng.range(-0.15, 0.15) * step;
      for (let d = 0; d < step / 2 && s.hit(t); d += 0.5) t = !s.hit(t + d) ? t + d : !s.hit(t - d) ? t - d : t;
      if (!s.hit(t)) out.push(t);
    }
    return [a, ...out, z];
  };
  const pieces: Shape[] = [];
  const bar = (xa: number, ya: number, xb: number, yb: number) => pieces.push(rect(xa, ya, xb - xa, yb - ya));
  const corner = (cx: number, cy: number, ex: number, ey: number) => {
    // the b square, plus its arms along the two sides (an L when a hole made it grow)
    const sx = Math.sign(ex - cx),
      sy = Math.sign(ey - cy);
    const box = (xa: number, ya: number, xb: number, yb: number) => rect(Math.min(xa, xb), Math.min(ya, yb), Math.abs(xb - xa), Math.abs(yb - ya));
    pieces.push(union([box(cx, cy, ex, cy + sy * b), box(cx, cy, cx + sx * b, ey)])[0]);
  };
  corner(x0, y0, tl.x, tl.y);
  corner(x1, y0, tr.x, tr.y);
  corner(x0, y1, bl.x, bl.y);
  corner(x1, y1, br.x, br.y);
  const tc = cuts(top, tl.x, tr.x);
  for (let k = 0; k + 1 < tc.length; k++) bar(tc[k], y0, tc[k + 1], y0 + b);
  const bc = cuts(bottom, bl.x, br.x);
  for (let k = 0; k + 1 < bc.length; k++) bar(bc[k], y1 - b, bc[k + 1], y1);
  const lc = cuts(left, tl.y, bl.y);
  for (let k = 0; k + 1 < lc.length; k++) bar(x0, lc[k], x0 + b, lc[k + 1]);
  const rc = cuts(right, tr.y, br.y);
  for (let k = 0; k + 1 < rc.length; k++) bar(x1 - b, rc[k], x1, rc[k + 1]);
  const name = g.sil.regions[0].name;
  return { raw: pieces, name: pieces.map(() => name), unit: pieces.map(() => 0), adj: extractJoints(pieces, g.sil.shapes, [], g.sil.walls) };
}

/** Is the bounding box `bb` inside the box `b` (shrunk by `m`)? */
export function insideBox(bb: { minX: number; minY: number; maxX: number; maxY: number }, b: Box, m = 0): boolean {
  return bb.minX >= b.x + m && bb.minY >= b.y + m && bb.maxX <= b.x + b.w - m && bb.maxY <= b.y + b.h - m;
}
