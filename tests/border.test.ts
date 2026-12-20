import { describe, expect, it } from 'vitest';
import { defaultProject, syncAdhesiveSheets } from '../src/model';
import { computeDesign, TEXT_CLEAR } from '../src/pipeline';
import { shapeArea, shapesArea, shapesBBox, intersect, rect, pointInShape, distToShapeBoundary } from '../src/geom/clip';

describe('L4 border', () => {
  const project = () => {
    const p = defaultProject();
    p.border.on = true;
    p.border.color = 'purple';
    return p;
  };

  it('cuts a band flush with the cover into knobbed pieces of the border colour, with the hanging holes through it', async () => {
    const p = project();
    // its own piece length, apart from the names' piece size
    p.border.pieceSize = 0.6 * 25.4;
    const d = await computeDesign(p, () => {});
    expect(d.errors).toEqual([]);
    expect(d.border).not.toBeNull();
    const c = d.frame.cover;
    const band = d.pieces.filter((pc) => pc.border);
    const names = d.pieces.filter((pc) => !pc.border);
    expect(names.length).toBeGreaterThan(0);
    // the border's pieces come last, all in its colour
    expect(d.pieces.findIndex((pc) => pc.border)).toBe(names.length);
    expect(new Set(band.map((pc) => pc.color))).toEqual(new Set(['purple']));
    expect(names.some((pc) => pc.color === 'purple')).toBe(false);
    // step 2's side pieces are b deep and about the piece size long (the corners are b squares or Ls)
    const b = p.border.width;
    const size = p.border.pieceSize;
    const cut = d.seg!.pieces.filter((pc) => pc.border).map((pc) => shapesBBox([pc.shape]));
    expect(cut.length).toBe(band.length);
    const sides = cut.filter((bx) => {
      const inX = bx.minX > c.x + 0.5 && bx.maxX < c.x + c.w - 0.5, inY = bx.minY > c.y + 0.5 && bx.maxY < c.y + c.h - 0.5;
      return inX || inY;
    });
    expect(sides.length).toBe(cut.length - 4);
    // depth across the band, length along it (a top or bottom piece runs along x)
    const dims = sides.map((bx) => {
      const w = bx.maxX - bx.minX, h = bx.maxY - bx.minY;
      const tb = bx.minY < c.y + 0.5 || bx.maxY > c.y + c.h - 0.5;
      return tb ? { depth: h, len: w } : { depth: w, len: h };
    });
    for (const x of dims) expect(x.depth).toBeCloseTo(b, 1);
    const lens = dims.map((x) => x.len).sort((u, v) => u - v);
    const median = lens[lens.length >> 1];
    expect(median).toBeGreaterThan(size * 0.85);
    expect(median).toBeLessThan(size * 1.15);
    expect(lens[0]).toBeGreaterThan(size * 0.5);
    expect(lens[lens.length - 1]).toBeLessThan(size * 1.6);
    // they tile the band: flush with the cover outside, the window inside, less the two hanging holes
    const bb = shapesBBox(band.map((pc) => pc.shape));
    expect(bb.minX).toBeCloseTo(c.x, 1);
    expect(bb.minY).toBeCloseTo(c.y, 1);
    expect(bb.maxX).toBeCloseTo(c.x + c.w, 1);
    expect(bb.maxY).toBeCloseTo(c.y + c.h, 1);
    const holes = Math.PI * (p.frame.holes.dia / 2) ** 2 * 2;
    const area = band.reduce((a, pc) => a + shapeArea(pc.shape), 0);
    expect(area).toBeCloseTo(c.w * c.h - (c.w - 2 * b) * (c.h - 2 * b) - holes, -1);
    // each hanging hole is inside one piece
    for (const h of d.frame.holes) {
      const hit = band.filter((pc) => shapesArea(intersect([pc.shape], [rect(h.x - 0.5, h.y - 0.5, 1, 1)])) > 0);
      expect(hit).toEqual([]);
      const near = band.filter((pc) => shapesArea(intersect([pc.shape], [rect(h.x - 3, h.y - 3, 6, 6)])) > 0);
      expect(near.length).toBe(1);
      expect(near[0].shape.holes.length).toBe(1);
    }
    // proved and knobbed
    const r = d.pieceResult!;
    expect(r.border!.pieces).toBe(band.length);
    expect(r.border!.knobs).toBeGreaterThan(band.length * 0.6);
    expect(r.proof.ok).toBe(true);
    // on the cut list: with no adhesive purple sheet, on the purple sheets
    const purple = d.nests.find((x) => x.stockId === 'purple')!;
    expect(purple.result.placements.length).toBe(band.length);
    expect(d.partIndex[`P${names.length + 1}`].label).toMatch(/Border/);
    // the border pieces' outlines are engraved on L3: a 0.4 mm line along every cut and the window's
    // edge (on its front face, under the pieces), stopping short of the cover's own cut edge. They are
    // glue lines, on a layer of their own, apart from the (here empty) text
    expect(d.partIndex['L3'].engrave).toEqual([]);
    const lines = d.partIndex['L3'].glue!;
    const lineArea = shapesArea(lines);
    const window = 2 * (c.w - 2 * b + c.h - 2 * b);
    const cuts = r.border!.joints * b;
    expect(lineArea).toBeGreaterThan(0.4 * (window + cuts));
    expect(lineArea).toBeLessThan(0.4 * (window + 2 * cuts));
    const lb = shapesBBox(lines);
    expect(lb.minX).toBeGreaterThan(c.x);
    expect(lb.maxX).toBeLessThan(c.x + c.w);
    // and the default design (no border) engraves nothing on L3
    const plain = await computeDesign(defaultProject(), () => {}, { stage: 3 });
    expect(plain.partIndex['L3'].engrave).toEqual([]);
    expect(plain.partIndex['L3'].glue ?? []).toEqual([]);
  }, 120_000);

  it('keeps its glue lines clear of the bottom text, in a colour of their own', async () => {
    const p = project();
    p.engrave = [{ text: 'June 2026', size: 6, where: 'bottom' }];
    const d = await computeDesign(p, () => {}, { stage: 3 });
    expect(d.errors).toEqual([]);
    const L3 = d.partIndex['L3'];
    const glue = L3.glue!;
    expect(glue.length).toBeGreaterThan(0);
    // the text stays on the text layer, alone
    expect(L3.engrave).toEqual(d.text);
    // no glue line comes within TEXT_CLEAR of the box round the text (less the line's half width)
    const t = shapesBBox(d.text);
    const m = TEXT_CLEAR - 0.25;
    const zone = rect(t.minX - m, t.minY - m, t.maxX - t.minX + 2 * m, t.maxY - t.minY + 2 * m);
    expect(shapesArea(intersect(glue, [zone]))).toBe(0);
    // no piece's outline is cut short: a piece clear of the text has all of it (but near L3's own cut
    // edges, where the lines stop); one near the text has none of its own
    const l3 = L3.region[0];
    const near = (s: { outer: { x: number; y: number }[] }) => shapesArea(intersect([{ outer: s.outer, holes: [] }], [rect(t.minX - TEXT_CLEAR, t.minY - TEXT_CLEAR, t.maxX - t.minX + 2 * TEXT_CLEAR, t.maxY - t.minY + 2 * TEXT_CLEAR)])) > 1e-6;
    const band = d.pieces.filter((pc) => pc.border);
    const cleared = band.filter((pc) => near(pc.shape));
    expect(cleared.length).toBeGreaterThan(0);
    for (const pc of band.filter((x) => !near(x.shape))) {
      const pts = pc.shape.outer.filter((q) => pointInShape(q, l3) && distToShapeBoundary(q, l3) > 1.5);
      expect(pts.length).toBeGreaterThan(0);
      expect(pts.filter((q) => !glue.some((g) => pointInShape(q, g)))).toEqual([]);
    }
  }, 120_000);

  it('cuts its pieces from the adhesive version of its colour', async () => {
    const p = project();
    syncAdhesiveSheets(p);
    const d = await computeDesign(p, () => {});
    const band = d.pieces.filter((pc) => pc.border);
    expect(new Set(band.map((pc) => pc.color))).toEqual(new Set(['purple']));
    const on = (sid: string) => d.nests.find((x) => x.stockId === sid)?.result.placements.length ?? 0;
    expect(on('purple-adhesive')).toBe(band.length);
    expect(on('purple')).toBe(0);
  }, 120_000);

  it('keeps its colour off the names unless they have no other, and warns when it hides the name', async () => {
    const p = project();
    p.border.width = 30;
    const d = await computeDesign(p, () => {}, { stage: 4 });
    expect(d.warnings.some((w) => w.includes('hides part of the name'))).toBe(true);
    expect(d.warnings.some((w) => w.includes('also used by pieces of the names'))).toBe(false);
    // a name with only the border's colour ticked wears it, and is warned about
    p.border.width = 25.4;
    p.colors.off = [p.materials.stock.filter((s) => s.forPieces && s.id !== 'purple').map((s) => s.id)];
    const one = await computeDesign(p, () => {}, { stage: 4 });
    expect(one.pieces.filter((pc) => !pc.border).every((pc) => pc.color === 'purple')).toBe(true);
    expect(one.warnings.some((w) => w.includes('also used by pieces of the names'))).toBe(true);
  }, 120_000);

  it('sizes its pieces by its own piece length, leaving the names alone', async () => {
    const p = project();
    const at = async (size: number) => {
      p.border.pieceSize = size;
      const d = await computeDesign(p, () => {}, { stage: 2 });
      const pcs = d.seg!.pieces;
      return { names: pcs.filter((pc) => !pc.border).map((pc) => shapeArea(pc.shape)), border: pcs.filter((pc) => pc.border).length };
    };
    const coarse = await at(40);
    const fine = await at(15);
    expect(fine.names).toEqual(coarse.names);
    expect(fine.border).toBeGreaterThan(coarse.border * 2);
  }, 120_000);

  it('leaves the design alone when off', async () => {
    const d = await computeDesign(defaultProject(), () => {}, { stage: 2 });
    expect(d.border).toBeNull();
    expect(d.seg!.pieces.some((pc) => pc.border)).toBe(false);
  });
});
