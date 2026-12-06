// Orchestrates: seeds -> Voronoi partition -> repair -> knobs -> uniqueness proof -> final pieces -> lock rule.
import type { Project } from '../../model';
import type { Pt, Shape } from '../types';
import { cleanShapes, intersect, rect, shapeArea, shapesBBox, union, centroid } from '../clip';
import { Rng } from '../rng';
import type { Silhouette } from '../layout';
import { makeSeeds, voronoiCells } from './seeds';
import { extractJoints, type Adjacency, type Joint } from './joints';
import { buildCut, CutContext, drawCut, knobReject, minKnobJoint, type Knob, type KnobLimits } from './knobs';
import { invariantBound, makeSig, proveChiral, provePair, type Sig } from '../proof';

export interface LockReport {
  ok: boolean;
  unlocked: number[];
  weak: number[];
  ground: number[];
  /** knobless joints long enough to need a knob: each one breaks the rule for a piece beside it */
  knobless: number[];
}

export interface ProofReport {
  ok: boolean;
  /** false-fit tolerance for whole cut curves, mm */
  tau: number;
  knobs: number;
  /** cut pairs proved distinct (any rotation, translation or flip) */
  jointPairs: number;
  jointByInvariant: number;
  jointByBnb: number;
  /** cuts proved not to match their own mirror image */
  chiralChecked: number;
  evals: number;
  redraws: number;
  failures: { kind: 'knob' | 'joint' | 'chiral'; i: number; j: number }[];
  /** knobless joints at least minJoint long (short enough to be accepted as plain contacts) */
  softContacts?: number;
  variants?: { v: number; merges: number; ms: number; bad: number[]; lock: boolean; pieces: number }[];
  ms: number;
  rejects: { geometry: number; chiral: number; border: number };
  merges: number;
  variant?: number;
  failInfo?: Record<string, unknown>;
  timing?: Record<string, number>;
}

export interface PieceResult {
  raw: Shape[];
  pieces: Shape[];
  name: number[];
  joints: Joint[];
  knobs: (Knob | null)[];
  /** final cut curve per joint (from joint.pts[0] to its last point) */
  cuts: Pt[][];
  adj: Adjacency;
  lock: LockReport;
  proof: ProofReport;
  /** joints that got no unique locking knob (ids into `joints`) */
  failedJoints: number[];
  /** the chosen layout's partition before any pieces were merged */
  premerge: Shape[];
  errors: string[];
  warnings: string[];
}

export type Progress = (stage: string, frac: number) => void;

function splitHoles(s: Shape): Shape[] {
  if (!s.holes.length) return [s];
  const h = s.holes[0];
  const c = centroid(h);
  const bb = shapesBBox([s]);
  const L = rect(bb.minX - 1, bb.minY - 1, c.x - bb.minX + 1, bb.maxY - bb.minY + 2);
  const R = rect(c.x, bb.minY - 1, bb.maxX - c.x + 1, bb.maxY - bb.minY + 2);
  return [...intersect([s], [L]), ...intersect([s], [R])].flatMap(splitHoles);
}

/**
 * Seeds -> Voronoi cells, each region (a name, or a word of one) pieced on its own. `unit` is the
 * region index of each piece.
 */
export function rawPartition(sil: Silhouette, p: Project, seed: number, alg = p.piecing.algorithm): { raw: Shape[]; name: number[]; unit: number[] } {
  const raw: Shape[] = [];
  const name: number[] = [];
  const unit: number[] = [];
  const rng = new Rng(seed * 7919 + 17);
  sil.regions.forEach((reg, ri) => {
    const nameIdx = reg.name;
    const size = p.names[nameIdx]?.pieceSize ?? 25;
    const glyphs = sil.glyphs.filter((g) => g.name === nameIdx && (reg.word < 0 || g.word === reg.word)).map((g) => g.shapes);
    const seeds = makeSeeds(alg, reg.shapes, glyphs, size, rng.fork(ri));
    const bb = shapesBBox(reg.shapes);
    const box: [number, number, number, number] = [bb.minX - 10, bb.minY - 10, bb.maxX + 10, bb.maxY + 10];
    if (!seeds.length) {
      for (const s of reg.shapes) for (const q of splitHoles(s)) (raw.push(q), name.push(nameIdx), unit.push(ri));
      return;
    }
    const cells = voronoiCells(seeds, box);
    for (const c of cells) {
      if (!c) continue;
      for (const s of intersect([{ outer: c, holes: [] }], reg.shapes))
        for (const q of splitHoles(s)) {
          if (shapeArea(q) < 0.01) continue;
          raw.push(q);
          name.push(nameIdx);
          unit.push(ri);
        }
    }
  });
  return { raw, name, unit };
}

