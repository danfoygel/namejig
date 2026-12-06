import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { defaultProject } from '../src/model';
import { ALGORITHMS, computeDesign, exportFiles } from '../src/pipeline';
import { betterScore, layoutScore, pieceBasis } from '../src/layouts';

const OUT = process.env.NAMEJIG_OUT;

describe('pipeline', () => {
  it('designs the default puzzle with proved uniqueness and lock', async () => {
    const p = defaultProject();
    const t = performance.now();
    const d = await computeDesign(p, (s, f) => void s && void f);
    const ms = performance.now() - t;
    console.log('ms', Math.round(ms), 'pieces', d.pieces.length, 'joints', d.pieceResult.jointCount);
    console.log('proof', JSON.stringify(d.pieceResult.proof));
    console.log('lock', JSON.stringify(d.pieceResult.lock));
    console.log('errors', d.errors, 'warnings', d.warnings);
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      for (const f of exportFiles(d, p)) writeFileSync(`${OUT}/${f.name}`, f.data);
    }
    expect(d.pieces.length).toBeGreaterThan(5);
    expect(d.errors).toEqual([]);
    expect(d.pieceResult.proof.ok).toBe(true);
    expect(d.pieceResult.lock.ok).toBe(true);
  });

  it('fast preview lays out several names with coloured pieces quickly', async () => {
    const p = defaultProject();
    p.names = [
      { text: 'Alexandria', pieceSize: 20 },
      { text: 'Bo', pieceSize: 30 },
      { text: 'Christopher', pieceSize: 18 },
    ];
    const t = performance.now();
    const d = await computeDesign(p, () => {}, { fast: true });
    const ms = performance.now() - t;
    // ~0.5 s on a laptop, ~1.1 s on a CI runner; the full layout path takes several seconds here.
    expect(ms).toBeLessThan(3000);
    expect(d.fast).toBe(true);
    expect(d.pieces.length).toBeGreaterThan(15);
    expect(d.colorConflicts).toEqual([]);
    expect(new Set(d.pieces.map((pc) => pc.color)).size).toBeGreaterThan(2);
    expect(d.nests).toEqual([]);
    // jigsaw knobs, just not proved unique
    expect(d.pieceResult.proof.knobs).toBeGreaterThan(0);
    expect(d.errors).toEqual([]);
  });

  it('fast preview puts knobs on most joints of a bold name', async () => {
    const d = await computeDesign(defaultProject(), () => {}, { fast: true });
    expect(d.pieceResult.proof.knobs).toBeGreaterThan(0.6 * d.pieceResult.jointCount);
  });

  for (const alg of ALGORITHMS)
    it(`certifies "Olivia" + "Max" with the ${alg} algorithm`, async () => {
      const p = defaultProject();
      p.names = [
        { text: 'Olivia', pieceSize: 23 },
        { text: 'Max', pieceSize: 28 },
      ];
      p.piecing.algorithm = alg;
      const d = await computeDesign(p, () => {});
      expect(d.errors).toEqual([]);
      expect(d.pieceResult.proof.ok).toBe(true);
      expect(d.pieceResult.lock.ok).toBe(true);
      // every piece is placed on some sheet
      const placed = d.nests.reduce((n, ns) => n + ns.result.placements.length, 0);
      expect(placed).toBe(Object.keys(d.partIndex).length);
      const files = exportFiles(d, p);
      expect(files.some((f) => f.name === 'assembly-map.svg')).toBe(true);
      for (const f of files) expect(f.data).not.toContain('NaN');
    });
});

describe('layouts', () => {
  it('builds one layout per run, and "Try again" can find a better one', async () => {
    const p = defaultProject();
    // found by search: this layout 1 leaves a joint without a unique knob, and layout 2 certifies
    p.names = [{ text: 'Dan', pieceSize: 23 }];
    p.piecing.algorithm = 'grid';
    p.piecing.seed = 3;
    const first = await computeDesign(p, () => {});
    expect(first.pieceResult.proof.variant).toBe(0);
    const s1 = layoutScore(first.pieceResult);
    expect(s1[0]).toBeGreaterThan(0);

    p.piecing.layout = 1;
    const second = await computeDesign(p, () => {});
    expect(second.pieceResult.proof.variant).toBe(1);
    const s2 = layoutScore(second.pieceResult);
    expect(s2).toEqual([0, 0]);
    expect(betterScore(s2, s1)).toBe(true);
    expect(betterScore(s1, s2)).toBe(false);
    expect(betterScore(s1, s1)).toBe(false);
  });

  it('ignores the layout number when deciding whether the pieces changed', () => {
    const a = defaultProject();
    const b = structuredClone(a);
    b.piecing.layout = 4;
    expect(pieceBasis(b)).toBe(pieceBasis(a));
    b.piecing.minNeck = 2.5;
    expect(pieceBasis(b)).not.toBe(pieceBasis(a));
  });
});
