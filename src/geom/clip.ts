// Thin wrapper over clipper-lib (Clipper 1). Integer space: 1 unit = 1 µm.
import ClipperLib from 'clipper-lib';
import type { BBox, Pt, Ring, Shape } from './types';

export const SCALE = 1000;
const ARC_TOL = 0.01 * SCALE; // 10 µm chord error on round joins

type IPath = ClipperLib.IntPoint[];

export function toIPath(r: Ring): IPath {
  return r.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
}
export function fromIPath(p: IPath): Ring {
  return p.map((q) => ({ x: q.X / SCALE, y: q.Y / SCALE }));
}

function shapesToIPaths(shapes: Shape[]): IPath[] {
  const out: IPath[] = [];
  for (const s of shapes) {
    out.push(toIPath(s.outer));
    for (const h of s.holes) out.push(toIPath(h));
  }
  return out;
}

function treeToShapes(tree: ClipperLib.PolyTree): Shape[] {
  const shapes: Shape[] = [];
  const visit = (node: ClipperLib.PolyNode) => {
    for (const child of node.Childs()) {
      // child is an outer
      const shape: Shape = { outer: fromIPath(child.Contour()), holes: [] };
      for (const hole of child.Childs()) {
        shape.holes.push(fromIPath(hole.Contour()));
        visit(hole); // islands inside holes
      }
      shapes.push(shape);
    }
  };
  visit(tree);
  return shapes;
}

function exec(
  ct: ClipperLib.ClipType,
  subj: IPath[],
  clip: IPath[],
  fill: ClipperLib.PolyFillType = ClipperLib.PolyFillType.pftNonZero,
): Shape[] {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subj, ClipperLib.PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(ct, tree, fill, fill);
  return treeToShapes(tree);
}

/** Union of raw rings using the non-zero fill rule (glyph outlines need this). */
export function unionRings(rings: Ring[]): Shape[] {
  return exec(ClipperLib.ClipType.ctUnion, rings.map(toIPath), []);
}

export function union(a: Shape[], b: Shape[] = []): Shape[] {
  return exec(ClipperLib.ClipType.ctUnion, shapesToIPaths(a), shapesToIPaths(b));
}
export function intersect(a: Shape[], b: Shape[]): Shape[] {
  return exec(ClipperLib.ClipType.ctIntersection, shapesToIPaths(a), shapesToIPaths(b));
}
export function difference(a: Shape[], b: Shape[]): Shape[] {
  return exec(ClipperLib.ClipType.ctDifference, shapesToIPaths(a), shapesToIPaths(b));
}

/**
 * The parts of open polylines `lines` that lie inside `region`. Pieces that meet end to end (where a
 * line was split at a point inside `region`) are joined again.
 */
export function clipLines(lines: Pt[][], region: Shape[]): Pt[][] {
  if (!lines.length || !region.length) return [];
  const c = new ClipperLib.Clipper();
  for (const l of lines) if (l.length > 1) c.AddPath(toIPath(l), ClipperLib.PolyType.ptSubject, false);
  c.AddPaths(shapesToIPaths(region), ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(ClipperLib.ClipType.ctIntersection, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return joinLines(ClipperLib.Clipper.OpenPathsFromPolyTree(tree).map(fromIPath));
}

/** Join polylines that share an end point (within `tol`), so each runs as one stroke. */
export function joinLines(lines: Pt[][], tol = 1e-3): Pt[][] {
  const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
  const out = lines.filter((l) => l.length > 1).map((l) => [...l]);
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const a = out[i],
        b = out[j];
      let joined: Pt[] | null = null;
      if (same(a[a.length - 1], b[0])) joined = [...a, ...b.slice(1)];
      else if (same(b[b.length - 1], a[0])) joined = [...b, ...a.slice(1)];
      else if (same(a[a.length - 1], b[b.length - 1])) joined = [...a, ...b.slice(0, -1).reverse()];
      else if (same(a[0], b[0])) joined = [...[...a].reverse(), ...b.slice(1)];
      if (joined) {
        out[i] = joined;
        out.splice(j, 1);
        j = i; // start over against the longer line
      }
    }
  }
  return out;
}