/**
 * Pieces being merged, with the name and region (`unit`) of each. With `split` on, pieces from
 * different regions (words) are never merged, so every piece stays inside one word.
 */
interface Parts {
  raw: Shape[];
  name: number[];
  unit: number[];
  split: boolean;
}

const mayJoin = (ps: Parts, a: number, b: number) => !ps.split || ps.unit[a] === ps.unit[b];

function tryMerge(ps: Parts, a: number, b: number): boolean {
  const { raw, name, unit } = ps;
  if (!mayJoin(ps, a, b)) return false;
  const u = cleanShapes(union([raw[a]], [raw[b]]));
  if (u.length !== 1 || u[0].holes.length) return false;
  const keep = shapeArea(raw[a]) >= shapeArea(raw[b]) ? a : b;
  const drop = keep === a ? b : a;
  raw[keep] = u[0];
  raw.splice(drop, 1);
  name.splice(drop, 1);
  unit.splice(drop, 1);
  return true;
}

/**
 * Dissolve as many failed joints as possible in one round: merge across each joint (or merge one of
 * its pieces into another neighbour), touching every piece at most once. Returns the merge count.
 */
function mergeBatch(ps: Parts, adj: Adjacency, bad: Joint[]): number {
  const { raw, name, unit } = ps;
  const alive = raw.map(() => true);
  const touched = new Set<number>();
  let n = 0;
  const merge = (a: number, b: number): boolean => {
    if (touched.has(a) || touched.has(b) || !mayJoin(ps, a, b)) return false;
    const u = cleanShapes(union([raw[a]], [raw[b]]));
    if (u.length !== 1 || u[0].holes.length) return false;
    const keep = shapeArea(raw[a]) >= shapeArea(raw[b]) ? a : b;
    raw[keep] = u[0];
    alive[keep === a ? b : a] = false;
    touched.add(a).add(b);
    n++;
    return true;
  };
  for (const j of [...bad].sort((x, y) => x.length - y.length)) {
    if (merge(j.a, j.b)) continue;
    const opts: { x: number; o: number; len: number }[] = [];
    for (const x of [j.a, j.b]) {
      const tot = new Map<number, number>();
      for (const jid of adj.byPiece[x]) {
        const k = adj.joints[jid];
        const o = k.a === x ? k.b : k.a;
        if (o === j.a || o === j.b) continue;
        tot.set(o, (tot.get(o) ?? 0) + k.length + (name[o] === name[x] ? 1e6 : 0));
      }
      for (const [o, len] of tot) opts.push({ x, o, len });
    }
    opts.sort((p, q) => q.len - p.len);
    opts.some(({ x, o }) => merge(x, o));
  }
  if (n) {
    let w = 0;
    for (let i = 0; i < raw.length; i++)
      if (alive[i]) {
        raw[w] = raw[i];
        name[w] = name[i];
        unit[w] = unit[i];
        w++;
      }
    raw.length = w;
    name.length = w;
    unit.length = w;
  }
  return n;
}

function repair(ps: Parts, sil: Silhouette, p: Project, _minJoint: number, stuck: Set<string>): Adjacency {
  const { raw, name } = ps;
  for (let guard = 0; guard < 2000; guard++) {
    const adj = extractJoints(raw, sil.shapes);
    // 1. tiny pieces
    let worst = -1,
      wa = Infinity;
    raw.forEach((s, i) => {
      const size = p.names[name[i]]?.pieceSize ?? 25;
      const a = shapeArea(s);
      if (a < 0.3 * size * size && adj.byPiece[i].length && a < wa && !stuck.has(`s${i}:${a.toFixed(3)}`)) {
        wa = a;
        worst = i;
      }
    });
    if (worst >= 0) {
      const tot = new Map<number, number>();
      for (const jid of adj.byPiece[worst]) {
        const j = adj.joints[jid];
        const o = j.a === worst ? j.b : j.a;
        const bonus = name[o] === name[worst] ? 1e6 : 0;
        tot.set(o, (tot.get(o) ?? 0) + j.length + bonus);
      }
      const order = [...tot.entries()].sort((x, y) => y[1] - x[1]).map((e) => e[0]);
      if (!order.some((o) => tryMerge(ps, worst, o))) stuck.add(`s${worst}:${wa.toFixed(3)}`);
      continue;
    }
    return adj;
  }
  return extractJoints(raw, sil.shapes);
}

