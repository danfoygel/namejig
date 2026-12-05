// Seed strategies. Every algorithm reduces to "seed points -> Voronoi cells clipped to the region".
import { Delaunay } from 'd3-delaunay';
import type { Algorithm } from '../../model';
import type { Pt, Shape } from '../types';
import { centroid, intersect, pointInShape, shapeArea, shapesBBox } from '../clip';
import { Rng } from '../rng';

export function inRegion(p: Pt, region: Shape[]): boolean {
  return region.some((s) => pointInShape(p, s));
}

/** Bridson Poisson-disk sampling inside a region. */
export function poisson(region: Shape[], r: number, rng: Rng, seedPts: Pt[] = []): Pt[] {
  const bb = shapesBBox(region);
  const cell = r / Math.SQRT2;
  const gw = Math.ceil((bb.maxX - bb.minX) / cell) + 1,
    gh = Math.ceil((bb.maxY - bb.minY) / cell) + 1;
  const grid = new Int32Array(gw * gh).fill(-1);
  const pts: Pt[] = [];
  const active: number[] = [];
  const gi = (p: Pt) => Math.floor((p.x - bb.minX) / cell) + Math.floor((p.y - bb.minY) / cell) * gw;
  const ok = (p: Pt) => {
    if (p.x < bb.minX || p.y < bb.minY || p.x > bb.maxX || p.y > bb.maxY) return false;
    const cx = Math.floor((p.x - bb.minX) / cell),
      cy = Math.floor((p.y - bb.minY) / cell);
    for (let y = Math.max(0, cy - 2); y <= Math.min(gh - 1, cy + 2); y++)
      for (let x = Math.max(0, cx - 2); x <= Math.min(gw - 1, cx + 2); x++) {
        const k = grid[x + y * gw];
        if (k >= 0 && Math.hypot(pts[k].x - p.x, pts[k].y - p.y) < r) return false;
      }
    return inRegion(p, region);
  };
  const add = (p: Pt) => {
    pts.push(p);
    grid[gi(p)] = pts.length - 1;
    active.push(pts.length - 1);
  };
  for (const p of seedPts) if (ok(p)) add(p);
  // start points: one per component (so every component gets seeds)
  for (const s of region) {
    for (let k = 0; k < 30; k++) {
      const sb = shapesBBox([s]);
      const p = { x: rng.range(sb.minX, sb.maxX), y: rng.range(sb.minY, sb.maxY) };
      if (pointInShape(p, s) && ok(p)) {
        add(p);
        break;
      }
    }
  }
  while (active.length) {
    const ai = rng.int(active.length);
    const base = pts[active[ai]];
    let found = false;
    for (let k = 0; k < 24; k++) {
      const a = rng.range(0, Math.PI * 2),
        d = rng.range(r, 2 * r);
      const p = { x: base.x + Math.cos(a) * d, y: base.y + Math.sin(a) * d };
      if (ok(p)) {
        add(p);
        found = true;
        break;
      }
    }
    if (!found) active.splice(ai, 1);
  }
  return pts;
}