/** Offset (positive grows) with round joins; `arcTol` is the chord error on them, in mm. */
export function offset(shapes: Shape[], delta: number, arcTol = ARC_TOL / SCALE): Shape[] {
  if (Math.abs(delta) < 1e-9) return shapes;
  const co = new ClipperLib.ClipperOffset(2, arcTol * SCALE);
  co.AddPaths(shapesToIPaths(shapes), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, delta * SCALE);
  return treeToShapes(tree);
}

/** Morphological opening: removes features thinner than `width`. */
export function opening(shapes: Shape[], width: number, arcTol?: number): Shape[] {
  return offset(offset(shapes, -width / 2, arcTol), width / 2, arcTol);
}

export function ringArea(r: Ring): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j].x + r[i].x) * (r[j].y - r[i].y);
  return a / 2;
}
export function shapeArea(s: Shape): number {
  return Math.abs(ringArea(s.outer)) - s.holes.reduce((t, h) => t + Math.abs(ringArea(h)), 0);
}
export function shapesArea(ss: Shape[]): number {
  return ss.reduce((t, s) => t + shapeArea(s), 0);
}

export function ringBBox(r: Ring, b: BBox = emptyBBox()): BBox {
  for (const p of r) {
    if (p.x < b.minX) b.minX = p.x;
    if (p.y < b.minY) b.minY = p.y;
    if (p.x > b.maxX) b.maxX = p.x;
    if (p.y > b.maxY) b.maxY = p.y;
  }
  return b;
}
export function emptyBBox(): BBox {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}
export function shapesBBox(ss: Shape[]): BBox {
  const b = emptyBBox();
  for (const s of ss) ringBBox(s.outer, b);
  return b;
}

export function transformRing(r: Ring, f: (p: Pt) => Pt): Ring {
  return r.map(f);
}
export function transformShapes(ss: Shape[], f: (p: Pt) => Pt): Shape[] {
  return ss.map((s) => ({ outer: s.outer.map(f), holes: s.holes.map((h) => h.map(f)) }));
}
export function translateShapes(ss: Shape[], dx: number, dy: number): Shape[] {
  return transformShapes(ss, (p) => ({ x: p.x + dx, y: p.y + dy }));
}

export function rect(x: number, y: number, w: number, h: number): Shape {
  return {
    outer: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
    holes: [],
  };
}

export function circle(cx: number, cy: number, r: number, seg = 64): Ring {
  const out: Ring = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

export function centroid(r: Ring): Pt {
  let a = 0,
    cx = 0,
    cy = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j].x * r[i].y - r[i].x * r[j].y;
    a += f;
    cx += (r[j].x + r[i].x) * f;
    cy += (r[j].y + r[i].y) * f;
  }
  if (Math.abs(a) < 1e-12) return r[0];
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function pointInRing(p: Pt, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i],
      b = r[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function pointInShape(p: Pt, s: Shape): boolean {
  return pointInRing(p, s.outer) && !s.holes.some((h) => pointInRing(p, h));
}

export function segDist2(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = a.x + t * dx - p.x,
    ey = a.y + t * dy - p.y;
  return ex * ex + ey * ey;
}

/** Distance from p to the nearest boundary edge of a shape. */
export function distToShapeBoundary(p: Pt, s: Shape): number {
  let best = Infinity;
  for (const r of [s.outer, ...s.holes]) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const d = segDist2(p, r[j], r[i]);
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

export function ringLength(r: Ring, closed = true): number {
  let L = 0;
  const n = r.length;
  for (let i = 1; i < n; i++) L += Math.hypot(r[i].x - r[i - 1].x, r[i].y - r[i - 1].y);
  if (closed && n > 1) L += Math.hypot(r[0].x - r[n - 1].x, r[0].y - r[n - 1].y);
  return L;
}

/** Ensure orientation: outer CCW-in-math (positive area in y-down = clockwise on screen) is irrelevant for us;
 * we only need consistent orientation for SVG even-odd output, so this is a no-op helper for clarity. */
export function cleanShapes(ss: Shape[], tol = 0.002): Shape[] {
  const out: Shape[] = [];
  for (const s of ss) {
    const o = ClipperLib.Clipper.CleanPolygon(toIPath(s.outer), tol * SCALE);
    if (o.length < 3) continue;
    out.push({
      outer: fromIPath(o),
      holes: s.holes
        .map((h) => ClipperLib.Clipper.CleanPolygon(toIPath(h), tol * SCALE))
        .filter((h) => h.length >= 3)
        .map(fromIPath),
    });
  }
  return out;
}