/**
 * Preview pieces: the raw partition with tiny cells merged into a neighbour in one pass, then
 * classic jigsaw cuts with knobs that fit the pieces. No uniqueness proof, no lock rule, no re-seeding.
 */
export function fastPieces(sil: Silhouette, p: Project): { pieces: Shape[]; name: number[]; joints: Joint[]; knobs: number; errors: string[] } {
  const { raw: cells, name: cellName } = rawPartition(sil, p, p.piecing.seed);
  const cellAdj = extractJoints(cells, sil.shapes);
  const alive = cells.map(() => true);
  const into = cells.map((_, i) => i); // merged cell -> survivor
  const find = (i: number): number => (into[i] === i ? i : (into[i] = find(into[i])));
  const order = cells.map((s, i) => ({ i, a: shapeArea(s) })).sort((x, y) => x.a - y.a);
  for (const { i } of order) {
    const size = p.names[cellName[i]]?.pieceSize ?? 25;
    if (!alive[i] || shapeArea(cells[i]) >= 0.3 * size * size) continue;
    const tot = new Map<number, number>();
    for (const jid of cellAdj.byPiece[i]) {
      const j = cellAdj.joints[jid];
      const o = find(j.a === i ? j.b : j.a);
      if (o !== i) tot.set(o, (tot.get(o) ?? 0) + j.length + (cellName[o] === cellName[i] ? 1e6 : 0));
    }
    for (const [o] of [...tot.entries()].sort((x, y) => y[1] - x[1])) {
      const u = cleanShapes(union([cells[o]], [cells[i]]));
      if (u.length !== 1 || u[0].holes.length) continue;
      cells[o] = u[0];
      alive[i] = false;
      into[i] = o;
      break;
    }
  }
  const raw = cells.filter((_, i) => alive[i]);
  const name = cellName.filter((_, i) => alive[i]);
  const adj = extractJoints(raw, sil.shapes);
  const lim: KnobLimits = { minNeck: p.piecing.minNeck, minWall: p.piecing.minWall, lockMargin: p.piecing.lockMargin };
  const r = placeAllProved(adj, raw, lim, p.proof.tau, new Rng(p.piecing.seed * 104729 + 3), 0, () => {}, false);
  const errors: string[] = [];
  const pieces = assemblePieces(raw, adj, r.cuts, errors);
  return { pieces, name, joints: adj.joints, knobs: r.proof.knobs, errors };
}

