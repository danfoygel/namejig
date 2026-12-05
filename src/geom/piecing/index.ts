// Orchestrates: seeds -> Voronoi partition -> repair -> knobs -> uniqueness proof -> final pieces -> lock rule.
import type { Project } from '../../model';
import type { Pt, Shape } from '../types';
import { cleanShapes, difference, intersect, rect, ringArea, shapeArea, shapesBBox, union, centroid } from '../clip';
import { Rng } from '../rng';
import type { Silhouette } from '../layout';
import { makeSeeds, voronoiCells } from './seeds';
import { extractJoints, type Adjacency, type Joint } from './joints';
import { buildKnob, drawParams, knobReject, outlineDistance, shrinkParams, type Knob, type KnobLimits, type KnobParams } from './knobs';
import libraryJson from '../../data/knobs.json';
import type { KnobLibrary } from './library';

const LIBRARY = libraryJson as unknown as KnobLibrary;
import { invariantBound, makeSig, proveChiral, provePair, type Sig } from '../proof';

export interface LockReport {
  ok: boolean;
  unlocked: number[];
  weak: number[];
  ground: number[];
}

export interface ProofReport {
  ok: boolean;
  tau: number;
  knobs: number;
  pairsChecked: number;
  byInvariant: number;
  byBnb: number;
  chiralChecked: number;
  jointPairs: number;
  jointByInvariant: number;
  evals: number;
  redraws: number;
  failures: { kind: 'knob' | 'joint' | 'chiral'; i: number; j: number }[];
  /** knobless joints at least minJoint long (short enough to be accepted as plain contacts) */
  softContacts?: number;
  variants?: { v: number; merges: number; ms: number; bad: number[]; lock: boolean }[];
  ms: number;
  rejects: { geometry: number; collision: number; chiral: number; knob: number; border: number };
  merges: number;
  variant?: number;
  tauKnob?: number;
  libraryKnobs?: number;
  libraryPairs: number;
  libraryChiral: number;
  libraryTau?: number;
  failInfo?: Record<string, unknown>;
  timing?: Record<string, number>;
}

export interface PieceResult {
  raw: Shape[];
  pieces: Shape[];
  name: number[];
  joints: Joint[];
  knobs: (Knob | null)[];
  adj: Adjacency;
  lock: LockReport;
  proof: ProofReport;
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

export function rawPartition(sil: Silhouette, p: Project, seed: number, alg = p.piecing.algorithm): { raw: Shape[]; name: number[] } {
  const raw: Shape[] = [];
  const name: number[] = [];
  const rng = new Rng(seed * 7919 + 17);
  sil.regions.forEach((reg, ri) => {
    const nameIdx = reg.name;
    const size = p.names[nameIdx]?.pieceSize ?? 25;
    const glyphs = sil.glyphs.filter((g) => g.name === nameIdx).map((g) => g.shapes);
    const seeds = makeSeeds(alg, reg.shapes, glyphs, size, rng.fork(ri));
    const bb = shapesBBox(reg.shapes);
    const box: [number, number, number, number] = [bb.minX - 10, bb.minY - 10, bb.maxX + 10, bb.maxY + 10];
    if (!seeds.length) {
      for (const s of reg.shapes) for (const q of splitHoles(s)) (raw.push(q), name.push(nameIdx));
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
        }
    }
  });
  return { raw, name };
}

function tryMerge(raw: Shape[], name: number[], a: number, b: number): boolean {
  const u = cleanShapes(union([raw[a]], [raw[b]]));
  if (u.length !== 1 || u[0].holes.length) return false;
  const keep = shapeArea(raw[a]) >= shapeArea(raw[b]) ? a : b;
  const drop = keep === a ? b : a;
  raw[keep] = u[0];
  name[keep] = name[keep];
  raw.splice(drop, 1);
  name.splice(drop, 1);
  return true;
}

/**
 * Dissolve as many failed joints as possible in one round: merge across each joint (or merge one of
 * its pieces into another neighbour), touching every piece at most once. Returns the merge count.
 */
function mergeBatch(raw: Shape[], name: number[], adj: Adjacency, bad: Joint[]): number {
  const alive = raw.map(() => true);
  const touched = new Set<number>();
  let n = 0;
  const merge = (a: number, b: number): boolean => {
    if (touched.has(a) || touched.has(b)) return false;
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
        w++;
      }
    raw.length = w;
    name.length = w;
  }
  return n;
}

function repair(raw: Shape[], name: number[], sil: Silhouette, p: Project, _minJoint: number, stuck: Set<string>): Adjacency {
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
      if (!order.some((o) => tryMerge(raw, name, worst, o))) stuck.add(`s${worst}:${wa.toFixed(3)}`);
      continue;
    }
    return adj;
  }
  return extractJoints(raw, sil.shapes);
}