/** Voronoi cells of points, bounded by a box. */
export function voronoiCells(pts: Pt[], bbox: [number, number, number, number]): (Pt[] | null)[] {
  if (pts.length === 1) {
    const [x0, y0, x1, y1] = bbox;
    return [
      [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
    ];
  }
  const d = Delaunay.from(
    pts,
    (p) => p.x,
    (p) => p.y,
  );
  const v = d.voronoi(bbox);
  return pts.map((_, i) => {
    const poly = v.cellPolygon(i);
    if (!poly) return null;
    const ring = poly.slice(0, -1).map(([x, y]) => ({ x, y }));
    return ring;
  });
}

export function lloyd(region: Shape[], pts: Pt[], iters: number): Pt[] {
  const bb = shapesBBox(region);
  const box: [number, number, number, number] = [bb.minX - 5, bb.minY - 5, bb.maxX + 5, bb.maxY + 5];
  let cur = pts;
  for (let it = 0; it < iters; it++) {
    const cells = voronoiCells(cur, box);
    cur = cur.map((p, i) => {
      const c = cells[i];
      if (!c) return p;
      const parts = intersect([{ outer: c, holes: [] }], region);
      let best: Shape | null = null,
        ba = 0;
      for (const s of parts) {
        const a = shapeArea(s);
        if (a > ba) {
          ba = a;
          best = s;
        }
      }
      if (!best) return p;
      const q = centroid(best.outer);
      return inRegion(q, region) ? q : p;
    });
  }
  return cur;
}

// ---------- skeleton (stroke-following) ----------

/** Rasterise a region; returns a binary mask with origin/resolution. */
export function rasterRegion(region: Shape[], res: number) {
  const bb = shapesBBox(region);
  const ox = bb.minX - 2 * res,
    oy = bb.minY - 2 * res;
  const W = Math.ceil((bb.maxX - ox) / res) + 3,
    H = Math.ceil((bb.maxY - oy) / res) + 3;
  const m = new Uint8Array(W * H);
  const rings = region.flatMap((s) => [s.outer, ...s.holes]);
  for (let r = 0; r < H; r++) {
    const y = oy + (r + 0.5) * res;
    const xs: number[] = [];
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i],
          b = ring[j];
        if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const c0 = Math.max(0, Math.ceil((xs[i] - ox) / res - 0.5));
      const c1 = Math.min(W, Math.floor((xs[i + 1] - ox) / res - 0.5) + 1);
      for (let c = c0; c < c1; c++) m[r * W + c] = 1;
    }
  }
  return { m, W, H, ox, oy, res };
}

/** Zhang-Suen thinning. */
export function thin(m: Uint8Array, W: number, H: number): Uint8Array {
  const a = m.slice();
  let changed = true;
  const del: number[] = [];
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let y = 1; y < H - 1; y++)
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          if (!a[i]) continue;
          const p2 = a[i - W],
            p3 = a[i - W + 1],
            p4 = a[i + 1],
            p5 = a[i + W + 1],
            p6 = a[i + W],
            p7 = a[i + W - 1],
            p8 = a[i - 1],
            p9 = a[i - W - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let A = 0;
          for (let k = 0; k < 8; k++) if (!seq[k] && seq[k + 1]) A++;
          if (A !== 1) continue;
          if (pass === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
          del.push(i);
        }
      for (const i of del) a[i] = 0;
      if (del.length) changed = true;
    }
  }
  return a;
}

/** Chamfer distance transform (distance to background, in cells). */
export function distanceTransform(m: Uint8Array, W: number, H: number): Float32Array {
  const d = new Float32Array(W * H);
  const INF = 1e9;
  for (let i = 0; i < W * H; i++) d[i] = m[i] ? INF : 0;
  const a = 1,
    b = Math.SQRT2;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + a);
      if (y > 0) {
        v = Math.min(v, d[i - W] + a);
        if (x > 0) v = Math.min(v, d[i - W - 1] + b);
        if (x < W - 1) v = Math.min(v, d[i - W + 1] + b);
      }
      d[i] = v;
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x < W - 1) v = Math.min(v, d[i + 1] + a);
      if (y < H - 1) {
        v = Math.min(v, d[i + W] + a);
        if (x < W - 1) v = Math.min(v, d[i + W + 1] + b);
        if (x > 0) v = Math.min(v, d[i + W - 1] + b);
      }
      d[i] = v;
    }
  return d;
}