export function makePieces(sil: Silhouette, p: Project, progress: Progress = () => {}): PieceResult {
  const t0 = performance.now();
  const errors: string[] = [];
  const warnings: string[] = [];
  const lim: KnobLimits = { minNeck: p.piecing.minNeck, minWall: p.piecing.minWall, lockMargin: p.piecing.lockMargin };
  const minJoint = minJointLen(lim);
  const softJoint = minJoint * SOFT_JOINT_FACTOR;
  progress('Partitioning', 0.02);
  const T: Record<string, number> = {};
  let tm = performance.now();
  const lap = (k: string) => {
    const n = performance.now();
    T[k] = (T[k] ?? 0) + n - tm;
    tm = n;
  };
  // Layout variants: if a joint cannot get a unique locking knob even after a few local merges,
  // re-seed the partition (the user's seed picks the first variant, so results stay reproducible).
  const VARIANTS = 6;
  const MAX_MERGES = 3;
  let best: { raw: Shape[]; name: number[]; adj: Adjacency; knobs: (Knob | null)[]; cuts: Pt[][]; proof: ProofReport; failed: number; bad: number[]; premerge: Shape[] } | null = null;
  const vlog: { v: number; merges: number; ms: number; bad: number[]; lock: boolean; pieces: number }[] = [];
  let rawCount0 = 0,
    repairedCount = 0;
  for (let v = 0; v < VARIANTS; v++) {
    const tv = performance.now();
    const label = ` · layout ${v + 1}`;
    let { raw, name, unit } = rawPartition(sil, p, p.piecing.seed + v * 100003);
    const split = p.piecing.splitWords;
    const premerge = raw.slice();
    lap('partition');
    rawCount0 = raw.length;
    const stuck = new Set<string>();
    let adj = repair({ raw, name, unit, split }, sil, p, minJoint, stuck);
    lap('repair');
    repairedCount = raw.length;
    const base = new Rng((p.piecing.seed + v * 7) * 104729 + 3);
    let merges = 0;
    let r = placeAllProved(adj, raw, lim, p.proof.tau, base, 0, (st, f) => progress(st + label, f));
    lap('knobs');
    let bad = unresolved(r, adj, raw.length, softJoint);
    while (bad.length && merges < MAX_MERGES) {
      // a merge round that leaves as many failed joints only makes pieces larger: undo it and stop
      const prev = { raw: [...raw], name: [...name], unit: [...unit], adj, r, bad };
      if (!mergeBatch({ raw, name, unit, split }, adj, bad)) break;
      merges++;
      adj = repair({ raw, name, unit, split }, sil, p, minJoint, stuck);
      lap('repair');
      r = placeAllProved(adj, raw, lim, p.proof.tau, base, merges, (st, f) => progress(st + label, f));
      lap('knobs');
      bad = unresolved(r, adj, raw.length, softJoint);
      if (bad.length >= prev.bad.length) {
        ({ raw, name, unit, adj, r, bad } = prev);
        merges--;
        break;
      }
    }
    r.proof.merges = merges;
    vlog.push({ v, merges, ms: Math.round(performance.now() - tv), bad: bad.map((j) => Math.round(j.length * 10) / 10), lock: bad.length ? lockRule(adj, r.knobs, raw.length, softJoint).ok : true, pieces: raw.length });
    // fewest failed joints; on a tie, the finer layout
    if (!best || bad.length < best.failed || (bad.length === best.failed && raw.length > best.raw.length))
      best = { raw, name, adj, knobs: r.knobs, cuts: r.cuts, proof: r.proof, failed: bad.length, bad: bad.map((j) => j.id), premerge };
    if (!bad.length) {
      best.proof.variant = v;
      break;
    }
  }
  const { raw, name, adj, knobs, cuts, proof, bad, premerge } = best!;
  // Joints that could not take a knob but are short enough to be plain contacts (and the lock rule
  // still holds without them) carry no knob; they cannot interlock, so they are not fits.
  proof.softContacts = adj.joints.filter((j) => !knobs[j.id] && j.length >= minJoint).length;
  if (!best!.failed) {
    proof.ok = true;
    proof.failures = [];
  }
  if (best!.failed)
    errors.push(`${best!.failed} joint(s) have no room for a unique locking knob. Try larger pieces, a bolder font, or a lower false-fit tolerance.`);
  proof.timing = { ...(proof.timing ?? {}), ...T, rawCount0, repairedCount } as never;
  proof.variants = vlog;

  // ---- final pieces ----
  progress('Building pieces', 0.95);
  const pieces = assemblePieces(raw, adj, cuts, errors);

  const lock = lockRule(adj, knobs, raw.length, softJoint);
  if (!lock.ok) errors.push(`Lock rule failed for ${lock.unlocked.length + lock.weak.length} piece(s).`);
  proof.ms = performance.now() - t0;
  progress('Done', 1);
  return { raw, pieces, name, joints: adj.joints, knobs, cuts, adj, lock, proof, failedJoints: bad, premerge, errors, warnings };
}

/**
 * Each piece's ring, rebuilt from its runs with every joint replaced by its cut curve. Neighbours
 * share the exact same points along each cut, so the pieces tile the silhouette with no gaps.
 */
