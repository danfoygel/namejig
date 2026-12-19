import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { defaultProject } from '../src/model';
import { ALGORITHMS, computeDesign, exportFiles } from '../src/pipeline';
import { betterScore, layoutScore, pieceBasis, stepBasis } from '../src/layouts';
import ClipperLib from 'clipper-lib';
import { difference, fromIPath, intersect, rect, SCALE, shapeArea, shapesArea, shapesBBox, toIPath, transformShapes, union } from '../src/geom/clip';
import { applyPlacement } from '../src/geom/nest';
import type { Pt } from '../src/geom/types';

/** Open lines grown to bands `w` wide (a stand-in for the laser's kerf). */
function offsetLines(lines: Pt[][], w: number) {
  const co = new ClipperLib.ClipperOffset(2, 10);
  for (const l of lines) co.AddPath(toIPath(l), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
  const out: ClipperLib.Paths = [];
  co.Execute(out, (w / 2) * SCALE);
  return union(out.map((r) => ({ outer: fromIPath(r), holes: [] })));
}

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

  it('engraves bottom text in the strip below the body, between the tongues, mirrored to read from the back', async () => {
    const p = defaultProject();
    p.engrave = [{ text: 'L', size: 8, where: 'bottom' }];
    const d = await computeDesign(p, () => {}, { stage: 1, fast: true });
    const eng = d.partIndex['L3'].engrave;
    expect(eng.length).toBeGreaterThan(0);
    expect(d.text).toEqual(eng);
    const b = shapesBBox(eng);
    // in the overrun strip, centred
    expect(b.minY).toBeGreaterThan(d.H);
    expect(b.maxY).toBeLessThan(d.frame.cover.y + d.frame.cover.h);
    expect((b.minX + b.maxX) / 2).toBeCloseTo(d.W / 2, 0);
    // L3 is cut front face up and the text read from the back: an "L" has its stem on the right
    const mid = (b.minX + b.maxX) / 2;
    const half = (x0: number, x1: number) => shapesArea(intersect(eng, [rect(x0, b.minY, x1 - x0, b.maxY - b.minY)]));
    expect(half(mid, b.maxX)).toBeGreaterThan(half(b.minX, mid));
    expect(d.warnings.join(' ')).not.toMatch(/engraving/);
    // a tongue in the middle of the strip runs into it
    p.frame.tongue.count = 3;
    const three = await computeDesign(p, () => {}, { stage: 1, fast: true });
    expect(three.warnings.join(' ')).toMatch(/runs into a spring tongue/);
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

  it('cuts each glued-on clear part from a sheet taped as it needs, the gap parts in L2\'s pocket', async () => {
    const p = defaultProject();
    p.names = [{ text: 'Peggy Lee' }];
    const d = await computeDesign(p, () => {});
    const on = (sid: string) => (d.nests.find((n) => n.stockId === sid)?.result.placements.map((pl) => pl.id) ?? []).sort();
    // L2 (stuck to L1) and the gap parts on 467MP one side; 3b (stuck to L3 and 3c) on 468MP both
    // sides; L1, L3 and 3c plain
    expect(on('clear-467')).toEqual(['L2', ...d.gaps.flatMap((g, i) => (g.inPocket ? [] : [`G${i + 1}`]))].sort());
    expect(on('clear-468')).toEqual(['s3b-left', 's3b-right', 's3b-top']);
    expect(on('clear')).toEqual(['L1', 'L3', 's3c-left', 's3c-right', 's3c-top']);
    expect(d.warnings.filter((w) => /tape|stick|bind/i.test(w))).toEqual([]);
    // the cut list marks the taped sheets, one side and both
    const files = exportFiles(d, p);
    expect(files.map((f) => f.name).filter((n) => n.startsWith('sheet-')).sort()).toEqual(
      expect.arrayContaining([expect.stringMatching(/-clear-3mm-467mp-one-side\.svg$/), expect.stringMatching(/-clear-3mm-468mp-both-sides\.svg$/), expect.stringMatching(/-clear-3mm\.svg$/)]),
    );
    const list = files.find((f) => f.name === 'cut-list.txt')!.data;
    expect(list).toContain('TRANSFER TAPE ON ONE SIDE: laminate 467MP');
    expect(list).toContain('TRANSFER TAPE ON BOTH SIDES: laminate 468MP');
    expect(list).toContain('[ok] L2 frame ≤ 3b strips + 0.26 mm');
    // the gap parts, counters included, come out of L2's own pocket scrap on that sheet
    expect(d.gaps.filter((g) => g.inLetter).length).toBeGreaterThan(0);
    const inner = d.partIndex.L2.inner!;
    d.gaps.forEach((g, i) => {
      if (!g.inPocket) return;
      expect(d.partIndex[`G${i + 1}`].within).toBe('L2');
      expect(inner.gaps).toContainEqual(g.shape);
    });
  });

  it('warns when a glue line has no tape, when tape is left bare on 3c\'s lip, and when the slot is too shallow', async () => {
    const p = defaultProject();
    p.names = [{ text: 'Bo' }];
    // the old way: 3b and 3c both on the one-sided sheet
    p.materials.assign.s3b = 'clear-467';
    p.materials.assign.s3c = 'clear-467';
    const d = await computeDesign(p, () => {});
    expect(d.warnings.join(' ')).toMatch(/3c strips' tape is left bare on their lip/);
    // 3b taped one side and 3c plain: nothing holds 3c
    p.materials.assign.s3c = 'clear';
    const e = await computeDesign(p, () => {});
    expect(e.warnings.join(' ')).toMatch(/Nothing sticks the 3c strips to 3b/);
    // 3b on its two-sided sheet but thinner than L2 by more than the tape
    p.materials.assign.s3b = 'clear-468';
    p.materials.stock.find((s) => s.id === 'clear-468')!.thickness = 2.7;
    const f = await computeDesign(p, () => {});
    expect(f.warnings.join(' ')).toMatch(/L2 \(3 mm\) is thicker than the cover's slot \(3b 2\.7 mm \+ tape 0\.26 mm = 2\.96 mm\)/);
  });

  it('puts every gap part on its own sheet when it is not L2\'s', async () => {
    const p = defaultProject();
    p.names = [{ text: 'Peggy Lee' }];
    p.materials.assign.L2 = 'clear';
    const d = await computeDesign(p, () => {});
    expect(d.gaps.length).toBeGreaterThan(0);
    // the counters are gap parts too ('Peggy Lee' has e, g, P counters)
    expect(d.gaps.filter((g) => g.inLetter).length).toBeGreaterThan(0);
    const gapIds = d.gaps.map((_, i) => `G${i + 1}`);
    for (const id of gapIds) expect(d.partIndex[id]).toMatchObject({ role: 'gap', label: `Gap ${id.slice(1)}` });
    const placedOn = (sid: string) => d.nests.find((n) => n.stockId === sid)?.result.placements.map((pl) => pl.id) ?? [];
    expect(placedOn('clear-467').sort()).toEqual([...gapIds].sort());
    for (const id of gapIds) expect(d.partIndex[id].within).toBeUndefined();
    // nothing else is on the adhesive sheet, and no gap part on the plain clear one
    expect(placedOn('clear').filter((id) => id.startsWith('G'))).toEqual([]);
    // the name's holes are still cut out of L2's pocket scrap, so it comes away shaped like the letters
    const inner = d.partIndex.L2.inner!;
    for (const g of d.gaps.filter((g) => g.inPocket)) expect(inner.gaps).toContainEqual(g.shape);
  });

  it("puts L3's tongue slots and mounting holes on the red inside-cut layer, its outline on black", async () => {
    const p = defaultProject();
    const d = await computeDesign(p, () => {});
    const files = exportFiles(d, p).filter((f) => f.name.startsWith('sheet-'));
    // the sheet L3 is nested on, in the same order exportFiles numbers them
    const sheets = d.nests.flatMap((ns) => ns.result.sheets.map((_, si) => ns.result.placements.filter((pl) => pl.sheet === si).map((pl) => pl.id)));
    const svg = files[sheets.findIndex((ids) => ids.includes('L3'))].data;
    const group = (id: string) => svg.match(new RegExp(`id="${id}"><path fill="none" stroke="([^"]+)" stroke-width="[^"]+" d="([^"]*)"`));
    const inner = group('cut-inner')!,
      outer = group('cut-outer')!;
    expect(inner[1]).toBe('#FF0000');
    expect(outer[1]).toBe('#000000');
    // every hole in L3 (tongue slots, mounting holes) is a closed ring on the inner layer
    const holes = d.partIndex.L3.region.reduce((n, s) => n + s.holes.length, 0);
    expect(holes).toBeGreaterThanOrEqual(p.frame.tongue.count);
    expect((inner[2].match(/Z/g) ?? []).length).toBeGreaterThanOrEqual(holes);
  });

  it("cuts the gap parts in place from L2's pocket scrap when they share L2's stock", async () => {
    const p = defaultProject();
    p.names = [{ text: 'Peggy Lee' }];
    for (const r of ['L2', 's3b', 's3c', 'gap'] as const) p.materials.assign[r] = 'clear';
    const d = await computeDesign(p, () => {});
    const gapIds = d.gaps.map((_, i) => `G${i + 1}`);
    const l2 = d.nests.find((n) => n.stockId === p.materials.assign.L2)!;
    const placed = l2.result.placements.map((pl) => pl.id);
    // a hole of the name is cut in place, from the scrap of L2's pocket; the rest on their own
    const inner = d.partIndex.L2.inner!;
    d.gaps.forEach((g, i) => {
      if (g.inPocket) {
        expect(d.partIndex[gapIds[i]].within).toBe('L2');
        expect(inner.gaps).toContainEqual(g.shape);
        expect(placed).not.toContain(gapIds[i]);
      } else expect(placed).toContain(gapIds[i]);
    });
    expect(d.nests.some((n) => n.stockId === 'clear-467')).toBe(false);
    const sheet = exportFiles(d, p).find((f) => f.name.startsWith('sheet-01'))!;
    expect(sheet.data).toContain('id="cut-inner"');
    // inside cuts on their own layer colour, so they can be cut before the outlines
    expect(sheet.data).toMatch(/id="cut-inner"><path fill="none" stroke="#FF0000"/);
    expect(sheet.data).toMatch(/id="cut-outer"><path fill="none" stroke="#000000"/);
  });

  it("cuts L2's pocket scrap into one piece per name", async () => {
    const p = defaultProject();
    p.names = [{ text: 'Kevin' }, { text: 'Megan' }, { text: 'Theo' }];
    p.piecing.algorithm = 'grid';
    p.piecing.pieceSize = 30;
    const d = await computeDesign(p, () => {});
    const L2 = d.partIndex.L2;
    const { gaps, seams } = L2.inner!;
    expect(seams.length).toBeGreaterThan(0);
    // the scrap as cut: what L2 takes out of its blank, less the islands, split along the seams
    const o = p.frame.overhang;
    const blank = rect(-o, 0, d.W + 2 * o, d.H);
    const scrap = difference([blank], [...L2.region, ...gaps]);
    const kerf = offsetLines(seams, 0.05);
    const bits = difference(scrap, kerf).filter((s) => shapeArea(s) > 1);
    // each piece of scrap belongs to one name, and every name has some
    const names = [...new Set(d.sil.words.map((w) => w.name))].map((n) => d.sil.words.filter((w) => w.name === n).flatMap((w) => w.shapes));
    const owners = bits.map((b) => names.map((r, i) => (shapesArea(intersect([b], r)) > 0.5 ? i : -1)).filter((i) => i >= 0));
    for (const own of owners) expect(own.length).toBeLessThanOrEqual(1);
    expect(new Set(owners.flat()).size).toBe(names.length);
    // nothing else is nested into the pocket, so the scrap stays whole
    const l2nest = d.nests.find((n) => n.stockId === p.materials.assign.L2)!.result;
    const at = l2nest.placements.find((pl) => pl.id === 'L2')!;
    const pocket = transformShapes(scrap, (q) => applyPlacement(q, at));
    for (const pl of l2nest.placements) {
      if (pl.id === 'L2' || pl.sheet !== at.sheet) continue;
      const part = transformShapes(d.partIndex[pl.id].region, (q) => applyPlacement(q, pl));
      expect(shapesArea(intersect(part, pocket))).toBeLessThan(1e-3);
    }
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
      const inPlace = Object.values(d.partIndex).filter((pt) => pt.within).length;
      expect(placed).toBe(Object.keys(d.partIndex).length - inPlace);
      const files = exportFiles(d, p);
      expect(files.some((f) => f.name === 'assembly-map.svg')).toBe(true);
      for (const f of files) expect(f.data).not.toContain('NaN');
    });
});

describe('layouts', () => {
  it('builds one connector attempt per run on the same pieces, and "Try again" can find a better one', async () => {
    const p = defaultProject();
    // found by search (with sharp corners): attempt 1 leaves a joint without a unique knob, and attempt 2 certifies
    p.frame.cornerRadius = 0;
    p.names = [{ text: 'Bo' }];
    p.piecing.pieceSize = 20;
    p.piecing.algorithm = 'grid';
    p.piecing.seed = 3;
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
    // the knobs' min neck is step 3's, step 1's min neck sets the welds
    const k = structuredClone(a);
    k.piecing.knobNeck = 2.5;
    expect(stepBasis(k, 2)).toBe(stepBasis(a, 2));
    expect(stepBasis(k, 3)).not.toBe(stepBasis(a, 3));
    const n = structuredClone(a);
    n.piecing.minNeck = 2.5;
    expect(stepBasis(n, 1)).not.toBe(stepBasis(a, 1));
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
