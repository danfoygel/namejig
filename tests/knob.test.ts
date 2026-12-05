import { describe, expect, it } from 'vitest';
import { rect } from '../src/geom/clip';
import type { Pt } from '../src/geom/types';
import { extractJoints } from '../src/geom/piecing/joints';
import { buildKnob, drawParams } from '../src/geom/piecing/knobs';
import { libraryRegion, type KnobLibrary } from '../src/geom/piecing/library';
import { makeSig, provePair, proveChiral } from '../src/geom/proof';
import { Rng } from '../src/geom/rng';
import libraryJson from '../src/data/knobs.json';

const LIB = libraryJson as unknown as KnobLibrary;
const LIM = { minNeck: 3, minWall: 1.6, lockMargin: 1.2 };

const move = (pts: Pt[], th: number, dx: number, dy: number, flip = false): Pt[] =>
  pts.map((p) => {
    const x = flip ? -p.x : p.x;
    return { x: Math.cos(th) * x - Math.sin(th) * p.y + dx, y: Math.sin(th) * x + Math.cos(th) * p.y + dy };
  });

describe('knob placement', () => {
  it('places random knobs on straight joints of usable length', () => {
    for (const L of [14, 20, 30]) {
      const pieces = [rect(0, 0, 30, L), rect(30, 0, 30, L)];
      const adj = extractJoints(pieces, [rect(0, 0, 60, L)]);
      expect(adj.joints.length).toBe(1);
      const rng = new Rng(1);
      let ok = 0;
      for (let t = 0; t < 60; t++) if (buildKnob(adj.joints[0], drawParams(rng, LIM, L), pieces, LIM)) ok++;
      expect(ok).toBeGreaterThan(20);
    }
  });
});

describe('uniqueness proof soundness', () => {
  const shape = libraryRegion(LIB.knobs[0]);
  const stats = { evals: 0 };

  it('never proves a shape apart from a rotated, translated copy of itself', () => {
    const A = makeSig(shape, true);
    for (const [th, dx, dy] of [
      [0.3, 5, -2],
      [2.1, -40, 13],
      [-1.2, 0.5, 0.5],
    ]) {
      const B = makeSig(move(shape, th, dx, dy), true);
      expect(provePair(A, B, 0.5, false, stats).ok).toBe(false);
    }
  });

  it('never proves a shape apart from its flipped copy when flips are allowed', () => {
    const A = makeSig(shape, true);
    const B = makeSig(move(shape, 0.7, 3, 9, true), true);
    expect(provePair(A, B, 0.5, true, stats).ok).toBe(false);
  });

  it('rejects a mirror-symmetric knob as non-chiral', () => {
    const sym = { ...LIB.knobs[0], aL: 4, aR: 4, bT: 3.5, bB: 3, lean: 0, tilt: 0, dL: 0.5, dR: -0.5 };
    // dR = -dL mirrors the stem about the knob's axis
    const s = makeSig(libraryRegion(sym), true);
    expect(proveChiral(s, 0.5, stats).ok).toBe(false);
  });
});

describe('certified knob library', () => {
  it('matches its recorded size and tolerance', () => {
    expect(LIB.knobs.length).toBe(LIB.count);
    expect(LIB.pairs).toBe((LIB.count * (LIB.count - 1)) / 2);
    expect(LIB.tau).toBeGreaterThan(0.5);
  });

  it('re-proves a random sample of library pairs and self-flips', () => {
    const rng = new Rng(7);
    const stats = { evals: 0 };
    const sigs = new Map<number, ReturnType<typeof makeSig>>();
    const sig = (i: number) => {
      if (!sigs.has(i)) sigs.set(i, makeSig(libraryRegion(LIB.knobs[i]), true));
      return sigs.get(i)!;
    };
    for (let t = 0; t < 25; t++) {
      const i = rng.int(LIB.count);
      let j = rng.int(LIB.count - 1);
      if (j >= i) j++;
      expect(provePair(sig(i), sig(j), LIB.tau, true, stats).ok).toBe(true);
    }
    for (let t = 0; t < 8; t++) expect(proveChiral(sig(rng.int(LIB.count)), LIB.tau, stats).ok).toBe(true);
  });
});
