// Raster bottom-left-fill nesting. Conservative: masks are rasterised from the part outline grown by
// spacing/2 + one cell, sampled at cell centres, so non-overlapping masks guarantee real clearance >= spacing.
import type { Pt, Shape } from './types';
import { offset, shapesArea, shapesBBox, transformShapes } from './clip';

export interface NestItem {
  id: string;
  /** footprint (cut geometry, kerf already applied) */
  shape: Shape[];
  rotations: number[]; // degrees
}

export interface SheetSpec {
  stockId: string;
  w: number;
  h: number;
  qty: number;
}

export interface Placement {
  id: string;
  sheet: number; // index into result.sheets
  rot: number; // degrees
  /** transform: p' = R(rot)·p + (dx, dy) */
  dx: number;
  dy: number;
}

export interface NestResult {
  sheets: { stockId: string; w: number; h: number }[];
  placements: Placement[];
  unplaced: string[];
  utilisation: number[];
}

interface Mask {
  rot: number;
  w: number;
  h: number;
  /** per row: flattened [x0,x1) span pairs */
  rows: Int32Array[];
  /** world offset: cell (0,0) of the mask corresponds to world (ox, oy) in the rotated frame */
  ox: number;
  oy: number;
}

export function rotatePt(p: Pt, deg: number): Pt {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return { x: c * p.x - s * p.y, y: s * p.x + c * p.y };
}

function rasterise(shapes: Shape[], res: number, grow: number, rot: number): Mask {
  const rotated = transformShapes(shapes, (p) => rotatePt(p, rot));
  const grown = offset(rotated, grow);
  const bb = shapesBBox(grown);
  const ox = bb.minX,
    oy = bb.minY;
  const w = Math.max(1, Math.ceil((bb.maxX - ox) / res)),
    h = Math.max(1, Math.ceil((bb.maxY - oy) / res));
  const rings = grown.flatMap((s) => [s.outer, ...s.holes]);
  const rows: Int32Array[] = [];
  for (let r = 0; r < h; r++) {
    const y = oy + (r + 0.5) * res;
    const xs: number[] = [];
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i],
          b = ring[j];
        if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    xs.sort((p, q) => p - q);
    const spans: number[] = [];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      // cells whose centre lies in [xs[i], xs[i+1]]
      const c0 = Math.max(0, Math.ceil((xs[i] - ox) / res - 0.5));
      const c1 = Math.min(w, Math.floor((xs[i + 1] - ox) / res - 0.5) + 1);
      if (c1 > c0) spans.push(c0, c1);
    }
    rows.push(Int32Array.from(spans));
  }
  return { rot, w, h, rows, ox, oy };
}

class Grid {
  occ: Uint8Array;
  /** lastOcc[row*W + i] = largest occupied index <= i in that row, or -1 */
  last: Int32Array;
  W: number;
  H: number;
  constructor(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.occ = new Uint8Array(W * H);
    this.last = new Int32Array(W * H).fill(-1);
  }
  fits(m: Mask, X: number, Y: number): number {
    // returns -1 if fits, else the next X worth trying
    let next = -1;
    for (let r = 0; r < m.h; r++) {
      const spans = m.rows[r];
      const base = (Y + r) * this.W;
      for (let k = 0; k < spans.length; k += 2) {
        const a = X + spans[k],
          b = X + spans[k + 1] - 1;
        const lo = this.last[base + b];
        if (lo >= a) {
          const cand = lo - spans[k] + 1;
          if (cand > next) next = cand;
        }
      }
    }
    return next;
  }
  place(m: Mask, X: number, Y: number) {
    for (let r = 0; r < m.h; r++) {
      const spans = m.rows[r];
      const row = Y + r;
      for (let k = 0; k < spans.length; k += 2) for (let x = X + spans[k]; x < X + spans[k + 1]; x++) this.occ[row * this.W + x] = 1;
      let l = -1;
      for (let x = 0; x < this.W; x++) {
        if (this.occ[row * this.W + x]) l = x;
        this.last[row * this.W + x] = l;
      }
    }
  }
}

export function nest(items: NestItem[], sheets: SheetSpec[], spacing: number, edge = 2, resHint?: number): NestResult {
  const result: NestResult = { sheets: [], placements: [], unplaced: [], utilisation: [] };
  if (!items.length) return result;
  const maxDim = Math.max(...sheets.map((s) => Math.max(s.w, s.h)), 1);
  const res = resHint ?? Math.max(0.5, maxDim / 900);
  const grow = spacing / 2 + res;
  const order = [...items].sort((a, b) => shapesArea(b.shape) - shapesArea(a.shape));
  const grids: Grid[] = [];
  const used = sheets.map(() => 0);
  const openSheet = (masks: Mask[]): number => {
    for (let si = 0; si < sheets.length; si++) {
      const s = sheets[si];
      if (used[si] >= s.qty) continue;
      const W = Math.floor((s.w - 2 * edge) / res),
        H = Math.floor((s.h - 2 * edge) / res);
      if (!masks.some((m) => m.w <= W && m.h <= H)) continue;
      used[si]++;
      result.sheets.push({ stockId: s.stockId, w: s.w, h: s.h });
      result.utilisation.push(0);
      grids.push(new Grid(W, H));
      return grids.length - 1;
    }
    return -1;
  };
  for (const it of order) {
    const masks = it.rotations.map((r) => rasterise(it.shape, res, grow, r));
    const tryGrid = (gi: number) => {
      const g = grids[gi];
      let best: { m: Mask; X: number; Y: number; score: number } | null = null;
      for (const m of masks) {
        if (m.w > g.W || m.h > g.H) continue;
        outer: for (let Y = 0; Y + m.h <= g.H; Y++) {
          if (best && Y + m.h >= best.score / (g.W + 1)) break;
          let X = 0;
          while (X + m.w <= g.W) {
            const nx = g.fits(m, X, Y);
            if (nx < 0) {
              const score = (Y + m.h) * (g.W + 1) + X + m.w;
              if (!best || score < best.score) best = { m, X, Y, score };
              break outer;
            }
            X = Math.max(X + 1, nx);
          }
        }
      }
      return best;
    };
    let placed = false;
    for (let gi = 0; gi < grids.length && !placed; gi++) {
      const b = tryGrid(gi);
      if (b) {
        commit(gi, b);
        placed = true;
      }
    }
    if (!placed) {
      const gi = openSheet(masks);
      if (gi >= 0) {
        const b = tryGrid(gi);
        if (b) {
          commit(gi, b);
          placed = true;
        }
      }
    }
    if (!placed) result.unplaced.push(it.id);

    function commit(gi: number, b: { m: Mask; X: number; Y: number }) {
      grids[gi].place(b.m, b.X, b.Y);
      // world: mask cell (X,Y) top-left = sheet (edge + X*res, edge + Y*res) ; rotated frame origin offset by (ox, oy)
      result.placements.push({
        id: it.id,
        sheet: gi,
        rot: b.m.rot,
        dx: edge + b.X * res - b.m.ox,
        dy: edge + b.Y * res - b.m.oy,
      });
      const s = result.sheets[gi];
      result.utilisation[gi] += shapesArea(it.shape) / (s.w * s.h);
    }
  }
  return result;
}

export function applyPlacement<T extends Pt>(p: T, pl: { rot: number; dx: number; dy: number }): Pt {
  const r = rotatePt(p, pl.rot);
  return { x: r.x + pl.dx, y: r.y + pl.dy };
}
