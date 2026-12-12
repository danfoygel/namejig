import { describe, expect, it } from 'vitest';
import { defaultProject, fontKey, migrate, type Project } from '../src/model';
import { getFont, silhouetteFor } from '../src/pipeline';
import { layoutText, outlineToRings, pathToOutline, pathToRings } from '../src/geom/text';
import { shapesArea, unionRings } from '../src/geom/clip';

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
    const plain = layoutText(font, 'Ov', 100, 0);
    const edited = layoutText(font, 'Ov', 100, 0, 0, false, new Map([[1, { 0: [0.1, -0.05] as [number, number] }]]));
    const n0 = plain.glyphs[1].outline[0][0],
      n1 = edited.glyphs[1].outline[0][0];
    expect(n1.x - n0.x).toBeCloseTo(10, 6);
    expect(n1.y - n0.y).toBeCloseTo(-5, 6);
    // the other nodes and the other letter stay put
    expect(edited.glyphs[1].outline[0][1]).toEqual(plain.glyphs[1].outline[0][1]);
    expect(shapesArea(edited.glyphs[0].shapes)).toBeCloseTo(shapesArea(plain.glyphs[0].shapes), 6);
    expect(shapesArea(edited.glyphs[1].shapes)).not.toBeCloseTo(shapesArea(plain.glyphs[1].shapes), 1);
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
