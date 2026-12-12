import { describe, expect, it } from 'vitest';
import { defaultProject, fontKey, migrate, type Project } from '../src/model';
import { getFont, silhouetteFor } from '../src/pipeline';
import { moveOutline, outlineToRings, pathToOutline, pathToRings } from '../src/geom/text';
import { shapesArea, shapesBBox, unionRings } from '../src/geom/clip';

const project = (): Project => {
  const p = defaultProject();
  p.names = [{ text: 'Olivia' }];
  return p;
};

describe('letter outlines', () => {
  it('turn into the same shape as the glyph path', async () => {
    const font = await getFont(project());
    for (const ch of ['g', 'O', 'a', 'v']) {
      const path = font.primary.charToGlyph(ch).getPath(0, 0, 100);
      const a = shapesArea(unionRings(pathToRings(path)));
      const b = shapesArea(unionRings(outlineToRings(pathToOutline(path))));
      expect(Math.abs(a - b) / a).toBeLessThan(0.002);
    }
  });

  it('have one node per point (no zero-length sides)', async () => {
    const font = await getFont(project());
    for (const ch of ['g', 'a', 'O']) {
      for (const c of pathToOutline(font.primary.charToGlyph(ch).getPath(0, 0, 100)))
        c.forEach((n, i) => {
          const m = c[(i + 1) % c.length];
          expect(Math.hypot(n.x - m.x, n.y - m.y)).toBeGreaterThan(1e-6);
        });
    }
  });

  it('move a node and its handles by the edit, in em', async () => {
    const font = await getFont(project());
    const plain = pathToOutline(font.primary.charToGlyph('v').getPath(0, 0, 100));
    const moved = moveOutline(plain, { 0: [0.1, -0.05] }, 100);
    const [a, b] = [plain[0][0], moved[0][0]];
    expect(b.x - a.x).toBeCloseTo(10, 6);
    expect(b.y - a.y).toBeCloseTo(-5, 6);
    if (a.inH) expect(b.inH!.x - a.inH.x).toBeCloseTo(10, 6);
    if (a.outH) expect(b.outH!.y - a.outH.y).toBeCloseTo(-5, 6);
    // the other nodes stay put
    expect(moved[0][1]).toEqual(plain[0][1]);
  });
});

describe('letter edits in a design', () => {
  const grow = (p: Project, over: Partial<Project['letterEdits'][number]> = {}) => {
    // pull the first node of the "a" well out
    p.letterEdits = [{ name: 0, text: 'Olivia', index: 5, font: fontKey(p), moves: { 0: [0.08, 0.08] }, ...over }];
    return p;
  };

  it('reshape the silhouette, and the outline shown matches the letter', async () => {
    const font = await getFont(project());
    const plain = silhouetteFor(font, project(), 'center', true);
    const sil = silhouetteFor(font, grow(project()), 'center', true);
    expect(shapesArea(sil.shapes)).not.toBeCloseTo(shapesArea(plain.shapes), 0);
    for (const g of sil.glyphs) {
      const a = shapesArea(g.shapes);
      expect(Math.abs(shapesArea(unionRings(outlineToRings(g.outline))) - a) / a).toBeLessThan(0.01);
    }
  });

  it('never move or resize any letter or word', async () => {
    const font = await getFont(project());
    const plain = silhouetteFor(font, project());
    const sil = silhouetteFor(font, grow(project()));
    expect([sil.W, sil.H, sil.scale]).toEqual([plain.W, plain.H, plain.scale]);
    for (const g of sil.glyphs) {
      const was = plain.glyphs.find((x) => x.name === g.name && x.index === g.index)!;
      if (g.index === 5) {
        // the "a": only node 0 moved
        expect(g.reshaped).toBe(true);
        expect(g.outline[0].slice(1)).toEqual(was.outline[0].slice(1));
      } else {
        expect(g.reshaped).toBe(false);
        expect(shapesBBox(g.shapes)).toEqual(shapesBBox(was.shapes));
        expect(shapesArea(g.shapes)).toBeCloseTo(shapesArea(was.shapes), 6);
      }
    }
  });

  it('stripe only what shows of a reshaped letter', async () => {
    const font = await getFont(project());
    const sil = silhouetteFor(font, grow(project()), 'center', true);
    expect(sil.glyphs.filter((g) => g.visible).map((g) => g.index)).toEqual([5]);
    const a = sil.glyphs.find((g) => g.index === 5)!;
    expect(shapesArea(a.visible!)).toBeLessThanOrEqual(shapesArea(a.shapes) + 1e-6);
  });

  it('send letters to the front: they own where they overlap, and nothing moves', async () => {
    const two = (): Project => {
      const p = project();
      p.names = [{ text: 'Olivia' }, { text: 'Noah' }];
      return p;
    };
    const font = await getFont(two());
    const plain = silhouetteFor(font, two(), 'center', true);
    const p = two();
    // every letter of "Noah" in front of "Olivia"
    p.letterEdits = [...'Noah'].map((_, i) => ({ name: 1, text: 'Noah', index: i, font: fontKey(p), moves: {}, z: 1 }));
    const sil = silhouetteFor(font, p, 'center', true);
    expect(shapesArea(sil.shapes)).toBeCloseTo(shapesArea(plain.shapes), 6);
    const area = (s: typeof sil, name: number) => shapesArea(s.words.filter((w) => w.name === name).flatMap((w) => w.shapes));
    // the overlap between the names moved from Olivia to Noah
    expect(area(sil, 1)).toBeGreaterThan(area(plain, 1) + 1);
    expect(area(sil, 0) + area(sil, 1)).toBeCloseTo(area(plain, 0) + area(plain, 1), 0);
    // front letters come first, for the per-letter piecing
    expect(sil.glyphs.slice(0, 4).map((g) => g.char).join('')).toBe('Noah');
    for (const g of sil.glyphs) expect(shapesBBox(g.shapes)).toEqual(shapesBBox(plain.glyphs.find((x) => x.name === g.name && x.index === g.index)!.shapes));
  });

  it('are ignored once the name or the font changes', async () => {
    const font = await getFont(project());
    const plain = shapesArea(silhouetteFor(font, project(), 'center', true).shapes);
    expect(shapesArea(silhouetteFor(font, grow(project(), { text: 'Olive' }), 'center', true).shapes)).toBeCloseTo(plain, 6);
    expect(shapesArea(silhouetteFor(font, grow(project(), { font: 'other@400' }), 'center', true).shapes)).toBeCloseTo(plain, 6);
  });

  it('start empty in projects saved before them', () => {
    const { letterEdits: _drop, ...old } = defaultProject();
    expect(migrate(old).letterEdits).toEqual([]);
  });
});
