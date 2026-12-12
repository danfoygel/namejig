// Piece colouring: DSatur with balanced usage + seeded tie-breaks, then user overrides.
import { Rng } from './rng';

export interface ColorResult {
  colors: string[]; // stock id per piece
  conflicts: [number, number][];
}

export function colorPieces(
  n: number,
  edges: [number, number][],
  palette: string[],
  seed: number,
  overrides: Record<string, string>,
  /** the colours each piece may take (default: all of `palette`) */
  allowed?: string[][],
): ColorResult {
  const nb: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (const [a, b] of edges) {
    if (a === b) continue;
    nb[a].add(b);
    nb[b].add(a);
  }
  const rng = new Rng(seed * 2654435761);
  const colors: string[] = new Array(n).fill('');
  if (!palette.length) return { colors, conflicts: [] };
  const usage = new Map<string, number>(palette.map((c) => [c, 0]));
  const jitter = Array.from({ length: n }, () => rng.next());
  const offer = (i: number) => allowed?.[i] ?? palette;
  // pre-assign overrides
  for (const [k, v] of Object.entries(overrides)) {
    const i = Number(k);
    if (i >= 0 && i < n && offer(i).includes(v)) {
      colors[i] = v;
      usage.set(v, (usage.get(v) ?? 0) + 1);
    }
  }
  for (let step = 0; step < n; step++) {
    // pick uncoloured vertex with max saturation, then degree, then jitter
    let best = -1,
      bs = -1,
      bd = -1,
      bj = -1;
    for (let i = 0; i < n; i++) {
      if (colors[i] || !offer(i).length) continue;
      const sat = new Set([...nb[i]].map((j) => colors[j]).filter(Boolean)).size;
      const deg = nb[i].size;
      if (sat > bs || (sat === bs && (deg > bd || (deg === bd && jitter[i] > bj)))) {
        best = i;
        bs = sat;
        bd = deg;
        bj = jitter[i];
      }
    }
    if (best < 0) break;
    const used = new Set([...nb[best]].map((j) => colors[j]).filter(Boolean));
    const mine = offer(best);
    const free = mine.filter((c) => !used.has(c));
    const pool = free.length ? free : mine;
    // least used first; random tie-break
    const minUse = Math.min(...pool.map((c) => usage.get(c) ?? 0));
    const cands = pool.filter((c) => (usage.get(c) ?? 0) === minUse);
    const c = cands[rng.int(cands.length)];
    colors[best] = c;
    usage.set(c, (usage.get(c) ?? 0) + 1);
  }
  const conflicts: [number, number][] = [];
  for (const [a, b] of edges) if (a !== b && colors[a] && colors[a] === colors[b]) conflicts.push([a, b]);
  return { colors, conflicts };
}

export interface MinColors {
  /** fewest colours that keep every pair of touching pieces different (0 when there are no pieces) */
  k: number;
  /** false if the search ran out of budget: k colours are enough, but fewer was not ruled out */
  exact: boolean;
}

/**
 * The chromatic number of the touching graph: the fewest colours with no two touching pieces alike.
 * Each connected group of pieces is solved on its own by an exact DSatur backtracking search, trying
 * k = lower bound, lower bound + 1, ... Pieces in the plane need at most 4 (four colour theorem).
 */
export function minColors(n: number, edges: [number, number][], budget = 300_000): MinColors {
  const nb: number[][] = Array.from({ length: n }, () => []);
  const seen = new Set<string>();
  for (const [a, b] of edges) {
    if (a === b || a < 0 || b < 0 || a >= n || b >= n) continue;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    nb[a].push(b);
    nb[b].push(a);
  }
  // connected components
  const comp = new Array<number>(n).fill(-1);
  const comps: number[][] = [];
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0) continue;
    const c: number[] = [s];
    comp[s] = comps.length;
    for (let i = 0; i < c.length; i++) for (const j of nb[c[i]]) if (comp[j] < 0) ((comp[j] = comps.length), c.push(j));
    comps.push(c);
  }
  let k = n ? 1 : 0;
  let exact = true;
  for (const c of comps) {
    if (c.length === 1) continue;
    // a component's answer only matters if it can beat the best so far
    let lo = Math.max(2, k);
    while (true) {
      const r = colorable(c, nb, lo, budget);
      if (r === true) break;
      if (r === null) exact = false; // out of budget: lo not ruled out, but go on to one that surely works
      lo++;
    }
    k = Math.max(k, lo);
  }
  return { k, exact };
}

/** Can the vertices in `vs` be coloured with k colours? null = ran out of budget. */
function colorable(vs: number[], nb: number[][], k: number, budget: number): boolean | null {
  const local = new Map(vs.map((v, i) => [v, i]));
  const adj = vs.map((v) => nb[v].map((j) => local.get(j)!));
  const m = vs.length;
  if (k === 2) {
    // bipartite check
    const side = new Array<number>(m).fill(-1);
    side[0] = 0;
    const q = [0];
    for (let i = 0; i < q.length; i++)
      for (const j of adj[q[i]]) {
        if (side[j] < 0) ((side[j] = 1 - side[q[i]]), q.push(j));
        else if (side[j] === side[q[i]]) return false;
      }
    return true;
  }
  const col = new Array<number>(m).fill(-1);
  // forbid[v][c] = how many neighbours of v have colour c
  const forbid = Array.from({ length: m }, () => new Array<number>(k).fill(0));
  const sat = new Array<number>(m).fill(0);
  let steps = 0;
  const pick = (): number => {
    let best = -1;
    for (let i = 0; i < m; i++)
      if (col[i] < 0 && (best < 0 || sat[i] > sat[best] || (sat[i] === sat[best] && adj[i].length > adj[best].length))) best = i;
    return best;
  };
  const set = (v: number, c: number, d: 1 | -1) => {
    for (const j of adj[v]) {
      if (d > 0 && forbid[j][c]++ === 0) sat[j]++;
      if (d < 0 && --forbid[j][c] === 0) sat[j]--;
    }
  };
  const go = (left: number, used: number): boolean | null => {
    if (!left) return true;
    if (++steps > budget) return null;
    const v = pick();
    if (sat[v] >= k) return false;
    // symmetry: a colour not used yet is as good as any other unused one, so try only the first
    for (let c = 0; c < Math.min(k, used + 1); c++) {
      if (forbid[v][c]) continue;
      col[v] = c;
      set(v, c, 1);
      const r = go(left - 1, Math.max(used, c + 1));
      set(v, c, -1);
      col[v] = -1;
      if (r !== false) return r;
    }
    return false;
  };
  return go(m, 0);
}