function assemblePieces(raw: Shape[], adj: Adjacency, cuts: Pt[][], errors: string[]): Shape[] {
  return raw.map((r, i) => {
    const runs = adj.runs[i];
    if (!runs) return r;
    const ring: Pt[] = [];
    for (const run of runs) {
      let pts = run.joint >= 0 ? cuts[run.joint] : run.pts;
      if (run.rev) pts = [...pts].reverse();
      for (let k = 0; k + 1 < pts.length; k++) ring.push(pts[k]);
    }
    const s = cleanShapes(union([{ outer: ring, holes: [] }])).filter((q) => shapeArea(q) > 0.05);
    if (s.length !== 1 || s[0].holes.length) errors.push(`Piece ${i + 1} came out in ${s.length} parts.`);
    return s.sort((x, y) => shapeArea(y) - shapeArea(x))[0] ?? r;
  });
}

/**
 * Joints shorter than minJoint × this may stay knobless when no unique knob fits, provided the
 * lock rule still holds without them.
 */
export const SOFT_JOINT_FACTOR = 1.5;

/**
 * Failed joints that still need fixing: every long one, and the short ones (soft contacts) that
 * border a piece the lock rule fails for. A short failed joint between locked pieces is fine as a
 * plain contact; merging across it would only make pieces needlessly large.
 */
function unresolved(r: { knobs: (Knob | null)[]; failed: Joint[] }, adj: Adjacency, n: number, softJoint: number): Joint[] {
  if (!r.failed.length) return [];
  const lock = lockRule(adj, r.knobs, n, softJoint);
  if (lock.ok) return r.failed.filter((j) => j.length >= softJoint);
  const loose = new Set([...lock.unlocked, ...lock.weak]);
  return r.failed.filter((j) => j.length >= softJoint || loose.has(j.a) || loose.has(j.b));
}

/**
 * Joints shorter than this are incidental straight contacts: no knob, no locking role. Measured
 * from the real tab shape, so it follows min neck, min wall and lock margin together.
 */
export function minJointLen(lim: KnobLimits): number {
  return minKnobJoint(lim);
}

function emptyProof(tau: number): ProofReport {
  return {
    ok: true,
    tau,
    knobs: 0,
    jointPairs: 0,
    jointByInvariant: 0,
    jointByBnb: 0,
    chiralChecked: 0,
    evals: 0,
    redraws: 0,
    failures: [],
    ms: 0,
    rejects: { geometry: 0, chiral: 0, border: 0 },
    merges: 0,
  };
}

interface Accepted {
  joint: number;
  sig: Sig;
}

/**
 * Curve every joint. Joints of at least minJoint get a knob, and their whole cut is proved distinct
 * from every other knobbed cut (any rotation, translation or flip) and from its own mirror image.
 * Remaining joints get a gently bowed edge with no tab (they are not fits, so they need no proof).
 * With `prove` false (fast preview) the first knob that fits the pieces is kept, unproved.
 */
