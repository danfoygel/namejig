// Orchestrates: seeds -> Voronoi partition -> repair -> knobs -> uniqueness proof -> final pieces -> lock rule.
import type { Project } from '../../model';
import type { Pt, Shape } from '../types';
import { cleanShapes, intersect, rect, shapeArea, shapesBBox, union, centroid } from '../clip';
import { Rng } from '../rng';
import type { Silhouette } from '../layout';
import { makeSeeds, voronoiCells } from './seeds';
import { extractJoints, type Adjacency, type Joint } from './joints';
import { buildCut, CutContext, drawCut, knobReject, minKnobJoint, type Knob, type KnobLimits } from './knobs';
import { alignCuts } from './align';
import { around, fixSlivers, joinPair, sliverLimits, straightenJoints, wrapsNew } from './slivers';
import { invariantBound, makeSig, proveChiral, provePair, type Sig } from '../proof';

import { lockRule, type LockReport } from './lock';
export { lockRule, type LockReport };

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
  /** joints between two words (Keep pieces within words), or between two names in single colour mode with no connectors across names: knobless by design */
  wordSeams?: number;
  variants?: { v: number; merges: number; ms: number; bad: number[]; lock: boolean; pieces: number }[];
  ms: number;
  rejects: { geometry: number; chiral: number; border: number };
  merges: number;
  /** which layout this is (p.piecing.layout; 0 = the first) */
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
  /** the step-2 pieces, before any were merged for want of a knob */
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
    const size = p.piecing.pieceSize;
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
 * different regions (words) are never merged, so every piece stays inside one word. With `single`
 * on (single colour mode), pieces from different names are never merged, so every piece takes its
 * name's colour.
 */
interface Parts {
  raw: Shape[];
  name: number[];
  unit: number[];
  split: boolean;
  single: boolean;
}

const mayJoin = (ps: Parts, a: number, b: number) => (!ps.split || ps.unit[a] === ps.unit[b]) && (!ps.single || ps.name[a] === ps.name[b]);