export function makePieces(sil: Silhouette, p: Project, progress: Progress = () => {}): PieceResult {
  const t0 = performance.now();
  const errors: string[] = [];
  const warnings: string[] = [];
  const lim: KnobLimits = { minNeck: p.piecing.minNeck, minWall: p.piecing.minWall, lockMargin: 1.2 };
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
  let best: { raw: Shape[]; name: number[]; adj: Adjacency; knobs: (Knob | null)[]; proof: ProofReport; failed: number } | null = null;
  const vlog: { v: number; merges: number; ms: number; bad: number[]; lock: boolean }[] = [];
  let rawCount0 = 0,
    repairedCount = 0;
  for (let v = 0; v < VARIANTS; v++) {
    const tv = performance.now();
    const { raw, name } = rawPartition(sil, p, p.piecing.seed + v * 100003);
    lap('partition');
    rawCount0 = raw.length;
    const stuck = new Set<string>();
    let adj = repair(raw, name, sil, p, minJoint, stuck);
    lap('repair');
    repairedCount = raw.length;
    const base = new Rng((p.piecing.seed + v * 7) * 104729 + 3);
    let merges = 0;
    let r = placeAllProved(adj, raw, lim, { knob: p.proof.tauKnob, border: p.proof.tau }, base, 0, (st, f) => progress(`${st} · layout ${v + 1}`, f));
    lap('knobs');
    let bad = unresolved(r, adj, raw.length, softJoint);
    while (bad.length && merges < MAX_MERGES) {
      if (!mergeBatch(raw, name, adj, bad)) break;
      merges++;
      adj = repair(raw, name, sil, p, minJoint, stuck);
      lap('repair');
      r = placeAllProved(adj, raw, lim, { knob: p.proof.tauKnob, border: p.proof.tau }, base, merges, (st, f) => progress(`${st} · layout ${v + 1}`, f));
      lap('knobs');
      bad = unresolved(r, adj, raw.length, softJoint);
    }
    r.proof.merges = merges;
    vlog.push({ v, merges, ms: Math.round(performance.now() - tv), bad: bad.map((j) => Math.round(j.length * 10) / 10), lock: bad.length ? lockRule(adj, r.knobs, raw.length, softJoint).ok : true });
    if (!best || bad.length < best.failed) best = { raw, name, adj, knobs: r.knobs, proof: r.proof, failed: bad.length };
    if (!bad.length) {
      best.proof.variant = v;
      break;
    }
  }
  const { raw, name, adj, knobs, proof } = best!;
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
  const pieces: Shape[] = raw.map((r, i) => {
    // each knob plus a thin bridge back into its owner, so the union never splits on a micron gap
    // Rings are normalised to positive orientation: Clipper's non-zero rule would cancel overlaps of opposite winding.
    const own = knobs.filter((k): k is Knob => !!k && k.owner === i).flatMap((k) => [ccw(k.region), ccw(knobBridge(k))]);
    const inc = knobs.filter((k): k is Knob => !!k && k.receiver === i).map((k) => ccw(k.region));
    let s = own.length ? union([r], own) : [r];
    if (inc.length) s = difference(s, inc);
    s = cleanShapes(s).filter((q) => shapeArea(q) > 0.05);
    if (s.length !== 1) errors.push(`Piece ${i + 1} came out in ${s.length} parts.`);
    return s.sort((x, y) => shapeArea(y) - shapeArea(x))[0] ?? r;
  });

  // Merges grow pieces; say so when the result is far coarser than the size the user asked for.
  const target = sil.regions.reduce((n, r) => {
    const size = p.names[r.name]?.pieceSize ?? 25;
    return n + r.shapes.reduce((a, q) => a + shapeArea(q), 0) / (size * size);
  }, 0);
  if (pieces.length < 0.5 * target)
    warnings.push(
      `Only ${pieces.length} pieces (the piece size asks for about ${Math.round(target)}): the strokes are too thin for unique locking knobs at this size, so pieces were merged. Make the puzzle larger, use a bolder font, or lower min neck / min wall.`,
    );

  const lock = lockRule(adj, knobs, raw.length, softJoint);
  if (!lock.ok) errors.push(`Lock rule failed for ${lock.unlocked.length + lock.weak.length} piece(s).`);
  proof.ms = performance.now() - t0;
  progress('Done', 1);
  return { raw, pieces, name, joints: adj.joints, knobs, adj, lock, proof, errors, warnings };
}

/**
 * Joints shorter than minJoint × this may stay knobless when no unique knob fits, provided the
 * lock rule still holds without them.
 */
