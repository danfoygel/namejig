import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { defaultProject } from '../src/model';
import { ALGORITHMS, computeDesign, exportFiles } from '../src/pipeline';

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
