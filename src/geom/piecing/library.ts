// A library of knob shapes proved pairwise distinct (all rigid motions incl. reflection) and chiral,
// generated once by `npm run knob-library` and shipped as src/data/knobs.json with its certificate.
import type { Pt } from '../types';
import { Rng } from '../rng';
import { invariantBound, makeSig, proveChiral, provePair, type Sig } from '../proof';
import { drawParams, knobWidths, localOutline, type KnobParams } from './knobs';

export interface KnobLibrary {
  tau: number;
  count: number;
  pairs: number;
  byInvariant: number;
  byBnb: number;
  generatedAt: string;
  /** shape params only (pos/flipSide are placement choices) */
  knobs: Omit<KnobParams, 'pos' | 'flipSide'>[];
}

export function libraryRegion(k: Omit<KnobParams, 'pos' | 'flipSide'>): Pt[] {
  const full = { ...k, pos: 0, flipSide: false };
  return localOutline(full, k.neck / 2 + 2 * k.fillet);
}

export function generateLibrary(target: number, tau: number, seed: number, maxDraws: number, log: (s: string) => void): KnobLibrary {
  const rng = new Rng(seed);
  const acc: { p: Omit<KnobParams, 'pos' | 'flipSide'>; sig: Sig }[] = [];
  const stats = { evals: 0 };
  let pairs = 0,
    byInv = 0,
    byBnb = 0;
  for (let d = 0; d < maxDraws && acc.length < target; d++) {
    // sample across sizes: joint length 11..30 mm, min neck 3, min wall 1.6
    const L = rng.range(11, 30);
    const full = drawParams(rng, { minNeck: 3, minWall: 1.6, lockMargin: 1.2 }, L);
    const { pos: _pos, flipSide: _f, ...p } = full;
    const outline = libraryRegion(p);
    const w = knobWidths(outline);
    if (w.neck < 3 || w.head - w.neck < 1.2) continue;
    const sig = makeSig(outline, true);
    if (!proveChiral(sig, tau, stats).ok) continue;
    let ok = true;
    let pi = 0,
      pb = 0;
    const others = [...acc].sort((x, y) => invariantBound(sig, y.sig) - invariantBound(sig, x.sig));
    for (const o of others) {
      const r = provePair(sig, o.sig, tau, true, stats);
      if (!r.ok) {
        ok = false;
        break;
      }
      if (r.method === 'invariant') pi++;
      else pb++;
    }
    if (!ok) continue;
    pairs += pi + pb;
    byInv += pi;
    byBnb += pb;
    acc.push({ p, sig });
    if (acc.length % 25 === 0) log(`${acc.length} knobs after ${d + 1} draws`);
  }
  return {
    tau,
    count: acc.length,
    pairs,
    byInvariant: byInv,
    byBnb,
    generatedAt: new Date().toISOString(),
    knobs: acc.map((a) => roundParams(a.p)),
  };
}

function roundParams<T extends Record<string, number>>(p: T): T {
  const o: Record<string, number> = {};
  for (const [k, v] of Object.entries(p)) o[k] = v;
  return o as T;
}