export const SOFT_JOINT_FACTOR = 1.5;

/** Failed joints that still need fixing: any long one, or all of them if the lock rule fails without them. */
function unresolved(r: { knobs: (Knob | null)[]; failed: Joint[] }, adj: Adjacency, n: number, softJoint: number): Joint[] {
  if (!r.failed.length) return [];
  if (r.failed.some((j) => j.length >= softJoint)) return r.failed;
  return lockRule(adj, r.knobs, n, softJoint).ok ? [] : r.failed;
}

export const ccw = (r: Pt[]): Shape => ({ outer: ringArea(r) < 0 ? [...r].reverse() : r, holes: [] });

/**
 * A small patch straddling the middle of the knob's base chord (±0.4 mm across, 80% of the neck
 * wide). It overlaps both the knob and the owner by real area, so the union never relies on
 * exactly shared edges (which Clipper may leave as two touching polygons).
 */
export function knobBridge(k: Knob): Pt[] {
  const P0 = k.outline[0],
    P1 = k.outline[k.outline.length - 1];
  const len = Math.hypot(P1.x - P0.x, P1.y - P0.y) || 1;
  const ux = (P1.x - P0.x) / len,
    uy = (P1.y - P0.y) / len;
  const cx = (P0.x + P1.x) / 2,
    cy = (P0.y + P1.y) / 2;
  const a = 0.4 * k.params.neck,
    d = 0.4;
  return [
    { x: cx - ux * a - uy * d, y: cy - uy * a + ux * d },
    { x: cx + ux * a - uy * d, y: cy + uy * a + ux * d },
    { x: cx + ux * a + uy * d, y: cy + uy * a - ux * d },
    { x: cx - ux * a + uy * d, y: cy - uy * a - ux * d },
  ];
}

/** Joints shorter than this are incidental straight contacts: no knob, no locking role. */
export function minJointLen(lim: KnobLimits): number {
  return Math.max(8, 2 * (lim.minNeck / 2 + 1.6) + 2 * lim.minWall);
}

function emptyProof(tau: number): ProofReport {
  return {
    ok: true,
    tau,
    knobs: 0,
    pairsChecked: 0,
    byInvariant: 0,
    byBnb: 0,
    chiralChecked: 0,
    jointPairs: 0,
    jointByInvariant: 0,
    evals: 0,
    redraws: 0,
    failures: [],
    ms: 0,
    rejects: { geometry: 0, collision: 0, chiral: 0, knob: 0, border: 0 },
    merges: 0,
    libraryPairs: 0,
    libraryChiral: 0,
    libraryTau: LIBRARY.tau,
  };
}


interface Accepted {
  k: Knob;
  sig: Sig;
  jsig: Sig;
}

