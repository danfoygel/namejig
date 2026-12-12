import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { defaultProject } from '../src/model';
import { ALGORITHMS, computeDesign, exportFiles } from '../src/pipeline';
import { betterScore, layoutScore, pieceBasis, stepBasis } from '../src/layouts';

const OUT = process.env.NAMEJIG_OUT;

describe('pipeline', () => {
  it('designs the default puzzle with proved uniqueness and lock', async () => {
    const p = defaultProject();
    const t = performance.now();
    const d = await computeDesign(p, (s, f) => void s && void f);
    const ms = performance.now() - t;
    console.log('ms', Math.round(ms), 'pieces', d.pieces.length, 'joints', d.pieceResult!.jointCount);
    console.log('proof', JSON.stringify(d.pieceResult!.proof));
    console.log('lock', JSON.stringify(d.pieceResult!.lock));
    console.log('errors', d.errors, 'warnings', d.warnings);
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      for (const f of exportFiles(d, p)) writeFileSync(`${OUT}/${f.name}`, f.data);
    }
    expect(d.pieces.length).toBeGreaterThan(5);
    expect(d.errors).toEqual([]);
    expect(d.pieceResult!.proof.ok).toBe(true);
    expect(d.pieceResult!.lock.ok).toBe(true);
  });

  it('step 1 lays out several names quickly, one colour per word and no pieces', async () => {
    const p = defaultProject();
    p.names = [{ text: 'Alexandria' }, { text: 'Bo' }, { text: 'Christopher' }];
    const t = performance.now();
    const d = await computeDesign(p, () => {}, { stage: 1, fast: true });
    // well under a second on a laptop; the exact welds take several seconds here
    expect(performance.now() - t).toBeLessThan(3000);
    expect(d.stage).toBe(1);
    expect(d.approx).toBe(true);
    expect(d.words.length).toBe(3);
    expect(new Set(d.words.map((w) => w.color)).size).toBe(3);
    expect(d.arrangementThumbs.length).toBe(5);
    expect(d.seg).toBeNull();
    expect(d.pieceResult).toBeNull();
    expect(d.pieces).toEqual([]);
    expect(d.nests).toEqual([]);
  });

  it('colours each word of a name on its own in step 1', async () => {
    const p = defaultProject();
    p.names = [{ text: 'Ann Lee' }];
    const d = await computeDesign(p, () => {}, { stage: 1, fast: true });
    expect(d.words.map((w) => w.word)).toEqual([0, 1]);
    expect(d.words[0].color).not.toBe(d.words[1].color);
  });

  it('step 2 cuts the names into pieces without connectors, and step 3 starts from them', async () => {
    const p = defaultProject();
    const two = await computeDesign(p, () => {}, { stage: 2 });
    expect(two.approx).toBe(false);
    expect(two.seg!.pieces.length).toBeGreaterThan(5);
    expect(two.seg!.jointCount).toBeGreaterThan(0);
    expect(two.algorithmThumbs.length).toBe(ALGORITHMS.length);
    expect(two.pieceResult).toBeNull();
    expect(() => exportFiles(two, p)).toThrow();
    const three = await computeDesign(p, () => {}, { stage: 3 });
    expect(three.pieceResult!.premerge).toEqual(two.seg!.pieces.map((pc) => pc.shape));
    expect(three.pieces.length).toBeLessThanOrEqual(two.seg!.pieces.length);
    expect(three.nests).toEqual([]);
    // colouring is step 4's: no colours before it
    expect(two.seg!.pieces.every((pc) => pc.color === '')).toBe(true);
    expect(three.pieces.every((pc) => pc.color === '')).toBe(true);
    expect(three.minColors).toBeNull();
    expect(() => exportFiles(three, p)).toThrow();
  });

  it('step 4 colours the step-3 pieces so touching pieces differ, and nests nothing', async () => {
    const p = defaultProject();
    const three = await computeDesign(p, () => {}, { stage: 3 });
    const four = await computeDesign(p, () => {}, { stage: 4 });
    expect(four.pieces.map((pc) => pc.shape)).toEqual(three.pieces.map((pc) => pc.shape));
    expect(four.pieces.every((pc) => pc.color !== '')).toBe(true);
    expect(four.colorConflicts).toEqual([]);
    expect(four.minColors!.k).toBeGreaterThan(1);
    expect(four.nests).toEqual([]);
    expect(() => exportFiles(four, p)).toThrow();
    // a re-colour keeps the pieces, and step 5 nests them
    p.colors.seed = 7;
    const again = await computeDesign(p, () => {}, { stage: 4 });
    expect(again.pieces.map((pc) => pc.shape)).toEqual(four.pieces.map((pc) => pc.shape));
    const five = await computeDesign(p, () => {}, { stage: 5 });
    expect(five.nests.length).toBeGreaterThan(0);
  });

  it('step 4 colours each name only from the colours ticked for it', async () => {
    const p = defaultProject();
    p.names = [{ text: 'Olivia' }, { text: '' }, { text: 'Max' }];
    p.colors.off = [['red', 'orange', 'yellow'], [], ['green', 'blue', 'purple']];
    const d = await computeDesign(p, () => {}, { stage: 4 });
    const olivia = d.pieces.filter((pc) => pc.name === 0).map((pc) => pc.color);
    const max = d.pieces.filter((pc) => pc.name === 1).map((pc) => pc.color);
    expect(olivia.length).toBeGreaterThan(0);
    expect(max.length).toBeGreaterThan(0);
    expect(olivia.every((c) => ['green', 'blue', 'purple'].includes(c))).toBe(true);
    expect(max.every((c) => ['red', 'orange', 'yellow'].includes(c))).toBe(true);
    // step 1 colours the words from their own name's colours too
    expect(d.words.every((w) => (w.name === 0 ? ['green', 'blue', 'purple'] : ['red', 'orange', 'yellow']).includes(w.color))).toBe(true);
    // a name with no colour ticked is an error
    p.colors.off[2] = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
    const none = await computeDesign(p, () => {}, { stage: 1 });
    expect(none.errors.some((e) => e.includes('Max'))).toBe(true);
  });

  it('merges pieces by hand in step 2, only on the cut the merges were made on', async () => {
    const p = defaultProject();
    const cut = await computeDesign(p, () => {}, { stage: 2 });
    const seg = cut.seg!;
    const a = 0;
    const b = seg.neighbors[0][0];
    p.piecing.merges = [
      [a, b],
      [a, a], // the same piece: ignored
    ];
    p.piecing.mergeKey = seg.key;
    const merged = await computeDesign(p, () => {}, { stage: 2 });
    expect(merged.seg!.merged).toBe(1);
    expect(merged.seg!.pieces.length).toBe(seg.pieces.length - 1);
    expect(merged.seg!.members.find((g) => g.length > 1)!.sort()).toEqual([a, b].sort());
    expect(merged.seg!.seams.length).toBe(2);
    // step 3 starts from the merged pieces
    const three = await computeDesign(p, () => {}, { stage: 3 });
    expect(three.pieceResult!.premerge.length).toBe(seg.pieces.length - 1);
    // another cut: the merges no longer apply
    p.piecing.seed = 2;
    const other = await computeDesign(p, () => {}, { stage: 2 });
    expect(other.seg!.merged).toBe(0);
    expect(other.seg!.key).not.toBe(seg.key);
  });

  it('puts each gap between letters on the cut list, cut from the L2 stock', async () => {
    const p = defaultProject();
    p.names = [{ text: 'Peggy Lee' }];
    const d = await computeDesign(p, () => {});
    expect(d.gaps.length).toBeGreaterThan(0);
    const gapIds = d.gaps.map((_, i) => `G${i + 1}`);
    for (const id of gapIds) expect(d.partIndex[id]).toMatchObject({ role: 'gap', label: `Gap ${id.slice(1)}` });
    const l2 = d.nests.find((n) => n.stockId === p.materials.assign.L2)!;
    const placed = l2.result.placements.map((pl) => pl.id);
    for (const id of gapIds) expect(placed).toContain(id);
  });

  for (const alg of ALGORITHMS)
    it(`certifies "Olivia" + "Max" with the ${alg} algorithm`, async () => {
      const p = defaultProject();
      p.names = [{ text: 'Olivia' }, { text: 'Max' }];
      p.piecing.algorithm = alg;
      const d = await computeDesign(p, () => {});
      expect(d.errors).toEqual([]);
      expect(d.pieceResult!.proof.ok).toBe(true);
      expect(d.pieceResult!.lock.ok).toBe(true);
      // every piece is placed on some sheet
      const placed = d.nests.reduce((n, ns) => n + ns.result.placements.length, 0);
      expect(placed).toBe(Object.keys(d.partIndex).length);
      const files = exportFiles(d, p);
      expect(files.some((f) => f.name === 'assembly-map.svg')).toBe(true);
      for (const f of files) expect(f.data).not.toContain('NaN');
    });
});