function placeAllProved(
  adj: Adjacency,
  raw: Shape[],
  lim: KnobLimits,
  tau: number,
  base: Rng,
  attempt: number,
  progress: Progress,
  prove = true,
): { knobs: (Knob | null)[]; cuts: Pt[][]; failed: Joint[]; proof: ProofReport } {
  const rep = emptyProof(tau);
  const stats = { evals: 0 };
  const knobs: (Knob | null)[] = adj.joints.map(() => null);
  const ctx = new CutContext(adj, raw, lim);
  const accepted: Accepted[] = [];
  const failed: Joint[] = [];
  const minJ = minJointLen(lim);
  const order = [...adj.joints].filter((j) => j.length >= minJ).sort((x, y) => x.length - y.length);
  const prof = { build: 0, sig: 0, chiral: 0, border: 0 };
  let tick = performance.now();

  /** Proves a cut against its mirror image and all accepted cuts; null on the first unproved pair. */
  const certify = (sig: Sig): boolean => {
    let t1 = performance.now();
    const chi = proveChiral(sig, tau, stats).ok;
    prof.chiral += performance.now() - t1;
    if (!chi) {
      rep.rejects.chiral++;
      return false;
    }
    t1 = performance.now();
    const c = { pairs: 0, inv: 0, bnb: 0 };
    const others = [...accepted].sort((x, y) => invariantBound(sig, x.sig) - invariantBound(sig, y.sig));
    for (const o of others) {
      const r = provePair(sig, o.sig, tau, true, stats);
      if (!r.ok) {
        rep.rejects.border++;
        prof.border += performance.now() - t1;
        return false;
      }
      c.pairs++;
      if (r.method === 'invariant') c.inv++;
      else c.bnb++;
    }
    prof.border += performance.now() - t1;
    rep.chiralChecked++;
    rep.jointPairs += c.pairs;
    rep.jointByInvariant += c.inv;
    rep.jointByBnb += c.bnb;
    return true;
  };

  const TRIES = 48;
  order.forEach((j, idx) => {
    for (const kk in knobReject) delete knobReject[kk];
    const rng = base.fork(j.id * 31 + attempt * 7919);
    for (let t = 0; t < TRIES && !knobs[j.id]; t++) {
      rep.redraws++;
      let t0 = performance.now();
      const cut = buildCut(j, drawCut(rng, lim, j.length, true, Math.max(0, (t - 12) / 30)), ctx);
      prof.build += performance.now() - t0;
      if (!cut) {
        rep.rejects.geometry++;
        continue;
      }
      if (prove) {
        t0 = performance.now();
        const sig = makeSig(cut.curve, false);
        prof.sig += performance.now() - t0;
        if (!certify(sig)) continue;
        accepted.push({ joint: j.id, sig });
      }
      knobs[j.id] = cut.knob;
      ctx.cur[j.id] = cut.curve;
    }
    if (!knobs[j.id]) {
      failed.push(j);
      rep.failInfo = { ...(rep.failInfo ?? {}), [j.id]: { len: j.length, rej: { ...rep.rejects }, kr: { ...knobReject } } };
    }
    if (performance.now() - tick > 120) {
      tick = performance.now();
      progress(`Placing & proving knobs (${idx + 1}/${order.length})`, 0.1 + 0.8 * ((idx + 1) / order.length));
    }
  });
  // knobless joints: a gentle bow if it fits, else straight
  for (const j of adj.joints) {
    if (knobs[j.id]) continue;
    const rng = base.fork(j.id * 53 + attempt * 104723 + 5);
    for (let t = 0; t < 8; t++) {
      const cut = buildCut(j, drawCut(rng, lim, j.length, false, t / 8), ctx);
      if (cut) {
        ctx.cur[j.id] = cut.curve;
        break;
      }
    }
  }
  rep.knobs = knobs.filter(Boolean).length;
  rep.timing = prof;
  rep.evals = stats.evals;
  rep.failures = failed.map((j) => ({ kind: 'knob' as const, i: j.id, j: j.id }));
  rep.ok = failed.length === 0;
  return { knobs, cuts: ctx.cur, failed, proof: rep };
}

export function lockRule(adj: Adjacency, knobs: (Knob | null)[], n: number, minJoint = 0): LockReport {
  const WALL = 3;
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (const j of adj.joints) {
    if (!knobs[j.id]) continue;
    nb[j.a].push(j.b);
    nb[j.b].push(j.a);
  }
  const ground: number[] = [];
  for (let i = 0; i < n; i++) if (adj.wall[i] >= WALL || adj.byPiece[i].length === 0) ground.push(i);
  const seen = new Uint8Array(n);
  const q = [...ground];
  for (const g of ground) seen[g] = 1;
  while (q.length) {
    const x = q.pop()!;
    for (const y of nb[x])
      if (!seen[y]) {
        seen[y] = 1;
        q.push(y);
      }
  }
  const unlocked: number[] = [];
  for (let i = 0; i < n; i++) if (!seen[i]) unlocked.push(i);
  // A piece on a counter has nothing holding that edge: it must be held by at least one knob joint.
  const weak: number[] = [];
  for (let i = 0; i < n; i++) if (adj.counter[i] > 0.5 && adj.byPiece[i].length > 0 && nb[i].length < 1) weak.push(i);
  // joints without a knob are always a violation
  const knobless: number[] = [];
  for (const j of adj.joints)
    if (!knobs[j.id] && j.length >= minJoint) {
      knobless.push(j.id);
      if (!unlocked.includes(j.a)) weak.push(j.a);
    }
  return { ok: !unlocked.length && !weak.length, unlocked, weak: [...new Set(weak)], ground, knobless };
}

