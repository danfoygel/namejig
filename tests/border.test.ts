import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/model';
import { computeDesign } from '../src/pipeline';
import { shapeArea, shapesArea, shapesBBox, intersect, rect } from '../src/geom/clip';

describe('L4 border', () => {
  const project = () => {
    const p = defaultProject();
    p.border.on = true;
    p.border.color = 'purple';
    return p;
  };

  it('cuts a band flush with the cover into knobbed pieces of the border colour, with the hanging holes through it', async () => {
    const p = project();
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
    // about the names' piece size: the band's length over the piece size, give or take
    const b = p.border.width;
    const length = 2 * (c.w + c.h) - 4 * b;
    const n = length / p.piecing.pieceSize;
    expect(band.length).toBeGreaterThan(n * 0.5);
    expect(band.length).toBeLessThan(n * 1.6);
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
    // on the cut list, on purple sheets
    const purple = d.nests.find((x) => x.stockId === 'purple')!;
    expect(purple.result.placements.length).toBe(band.length);
    expect(d.partIndex[`P${names.length + 1}`].label).toMatch(/Border/);
    // the border pieces' outlines are engraved on L3: a 0.4 mm line along every cut and the window's
    // edge (mirrored for the back face), stopping short of the cover's own cut edge
    const lines = d.partIndex['L3'].engrave;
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

  it('leaves the design alone when off', async () => {
    const d = await computeDesign(defaultProject(), () => {}, { stage: 2 });
    expect(d.border).toBeNull();
    expect(d.seg!.pieces.some((pc) => pc.border)).toBe(false);
  });
});