function strokeSeeds(region: Shape[], size: number, rng: Rng): Pt[] {
  const res = Math.max(0.25, size / 14);
  const { m, W, H, ox, oy } = rasterRegion(region, res);
  const sk = thin(m, W, H);
  const dt = distanceTransform(m, W, H);
  // skeleton pixels, strongest (thickest) first so seeds sit on the main strokes
  const idx: number[] = [];
  for (let i = 0; i < W * H; i++) if (sk[i] && dt[i] * res > 0.8) idx.push(i);
  idx.sort((p, q) => dt[q] - dt[p] || p - q);
  const spacing = size * 0.95;
  const seeds: Pt[] = [];
  const cellSz = spacing;
  const hash = new Map<string, Pt[]>();
  const key = (x: number, y: number) => `${Math.floor(x / cellSz)},${Math.floor(y / cellSz)}`;
  const near = (p: Pt, r: number) => {
    const cx = Math.floor(p.x / cellSz),
      cy = Math.floor(p.y / cellSz);
    for (let y = cy - 1; y <= cy + 1; y++)
      for (let x = cx - 1; x <= cx + 1; x++) for (const q of hash.get(`${x},${y}`) ?? []) if (Math.hypot(q.x - p.x, q.y - p.y) < r) return true;
    return false;
  };
  const add = (p: Pt) => {
    seeds.push(p);
    const k = key(p.x, p.y);
    const l = hash.get(k);
    if (l) l.push(p);
    else hash.set(k, [p]);
  };
  // shuffle lightly within equal-ish thickness to vary by seed
  for (let i = idx.length - 1; i > 0; i--) {
    if (rng.next() < 0.35) {
      const j = Math.max(0, i - 1 - rng.int(8));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
  }
  for (const i of idx) {
    const p = { x: ox + ((i % W) + 0.5) * res, y: oy + (Math.floor(i / W) + 0.5) * res };
    if (!near(p, spacing) && inRegion(p, region)) add(p);
  }
  // Fill wide blobs that the skeleton seeds do not reach.
  const extra = poisson(region, spacing, rng, seeds).filter((p) => !seeds.includes(p));
  for (const p of extra) if (!near(p, spacing * 0.9)) add(p);
  return seeds;
}

function gridSeeds(region: Shape[], size: number, rng: Rng): Pt[] {
  const bb = shapesBBox(region);
  const phx = rng.range(0, size),
    phy = rng.range(0, size);
  const pts: Pt[] = [];
  for (let y = bb.minY - size + phy; y < bb.maxY + size; y += size)
    for (let x = bb.minX - size + phx; x < bb.maxX + size; x += size) pts.push({ x, y });
  return pts;
}

function letterSeeds(region: Shape[], glyphs: Shape[][], size: number, rng: Rng): Pt[] {
  // Sample the region; each sample belongs to the first glyph that contains it; k-means per glyph.
  const step = Math.max(0.6, size / 7);
  const bb = shapesBBox(region);
  const buckets: Pt[][] = glyphs.map(() => []);
  for (let y = bb.minY + step / 2; y < bb.maxY; y += step)
    for (let x = bb.minX + step / 2; x < bb.maxX; x += step) {
      const p = { x, y };
      if (!inRegion(p, region)) continue;
      let gi = glyphs.findIndex((g) => g.some((s) => pointInShape(p, s)));
      if (gi < 0) gi = 0;
      buckets[gi]?.push(p);
    }
  const seeds: Pt[] = [];
  for (const b of buckets) {
    if (!b.length) continue;
    const area = b.length * step * step;
    const k = Math.max(1, Math.round(area / (size * size)));
    let cs = Array.from({ length: k }, () => b[rng.int(b.length)]);
    for (let it = 0; it < 12; it++) {
      const sx = new Float64Array(k),
        sy = new Float64Array(k),
        n = new Float64Array(k);
      for (const p of b) {
        let bi = 0,
          bd = Infinity;
        for (let c = 0; c < k; c++) {
          const d = (cs[c].x - p.x) ** 2 + (cs[c].y - p.y) ** 2;
          if (d < bd) {
            bd = d;
            bi = c;
          }
        }
        sx[bi] += p.x;
        sy[bi] += p.y;
        n[bi]++;
      }
      cs = cs.map((_c, i) => (n[i] ? { x: sx[i] / n[i], y: sy[i] / n[i] } : b[rng.int(b.length)]));
    }
    seeds.push(...cs);
  }
  return seeds;
}

export function makeSeeds(alg: Algorithm, region: Shape[], glyphs: Shape[][], size: number, rng: Rng): Pt[] {
  switch (alg) {
    case 'grid':
      return gridSeeds(region, size, rng);
    case 'letter':
      return letterSeeds(region, glyphs, size, rng);
    case 'voronoi':
      return lloyd(region, poisson(region, size * 0.9, rng), 4);
    case 'stroke':
    default:
      return strokeSeeds(region, size, rng);
  }
}