describe('layouts', () => {
  it('builds one connector attempt per run on the same pieces, and "Try again" can find a better one', async () => {
    const p = defaultProject();
    // found by search: attempt 1 leaves a joint without a unique knob, and attempt 2 certifies
    p.names = [{ text: 'Bo' }];
    p.piecing.pieceSize = 20;
    p.piecing.algorithm = 'grid';
    p.piecing.seed = 5;
    const first = await computeDesign(p, () => {});
    expect(first.pieceResult!.proof.variant).toBe(0);
    const s1 = layoutScore(first.pieceResult!);
    expect(s1[0]).toBeGreaterThan(0);

    p.piecing.layout = 1;
    const second = await computeDesign(p, () => {});
    expect(second.pieceResult!.proof.variant).toBe(1);
    const s2 = layoutScore(second.pieceResult!);
    expect(s2).toEqual([0, 0]);
    // a new attempt redraws the connectors, never the step-2 pieces
    expect(second.pieceResult!.premerge).toEqual(first.pieceResult!.premerge);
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

  it("tells which step a change belongs to", () => {
    const a = defaultProject();
    const b = structuredClone(a);
    b.piecing.pieceSize += 5;
    expect(stepBasis(b, 1)).toBe(stepBasis(a, 1));
    expect(stepBasis(b, 2)).not.toBe(stepBasis(a, 2));
    const c = structuredClone(a);
    c.proof.tau = 0.3;
    expect(stepBasis(c, 2)).toBe(stepBasis(a, 2));
    expect(stepBasis(c, 3)).not.toBe(stepBasis(a, 3));
    const e = structuredClone(a);
    e.font.id = 'other';
    expect(stepBasis(e, 1)).not.toBe(stepBasis(a, 1));
    // where the user is, and frame settings, are no step's decision
    e.ui.step = 3;
    e.frame.tongue.count = 4;
    expect(stepBasis(e, 3)).toBe(stepBasis({ ...a, font: e.font }, 3));
    // colours are step 4's decision
    const f = structuredClone(a);
    f.colors.seed = 9;
    expect(stepBasis(f, 3)).toBe(stepBasis(a, 3));
    expect(stepBasis(f, 4)).not.toBe(stepBasis(a, 4));
    const g = structuredClone(a);
    g.materials.stock.find((s) => s.forPieces)!.forPieces = false;
    expect(stepBasis(g, 4)).not.toBe(stepBasis(a, 4));
    g.materials.stock[0].qty += 3; // sheet counts are step 5's
    expect(stepBasis(g, 4)).toBe(stepBasis({ ...g, materials: { ...g.materials, stock: a.materials.stock.map((s, i) => ({ ...s, forPieces: g.materials.stock[i].forPieces })) } }, 4));
  });
});
