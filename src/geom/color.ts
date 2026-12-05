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
  // pre-assign overrides
  for (const [k, v] of Object.entries(overrides)) {
    const i = Number(k);
    if (i >= 0 && i < n && palette.includes(v)) {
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
      if (colors[i]) continue;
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
    const free = palette.filter((c) => !used.has(c));
    const pool = free.length ? free : palette;
    // least used first; random tie-break
    const minUse = Math.min(...pool.map((c) => usage.get(c) ?? 0));
    const cands = pool.filter((c) => (usage.get(c) ?? 0) === minUse);
    const c = cands[rng.int(cands.length)];
    colors[best] = c;
    usage.set(c, (usage.get(c) ?? 0) + 1);
  }
  const conflicts: [number, number][] = [];
  for (const [a, b] of edges) if (a !== b && colors[a] === colors[b]) conflicts.push([a, b]);
  return { colors, conflicts };
}