function placeAllProved(
  adj: Adjacency,
  raw: Shape[],
  lim: KnobLimits,
  tau: { knob: number; border: number },
  base: Rng,
  attempt: number,
  progress: Progress,
): { knobs: (Knob | null)[]; failed: Joint[]; proof: ProofReport } {
  const rep = emptyProof(tau.border);
  rep.tauKnob = tau.knob;
  const stats = { evals: 0 };
  const knobs: (Knob | null)[] = adj.joints.map(() => null);
  const into: Pt[][][] = raw.map(() => []);
  const accepted: Accepted[] = [];
  const failed: Joint[] = [];
  const minJ = minJointLen(lim);
  const order = [...adj.joints].filter((j) => j.length >= minJ).sort((x, y) => x.length - y.length);
  const prof = { build: 0, coll: 0, sig: 0, chiral: 0, pair: 0, border: 0 };
  // Library knobs usable under the current limits, in a seeded random order.
  const lib = LIBRARY;
  const libOk = tau.knob <= lib.tau - 0.02;
  const pool: number[] = [];
  if (libOk)
    lib.knobs.forEach((k, i) => {
      if (k.neck >= lim.minNeck && k.stem >= lim.minWall + 0.3) pool.push(i);
    });
  const prng = base.fork(attempt * 13 + 1);
  for (let i = pool.length - 1; i > 0; i--) {
    const r = prng.int(i + 1);
    [pool[i], pool[r]] = [pool[r], pool[i]];
  }
  const used = new Set<number>();
  let tick = performance.now();

  /** Proves candidate k against all accepted knobs; returns false on the first unproved pair. */
  const certify = (k: Knob, sig: Sig): Sig | null => {
    // Tallies are committed only for accepted knobs, so the report counts the final certificate.
    const c = { chiral: 0, libChiral: 0, libPairs: 0, pairs: 0, inv: 0, bnb: 0, joint: 0, jointInv: 0 };
    // knob seat (1)+(2): library-exact pairs are certified by the library proof
    if (!(k.exact && k.lib !== undefined)) {
      c.chiral++;
      const t1 = performance.now();
      const chi = proveChiral(sig, tau.knob, stats).ok;
      prof.chiral += performance.now() - t1;
      if (!chi) {
        rep.rejects.chiral++;
        return null;
      }
    } else c.libChiral++;
    const others = [...accepted].sort((x, y) => invariantBound(sig, y.sig) - invariantBound(sig, x.sig));
    for (const o of others) {
      if (k.exact && k.lib !== undefined && o.k.exact && o.k.lib !== undefined) {
        c.libPairs++;
        continue;
      }
      const t1 = performance.now();
      const r = provePair(sig, o.sig, tau.knob, true, stats);
      prof.pair += performance.now() - t1;
      if (!r.ok) {
        rep.rejects.knob++;
        return null;
      }
      c.pairs++;
      if (r.method === 'invariant') c.inv++;
      else c.bnb++;
    }
    // border shape (3)
    const jsig = makeSig(k.curve, false);
    const t2 = performance.now();
    for (const o of accepted) {
      const r = provePair(jsig, o.jsig, tau.border, true, stats);
      if (!r.ok) {
        rep.rejects.border++;
        prof.border += performance.now() - t2;
        return null;
      }
      c.joint++;
      if (r.method === 'invariant') c.jointInv++;
    }
    prof.border += performance.now() - t2;
    rep.chiralChecked += c.chiral;
    rep.libraryChiral += c.libChiral;
    rep.libraryPairs += c.libPairs;
    rep.pairsChecked += c.pairs;
    rep.byInvariant += c.inv;
    rep.byBnb += c.bnb;
    rep.jointPairs += c.joint;
    rep.jointByInvariant += c.jointInv;
    return jsig;
  };

  const tryParams = (j: Joint, params: KnobParams, fixed: boolean, libIdx?: number): boolean => {
    let t0 = performance.now();
    const k = buildKnob(j, params, raw, lim, fixed);
    prof.build += performance.now() - t0;
    if (!k) {
      rep.rejects.geometry++;
      return false;
    }
    t0 = performance.now();
    const coll = into[k.receiver].some((o) => outlineDistance(k.outline, o) < lim.minWall);
    prof.coll += performance.now() - t0;
    if (coll) {
      rep.rejects.collision++;
      return false;
    }
    k.lib = libIdx;
    t0 = performance.now();
    const sig = makeSig(k.region, true);
    prof.sig += performance.now() - t0;
    const jsig = certify(k, sig);
    if (!jsig) return false;
    knobs[j.id] = k;
    into[k.receiver].push(k.outline);
    accepted.push({ k, sig, jsig });
    if (libIdx !== undefined) used.add(libIdx);
    return true;
  };

  order.forEach((j, idx) => {
    for (const kk in knobReject) delete knobReject[kk];
    const rng = base.fork(j.id * 31 + attempt * 7919);
    // 1. certified library shapes that fit this joint
    let tries = 0;
    for (const li of pool) {
      if (used.has(li) || tries >= 80) continue;
      const L = lib.knobs[li];
      const reach = Math.max(L.aL, L.aR) + Math.abs(L.lean) + lim.minWall + 0.3;
      if (reach > j.length / 2) continue;
      tries++;
      rep.redraws++;
      const params: KnobParams = { ...L, pos: rng.sign() * rng.range(0.03, 0.2), flipSide: rng.next() < 0.5 };
      if (tryParams(j, params, true, li)) break;
    }
    // 2. fallback: fresh random shapes, proved at run time
    for (let t = 0; !knobs[j.id] && t < 60; t++) {
      let params = drawParams(rng, lim, j.length);
      if (t > 25) params = shrinkParams(params, lim, Math.max(0.6, 1 - (t - 25) * 0.01));
      rep.redraws++;
      tryParams(j, params, false);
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
  rep.knobs = accepted.length;
  rep.libraryKnobs = accepted.filter((a) => a.k.exact && a.k.lib !== undefined).length;
  rep.timing = prof;
  rep.evals = stats.evals;
  rep.failures = failed.map((j) => ({ kind: 'knob' as const, i: j.id, j: j.id }));
  rep.ok = failed.length === 0;
  return { knobs, failed, proof: rep };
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
  for (const j of adj.joints)
    if (!knobs[j.id] && j.length >= minJoint) {
      if (!unlocked.includes(j.a)) weak.push(j.a);
    }
  return { ok: !unlocked.length && !weak.length, unlocked, weak: [...new Set(weak)], ground };
}