function tryMerge(ps: Parts, a: number, b: number): boolean {
  const { raw, name, unit } = ps;
  if (!mayJoin(ps, a, b)) return false;
  const u = joinPair(raw[a], raw[b], () => around(raw, a, b));
  // a merge that wraps a sharp notch would undo the cut that starts there
  if (u.length !== 1 || u[0].holes.length || wrapsNew(u[0], raw[a], raw[b])) return false;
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
    const u = joinPair(raw[a], raw[b], () => around(raw, a, b, alive));
    if (u.length !== 1 || u[0].holes.length || wrapsNew(u[0], raw[a], raw[b])) return false;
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

function repair(ps: Parts, sil: Silhouette, p: Project, stuck: Set<string>): Adjacency {
  const { raw, name } = ps;
  const size = p.piecing.pieceSize;
  for (let guard = 0; guard < 2000; guard++) {
    const adj = extractJoints(raw, sil.shapes, sil.voids, sil.walls);
    // 1. tiny pieces
    let worst = -1,
      wa = Infinity;
    raw.forEach((s, i) => {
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
  return extractJoints(raw, sil.shapes, sil.voids, sil.walls);
}

/** The step-2 pieces: what makePieces starts from, before any connectors. */
export interface Segmentation {
  raw: Shape[];
  name: number[];
  /** region (word or name) of each piece */
  unit: number[];
  adj: Adjacency;
}

/**
 * Step 2: seeds -> cells, with thin slivers handed across their cuts (slivers.ts) and cells too
 * small to be pieces merged into a neighbour. No knobs.
 * Pieces from different regions stay apart when `splitWords` is on.
 */
export function segment(sil: Silhouette, p: Project): Segmentation {
  const { raw, name, unit } = rawPartition(sil, p, p.piecing.seed);
  const split = p.piecing.splitWords;
  const single = p.singleColor;
  const ps = { raw, name, unit, split, single };
  const lim = sliverLimits(p.piecing.minNeck, p.piecing.pieceSize);
  const stuck = new Set<string>();
  // Thin slivers go to the neighbour across their cut and pieces wrapped round a sharp notch are cut
  // at its tip; then the bent cuts this leaves are straightened. Merging the tiny pieces left over can
  // make new ones of each, so the passes take turns until nothing moves.
  const join = (a: number, b: number) => mayJoin(ps, a, b);
  const straighten = () => straightenJoints(raw, extractJoints(raw, sil.shapes, sil.voids, sil.walls).joints, lim, join);
  let adj: Adjacency | null = null;
  for (let round = 0; round < 3; round++) {
    const moved = fixSlivers(ps, lim, join) + straighten();
    if (adj && !moved) break;
    adj = repair(ps, sil, p, stuck);
  }
  // cut ends onto nearby corners, crossing cuts apart, square cuts on rectangular pieces tilted (a
  // grid is all crossings and rectangles by design, so it only gets the first)
  const grid = p.piecing.algorithm === 'grid';
  const aligned = alignCuts(raw, sil, { size: p.piecing.pieceSize, lim, mayJoin: join, junctions: !grid, tilt: !grid });
  // the tiny-piece merge bends the cuts round the pieces it joins
  if (straighten() || aligned) adj = extractJoints(raw, sil.shapes, sil.voids, sil.walls);
  return { raw, name, unit, adj: adj! };
}

/**
 * Step 2's hand merges: `pairs` are indices into `seg` (the pieces as cut), applied in order. A
 * pair that is not two touching pieces, or whose union would not be one piece without holes, is
 * skipped, as is one across names in single colour mode (`single`). `members` lists the cut pieces in
 * each merged piece.
 */
export function mergeSegments(seg: Segmentation, sil: Silhouette, pairs: [number, number][], single = false): { seg: Segmentation; members: number[][]; applied: number } {
  const n = seg.raw.length;
  const root = seg.raw.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  const shape = new Map<number, Shape>(seg.raw.map((s, i) => [i, s]));
  const touch = new Set(seg.adj.joints.map((j) => `${Math.min(j.a, j.b)}:${Math.max(j.a, j.b)}`));
  const touches = (ga: number, gb: number) => {
    const ma = seg.raw.map((_, i) => i).filter((i) => find(i) === ga);
    const mb = seg.raw.map((_, i) => i).filter((i) => find(i) === gb);
    return ma.some((a) => mb.some((b) => touch.has(`${Math.min(a, b)}:${Math.max(a, b)}`)));
  };
  let applied = 0;
  for (const [a, b] of pairs) {
    if (!(a >= 0 && b >= 0 && a < n && b < n) || (single && seg.name[a] !== seg.name[b])) continue;
    const ra = find(a),
      rb = find(b);
    if (ra === rb || !touches(ra, rb)) continue;
    const u = cleanShapes(union([shape.get(ra)!], [shape.get(rb)!]));
    if (u.length !== 1 || u[0].holes.length) continue;
    const keep = Math.min(ra, rb),
      drop = Math.max(ra, rb);
    root[drop] = keep;
    shape.set(keep, u[0]);
    shape.delete(drop);
    applied++;
  }
  if (!applied) return { seg, members: seg.raw.map((_, i) => [i]), applied };
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  }
  const members = [...groups.values()];
  const raw = members.map((g) => shape.get(find(g[0]))!);
  return {
    seg: { raw, name: members.map((g) => seg.name[g[0]]), unit: members.map((g) => seg.unit[g[0]]), adj: extractJoints(raw, sil.shapes, sil.voids, sil.walls) },
    members,
    applied,
  };
}

/**
 * Step 3: connectors on the step-2 pieces. Joints that get no unique locking knob are dissolved by
 * merging pieces across them (a few rounds), so the result may have fewer pieces than `seg`.
 */
export function makePieces(sil: Silhouette, p: Project, progress: Progress = () => {}, seg: Segmentation = segment(sil, p)): PieceResult {
  const t0 = performance.now();
  const errors: string[] = [];
  const warnings: string[] = [];
  const lim: KnobLimits = { minNeck: p.piecing.knobNeck, minWall: p.piecing.minWall, lockMargin: p.piecing.lockMargin };
  const minJoint = minJointLen(lim);
  const softJoint = minJoint * SOFT_JOINT_FACTOR;
  progress('Placing knobs', 0.02);
  const T: Record<string, number> = {};
  let tm = performance.now();
  const lap = (k: string) => {
    const n = performance.now();
    T[k] = (T[k] ?? 0) + n - tm;
    tm = n;
  };
  // One connector attempt per run, always on the step-2 pieces. p.piecing.layout picks which (0 =
  // the first); the UI's "Try again" builds the next attempt and keeps it only if it is better. If
  // a joint cannot get a unique locking knob, a few rounds of local merges try to dissolve it.
  const MAX_MERGES = 3;
  const v = Math.max(0, Math.round(p.piecing.layout ?? 0));
  const tv = performance.now();
  const label = v ? ` · attempt ${v + 1}` : '';
  // copies: merging edits these in place, and `seg` is cached
  let raw = seg.raw.slice(),
    name = seg.name.slice(),
    unit = seg.unit.slice();
  const split = p.piecing.splitWords;
  const single = p.singleColor;
  // a cut between two words carries no knob, so the words stay apart even at a seam; in single colour
  // mode the names' colours already tell them apart, so cuts between words take knobs too, and cuts
  // between names do unless connectors across names are turned off
  const seam = (j: Joint) => (single ? !p.piecing.crossNames && name[j.a] !== name[j.b] : split && unit[j.a] !== unit[j.b]);
  // single colour mode: a cut need only differ from the cuts that share a name with it (a piece of
  // one name can't pass for a piece of another, whose colour differs)
  const scope = single ? (j: Joint) => [name[j.a], name[j.b]] : undefined;
  const premerge = seg.raw.slice();
  const stuck = new Set<string>();
  let adj = seg.adj;
  lap('partition');
  const base = new Rng((p.piecing.seed + v * 7) * 104729 + 3);
  let merges = 0;
  // cuts keep min wall from the keep-out rings (hanging holes through the border) as from any edge
  const keepOut = (sil.keepOut ?? []).flatMap((s) => [s.outer, ...s.holes]);
  let r = placeAllProved(adj, raw, lim, p.proof.tau, base, 0, (st, f) => progress(st + label, f), seam, scope, keepOut);
  lap('knobs');
  let bad = unresolved(r, adj, raw, softJoint);
  while (bad.length && merges < MAX_MERGES) {
    // a merge round that leaves as many failed joints only makes pieces larger: undo it and stop
    const prev = { raw: [...raw], name: [...name], unit: [...unit], adj, r, bad };
    if (!mergeBatch({ raw, name, unit, split, single }, adj, bad)) break;
    merges++;
    adj = repair({ raw, name, unit, split, single }, sil, p, stuck);
    lap('repair');
    r = placeAllProved(adj, raw, lim, p.proof.tau, base, merges, (st, f) => progress(st + label, f), seam, scope, keepOut);
    lap('knobs');
    bad = unresolved(r, adj, raw, softJoint);
    if (bad.length >= prev.bad.length) {
      ({ raw, name, unit, adj, r, bad } = prev);
      merges--;
      break;
    }
  }
  const { knobs, cuts, proof } = r;
  proof.merges = merges;
  proof.variant = v;
  const lock = lockRule(adj, raw.map((q) => q.outer), cuts, knobs, minJoint);
  // a knob is not an option on a word seam, so don't point at one there
  lock.knobless = lock.knobless.filter((id) => !seam(adj.joints[id]));
  const vlog = [{ v, merges, ms: Math.round(performance.now() - tv), bad: bad.map((j) => Math.round(j.length * 10) / 10), lock: lock.ok, pieces: raw.length }];
  // what is left in `bad` may include short joints of loose pieces; only failed knobs count here
  // (loose pieces are reported by the lock rule)
  const failedSet = new Set(r.failed.map((j) => j.id));
  const failedIds = bad.map((j) => j.id).filter((id) => failedSet.has(id));
  // Joints that could not take a knob but are short enough to be plain contacts (and the lock rule
  // still holds without them) carry no knob; they cannot interlock, so they are not fits.
  const failedIdSet = new Set(failedIds);
  proof.softContacts = adj.joints.filter((j) => !knobs[j.id] && j.length >= minJoint && !failedIdSet.has(j.id) && !seam(j)).length;
  proof.wordSeams = adj.joints.filter(seam).length;
  if (!failedIds.length) {
    proof.ok = true;
    proof.failures = [];
  } else errors.push(
      `${failedIds.length} joint(s) got no locking knob that is provably different from every other cut (and from its own mirror image) by the false-fit tolerance τ = ${p.proof.tau} mm. Try again for another layout, or try a lower false-fit tolerance, larger pieces, or a bolder font.`,
    );
  proof.timing = { ...(proof.timing ?? {}), ...T, segmented: seg.raw.length } as never;
  proof.variants = vlog;

  // ---- final pieces ----
  progress('Building pieces', 0.95);
  const pieces = assemblePieces(raw, adj, cuts, errors);

  if (!lock.ok) errors.push(`Lock rule failed: ${lock.movable.length} piece(s) can slide or turn into an empty space.`);
  proof.ms = performance.now() - t0;
  progress('Done', 1);
  return { raw, pieces, name, joints: adj.joints, knobs, cuts, adj, lock, proof, failedJoints: failedIds, premerge, errors, warnings };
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
 * Joints that still need fixing (by merging across them): every long failed joint, and the short
 * failed ones (soft contacts) that border a piece that can move (see lock.ts). A short failed joint
 * between held pieces is fine as a plain contact; merging across it would only make pieces
 * needlessly large. A piece that can move with no failed joint of its own (all its joints too short
 * for any knob, the rest of its edge on a counter) gives its longest joint, so it is merged into the
 * neighbour it shares the most with.
 */
function unresolved(r: { knobs: (Knob | null)[]; cuts: Pt[][]; failed: Joint[] }, adj: Adjacency, raw: Shape[], softJoint: number): Joint[] {
  const lock = lockRule(adj, raw.map((q) => q.outer), r.cuts, r.knobs);
  if (lock.ok) return r.failed.filter((j) => j.length >= softJoint);
  const loose = new Set(lock.movable);
  const out = r.failed.filter((j) => j.length >= softJoint || loose.has(j.a) || loose.has(j.b));
  const covered = new Set(out.flatMap((j) => [j.a, j.b]));
  for (const m of lock.movable) {
    if (covered.has(m)) continue;
    const longest = adj.byPiece[m].map((id) => adj.joints[id]).sort((x, y) => y.length - x.length)[0];
    if (!longest) continue;
    out.push(longest);
    covered.add(longest.a).add(longest.b);
  }
  return out;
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
  /** the names on either side of the cut (single colour mode), else undefined */
  names?: number[];
}

/**
 * Curve every joint. Joints of at least minJoint get a knob, and their whole cut is proved distinct
 * from every other knobbed cut (any rotation, translation or flip) and from its own mirror image.
 * Remaining joints get a gently bowed edge with no tab (they are not fits, so they need no proof).
 * Joints for which `noKnob` holds (cuts between words) get only the bowed edge.
 * `scope` (single colour mode) gives the names either side of a joint: a cut is then proved only
 * against the cuts that share one of its names. Cuts keep clear of the `keepOut` rings as of any edge.
 */
function placeAllProved(
  adj: Adjacency,
  raw: Shape[],
  lim: KnobLimits,
  tau: number,
  base: Rng,
  attempt: number,
  progress: Progress,
  noKnob: (j: Joint) => boolean = () => false,
  scope?: (j: Joint) => number[],
  keepOut: Pt[][] = [],
): { knobs: (Knob | null)[]; cuts: Pt[][]; failed: Joint[]; proof: ProofReport } {
  const rep = emptyProof(tau);
  const stats = { evals: 0 };
  const knobs: (Knob | null)[] = adj.joints.map(() => null);
  const ctx = new CutContext(adj, raw, lim, keepOut);
  const accepted: Accepted[] = [];
  const failed: Joint[] = [];
  const minJ = minJointLen(lim);
  // The uniqueness proof caps how many knobs fit at all, so spend them on the joints the lock needs
  // first: long ones (which may not stay plain contacts) and those of pieces on a counter, which
  // could otherwise slide into it. Shortest first within each group: those have the fewest choices.
  const critical = (j: Joint) => j.length >= minJ * SOFT_JOINT_FACTOR || adj.counter[j.a] > 0.5 || adj.counter[j.b] > 0.5;
  const order = [...adj.joints]
    .filter((j) => j.length >= minJ && !noKnob(j))
    .sort((x, y) => Number(critical(y)) - Number(critical(x)) || x.length - y.length);
  const prof = { build: 0, sig: 0, chiral: 0, border: 0 };
  let tick = performance.now();

  /** Proves a cut against its mirror image and all accepted cuts; null on the first unproved pair. */
  const certify = (sig: Sig, names?: number[]): boolean => {
    let t1 = performance.now();
    const chi = proveChiral(sig, tau, stats).ok;
    prof.chiral += performance.now() - t1;
    if (!chi) {
      rep.rejects.chiral++;
      return false;
    }
    t1 = performance.now();
    const c = { pairs: 0, inv: 0, bnb: 0 };
    const rivals = names ? accepted.filter((o) => o.names!.some((n) => names.includes(n))) : accepted;
    const others = [...rivals].sort((x, y) => invariantBound(sig, x.sig) - invariantBound(sig, y.sig));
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
      t0 = performance.now();
      const sig = makeSig(cut.curve, false);
      prof.sig += performance.now() - t0;
      const names = scope?.(j);
      if (!certify(sig, names)) continue;
      accepted.push({ joint: j.id, sig, names });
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

